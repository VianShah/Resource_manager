import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';

// Avoid Windows Node 22 IPv6/IPv4 dual-stack stalls on cold AWS SDK STS/SSO requests
dns.setDefaultResultOrder('ipv4first');

import { detectAwsCredentials, clearCredentialCache } from './core/awsCredentials.js';
import { sseEmitter as defaultSseEmitter } from './core/sseEmitter.js';
import { costService as defaultCostService } from './core/costService.js';
import { mockStore as defaultMockStore } from './core/demoData.js';
import { pluginRegistry as defaultPluginRegistry } from './core/pluginRegistry.js';
import { formatResourcesCsv } from './core/exportFormatter.js';
import { buildFinOpsInsights, answerFinOpsQuestion } from './core/aiAdvisor.js';
import { defaultLearningService } from './core/learningCenter.js';
import { defaultProductClassifier } from './core/productClassifier.js';
import { enrichResourceWithCost } from './core/pricingEstimator.js';
import { applyLiveAwsProductTag } from './core/awsTagUpdater.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load root .env first if present, then backend/.env
const rootEnv = path.resolve(__dirname, '../.env');
const localEnv = path.resolve(__dirname, '.env');
if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
if (fs.existsSync(localEnv)) dotenv.config({ path: localEnv, override: true });
if (process.env.AWS_PROFILE === '') delete process.env.AWS_PROFILE;

export const DEFAULT_REGIONS = [
  'us-east-1',
  'us-west-2',
  'eu-west-1',
  'ap-south-1',
  'eu-central-1',
  'ap-southeast-1',
];

function parseCommaList(value) {
  if (!value || typeof value !== 'string') return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function filterResources(resources, { search = '', status = '', product = '' } = {}) {
  const q = search.trim().toLowerCase();
  const s = status.trim().toLowerCase();
  const p = product.trim().toLowerCase();

  return resources.filter((item) => {
    if (p && p !== 'all' && String(item.product || 'Extras').toLowerCase() !== p) {
      return false;
    }

    if (s && s !== 'all') {
      if (s === 'transitional') {
        if (!['pending', 'stopping', 'rebooting', 'starting', 'modifying'].includes(item.status.toLowerCase())) {
          return false;
        }
      } else if (item.status.toLowerCase() !== s) {
        return false;
      }
    }

    if (!q) return true;

    const tagMatch = Object.entries(item.tags || {}).some(
      ([k, v]) => k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q)
    );
    return (
      item.name.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      item.region.toLowerCase().includes(q) ||
      item.type.toLowerCase().includes(q) ||
      item.service.toLowerCase().includes(q) ||
      String(item.product || '').toLowerCase().includes(q) ||
      tagMatch
    );
  });
}

export async function createApp({
  initialDemoMode = process.env.DEMO_MODE !== 'false',
  defaultRegions = null,
  pluginRegistry = defaultPluginRegistry,
  costService = defaultCostService,
  sseEmitter = defaultSseEmitter,
  mockStore = defaultMockStore,
  credentialDetector = detectAwsCredentials,
  learningService = defaultLearningService,
  productClassifier = defaultProductClassifier,
} = {}) {
  if (productClassifier && pluginRegistry) {
    pluginRegistry.productClassifier = productClassifier;
  }
  await pluginRegistry.loadPlugins();

  const app = express();
  app.use(cors());
  app.use(express.json());

  const configuredRegions = parseCommaList(process.env.AWS_REGIONS);
  const activeDefaultRegions =
    defaultRegions?.length > 0
      ? defaultRegions
      : configuredRegions.length > 0
        ? configuredRegions
        : ['us-east-1', 'us-west-2', 'eu-west-1', 'ap-south-1'];

  const state = {
    demoMode: initialDemoMode,
    inventoryCache: new Map(),
  };

  async function getCachedInventory({ regions, services = [], forceRefresh = false }) {
    const key = `${state.demoMode ? 'demo' : 'live'}:${regions.slice().sort().join(',')}:${services.slice().sort().join(',')}`;
    const existing = state.inventoryCache.get(key);
    if (!forceRefresh && existing && existing.expiresAt > Date.now()) {
      return existing.value;
    }
    const value = await pluginRegistry.listAllResources({
      regions,
      services,
      demoMode: state.demoMode,
      mockStore,
    });
    state.inventoryCache.set(key, { value, expiresAt: Date.now() + 45_000 });
    return value;
  }

  app.get('/api/health', async (_req, res) => {
    const credentials = await credentialDetector();
    res.json({
      status: 'ok',
      app: 'CloudPulse',
      demoMode: state.demoMode,
      credentials,
      plugins: pluginRegistry.getPlugins(),
      defaultRegions: activeDefaultRegions,
      availableRegions: Array.from(new Set([...activeDefaultRegions, ...DEFAULT_REGIONS])),
      sseClients: sseEmitter.getClientCount(),
      learningCenterLlm: learningService.getStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/events', (req, res) => {
    sseEmitter.addClient(req, res, {
      demoMode: state.demoMode,
      plugins: pluginRegistry.getPlugins().map((p) => p.id),
    });
  });

  app.get('/api/stream', (req, res) => {
    sseEmitter.addClient(req, res, {
      demoMode: state.demoMode,
      plugins: pluginRegistry.getPlugins().map((p) => p.id),
    });
  });

  app.get('/api/events/recent', (_req, res) => {
    res.json({ events: sseEmitter.getRecentEvents(30) });
  });

  app.get('/api/plugins', (_req, res) => {
    res.json({
      plugins: pluginRegistry.getPlugins(),
      availableRegions: Array.from(new Set([...activeDefaultRegions, ...DEFAULT_REGIONS])),
      defaultRegions: activeDefaultRegions,
    });
  });

  app.post('/api/mode', async (req, res, next) => {
    try {
      const requestedDemo = Boolean(req.body?.demoMode);
      clearCredentialCache();
      const credentials = await credentialDetector({ forceCheck: true });

      if (!requestedDemo && !credentials.detected) {
        return res.status(400).json({
          error:
            'No valid AWS credentials detected via standard SDK chain (~/.aws/credentials, environment variables, or IAM role). Configure credentials or keep Demo Mode enabled.',
          credentials,
          demoMode: state.demoMode,
        });
      }

      state.demoMode = requestedDemo;
      state.inventoryCache.clear();
      sseEmitter.emit('mode:changed', {
        demoMode: state.demoMode,
        accountId: credentials.accountId,
        source: state.demoMode ? 'Simulated Environment' : credentials.source,
      });

      res.json({
        demoMode: state.demoMode,
        credentials,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/resources', async (req, res, next) => {
    try {
      const regions = parseCommaList(req.query.regions);
      const services = parseCommaList(req.query.services);
      const effectiveRegions = regions.length > 0 ? regions : activeDefaultRegions;

      const { resources: rawResources, errors } = await getCachedInventory({
        regions: effectiveRegions,
        services,
        forceRefresh: req.query.notify === 'true',
      });

      const filtered = filterResources(rawResources, {
        search: req.query.search || '',
        status: req.query.status || '',
        product: req.query.product || '',
      });

      const syncedAt = new Date().toISOString();
      if (req.query.notify === 'true') {
        sseEmitter.emit('inventory:synced', {
          count: filtered.length,
          regions: effectiveRegions,
          demoMode: state.demoMode,
          syncedAt,
        });
      }

      res.json({
        resources: filtered,
        totalDiscovered: rawResources.length,
        productSummary: productClassifier.summarizeByProduct({ resources: rawResources }),
        meta: {
          count: filtered.length,
          demoMode: state.demoMode,
          regionsScanned: effectiveRegions,
          pluginsLoaded: pluginRegistry.getPlugins().map((p) => p.id),
          errors,
          syncedAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/resources/:service/:id/action', async (req, res, next) => {
    try {
      const { service, id } = req.params;
      const { action, region } = req.body || {};

      if (!action) {
        return res.status(400).json({ error: 'Action is required in request body.' });
      }

      const result = await pluginRegistry.performAction({
        serviceId: service,
        resourceId: id,
        action,
        region,
        demoMode: state.demoMode,
        mockStore,
        sseEmitter,
      });
      state.inventoryCache.clear();

      res.status(202).json({
        accepted: true,
        action,
        resource: result,
        demoMode: state.demoMode,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/resources/:service/:id/product', async (req, res, next) => {
    try {
      const { service, id } = req.params;
      const { product, region } = req.body || {};

      const canonical = productClassifier.normalizeProductName(product);
      if (!canonical) {
        return res.status(400).json({
          error: 'Valid product is required (LeadX, Kollect, Voiz, or Extras).',
        });
      }

      let target = null;
      if (state.demoMode) {
        const updatedMock = mockStore.updateResourceProductTag(service, id, canonical);
        if (!updatedMock) {
          return res.status(404).json({ error: `Resource ${service}/${id} not found.` });
        }
        target = updatedMock;
      } else {
        const { resources: rawResources } = await getCachedInventory({
          regions: region ? [region] : activeDefaultRegions,
        });
        target = rawResources.find((r) => r.service === service && r.id === id) || null;
        if (!target) {
          target = { id, name: id, service, serviceName: service.toUpperCase(), region: region || activeDefaultRegions[0], tags: {} };
        }
      }

      let syncedToAws = false;
      let awsTagWarning = null;
      if (!state.demoMode) {
        const liveResult = await applyLiveAwsProductTag({ resource: target, product: canonical });
        syncedToAws = liveResult.syncedToAws;
        awsTagWarning = liveResult.warning;
      } else {
        syncedToAws = true;
      }

      await productClassifier.setOverride(target, canonical);
      const updatedTags = { ...(target.tags || {}), Product: canonical };
      const reclassified = productClassifier.classifyResource(
        enrichResourceWithCost({ ...target, tags: updatedTags })
      );

      state.inventoryCache.clear();
      sseEmitter.emit('resource:updated', {
        service,
        resourceId: id,
        region: reclassified.region,
        action: 'reassign-product',
        product: canonical,
        status: reclassified.status,
        resource: reclassified,
      });

      res.json({
        updated: true,
        product: canonical,
        syncedToAws,
        awsTagWarning,
        resource: reclassified,
        demoMode: state.demoMode,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/products', async (req, res, next) => {
    try {
      const regions = parseCommaList(req.query.regions);
      const effectiveRegions = regions.length > 0 ? regions : activeDefaultRegions;
      const excludeCredits =
        req.query.excludeCredits !== undefined
          ? req.query.excludeCredits === 'true'
          : process.env.COST_EXCLUDE_CREDITS !== 'false';
      const credentials = state.demoMode ? { accountId: 'demo' } : await credentialDetector();

      const [{ resources }, costData] = await Promise.all([
        getCachedInventory({ regions: effectiveRegions }),
        costService
          .getCosts({
            demoMode: state.demoMode,
            accountId: credentials.accountId || 'default',
            excludeCredits,
          })
          .catch(() => null),
      ]);

      res.json({
        ...productClassifier.summarizeByProduct({ resources, costData }),
        rules: productClassifier.getRules(),
        demoMode: state.demoMode,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/costs', async (req, res, next) => {
    try {
      const forceRefresh = req.query.forceRefresh === 'true';
      const excludeCredits =
        req.query.excludeCredits !== undefined
          ? req.query.excludeCredits === 'true'
          : process.env.COST_EXCLUDE_CREDITS !== 'false';
      const credentials = state.demoMode ? { accountId: 'demo' } : await credentialDetector();
      const costs = await costService.getCosts({
        demoMode: state.demoMode,
        accountId: credentials.accountId || 'default',
        forceRefresh,
        excludeCredits,
      });
      res.json({
        ...costs,
        demoMode: state.demoMode,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/insights', async (req, res, next) => {
    try {
      const regions = parseCommaList(req.query.regions);
      const effectiveRegions = regions.length > 0 ? regions : activeDefaultRegions;
      const excludeCredits =
        req.query.excludeCredits !== undefined
          ? req.query.excludeCredits === 'true'
          : process.env.COST_EXCLUDE_CREDITS !== 'false';
      const credentials = state.demoMode ? { accountId: 'demo' } : await credentialDetector();

      const [{ resources }, costData] = await Promise.all([
        getCachedInventory({ regions: effectiveRegions }),
        costService
          .getCosts({
            demoMode: state.demoMode,
            accountId: credentials.accountId || 'default',
            excludeCredits,
          })
          .catch(() => null),
      ]);

      res.json({
        ...buildFinOpsInsights({ resources, costData }),
        demoMode: state.demoMode,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ai/ask', async (req, res, next) => {
    try {
      const prompt = req.body?.prompt;
      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: 'Prompt string is required.' });
      }
      const regions = parseCommaList(req.body?.regions?.join?.(',') || '');
      const effectiveRegions = regions.length > 0 ? regions : activeDefaultRegions;
      const excludeCredits =
        req.body?.excludeCredits !== undefined
          ? Boolean(req.body.excludeCredits)
          : process.env.COST_EXCLUDE_CREDITS !== 'false';
      const credentials = state.demoMode ? { accountId: 'demo' } : await credentialDetector();

      const [{ resources }, costData] = await Promise.all([
        getCachedInventory({ regions: effectiveRegions }),
        costService
          .getCosts({
            demoMode: state.demoMode,
            accountId: credentials.accountId || 'default',
            excludeCredits,
          })
          .catch(() => null),
      ]);

      const reply = await answerFinOpsQuestion({ prompt, resources, costData });
      res.json(reply);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/learning/status', (_req, res) => {
    res.json(learningService.getStatus());
  });

  app.post('/api/learning/reload-env', (_req, res) => {
    if (learningService === defaultLearningService && fs.existsSync(rootEnv)) {
      const parsed = dotenv.parse(fs.readFileSync(rootEnv, 'utf8'));
      const llmKeys = [
        'OPENAI_API_KEY',
        'OPENAI_MODEL',
        'OPENAI_BASE_URL',
        'ANTHROPIC_API_KEY',
        'ANTHROPIC_MODEL',
        'GEMINI_API_KEY',
        'GOOGLE_API_KEY',
        'GEMINI_MODEL',
        'LLM_API_KEY',
        'LLM_BASE_URL',
        'LLM_MODEL',
        'LLM_PROVIDER',
        'LLM_ENABLED',
        'LEARNING_CENTER_LLM_ENABLED',
      ];
      for (const key of llmKeys) {
        if (parsed[key] !== undefined && parsed[key] !== '') {
          process.env[key] = parsed[key];
        } else {
          delete process.env[key];
        }
      }
    }
    res.json(learningService.getStatus());
  });

  app.get('/api/learning/topics', (req, res) => {
    const result = learningService.listTopics({
      q: req.query.q || '',
      category: req.query.category || 'all',
    });
    res.json({
      ...result,
      llmStatus: learningService.getStatus(),
    });
  });

  app.post('/api/learning/ask', async (req, res, next) => {
    try {
      const prompt = req.body?.prompt;
      const history = req.body?.history || [];
      const reply = await learningService.ask({ prompt, history });
      res.json(reply);
    } catch (err) {
      if (err.requiresApiKey) {
        return res.status(err.statusCode || 503).json({
          error: err.message,
          code: err.code || 'LLM_API_KEY_REQUIRED',
          requiresApiKey: true,
          llmStatus: err.status || learningService.getStatus(),
        });
      }
      next(err);
    }
  });

  app.get('/api/export', async (req, res, next) => {
    try {
      const format = (req.query.format || 'json').toString().toLowerCase();
      const regions = parseCommaList(req.query.regions);
      const services = parseCommaList(req.query.services);
      const effectiveRegions = regions.length > 0 ? regions : activeDefaultRegions;

      const [{ resources: rawResources }, costs] = await Promise.all([
        pluginRegistry.listAllResources({
          regions: effectiveRegions,
          services,
          demoMode: state.demoMode,
          mockStore,
        }),
        costService.getCosts({ demoMode: state.demoMode }).catch(() => null),
      ]);

      const filtered = filterResources(rawResources, {
        search: req.query.search || '',
        status: req.query.status || '',
        product: req.query.product || '',
      });
      const productSummary = productClassifier.summarizeByProduct({
        resources: rawResources,
        costData: costs,
      });

      const dateSlug = new Date().toISOString().slice(0, 10);
      if (format === 'csv') {
        const csv = formatResourcesCsv(filtered, costs, productSummary);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="cloudpulse-product-report-${dateSlug}.csv"`
        );
        return res.send(csv);
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="cloudpulse-product-report-${dateSlug}.json"`
      );
      return res.send(
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            organization: 'Predixion AI',
            demoMode: state.demoMode,
            regions: effectiveRegions,
            count: filtered.length,
            productSummary,
            resources: filtered,
            costSummary: costs,
          },
          null,
          2
        )
      );
    } catch (err) {
      next(err);
    }
  });

  const frontendDistDir = path.resolve(__dirname, '../frontend/dist');
  const frontendIndexHtml = path.join(frontendDistDir, 'index.html');
  if (fs.existsSync(frontendIndexHtml)) {
    app.use(express.static(frontendDistDir));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(frontendIndexHtml);
    });
  }

  app.use((err, _req, res, _next) => {
    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
      error: err.message || 'Internal server error',
      code: err.name || 'Error',
    });
  });

  return app;
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  const port = Number(process.env.PORT || 4000);
  const app = await createApp();
  app.listen(port, () => {
    console.log(
      `[aws-manager-backend] Listening on http://localhost:${port} (DEMO_MODE=${process.env.DEMO_MODE !== 'false'})`
    );
    // Warm credential chain cache in background so initial /api/health returns immediately
    detectAwsCredentials().catch(() => {});
  });
}

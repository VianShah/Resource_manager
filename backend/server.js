import crypto from 'node:crypto';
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
import { getRecentDeployments } from './core/deploymentTracker.js';
import { defaultVendorRegistry } from './core/vendorRegistry.js';
import { defaultVendorStore } from './core/vendorStore.js';
import { defaultSnapshotStore } from './core/snapshotStore.js';
import { computeClientBurn } from './core/clientBurn.js';
import { loadClientConfig } from './core/clientConfig.js';
import { vobizByNumber, vobizDay } from './vendors/vobiz.js';
import { sarvamDayAllocation, daysInRange, SARVAM_COST_RULE } from './vendors/sarvamvoice.js';
import { fetchVoizClients, isVoizConfigured } from './core/voizPlatform.js';
import { createSelfClient } from './core/selfClient.js';
import { mountMcp } from './core/mcp.js';
import { isKvEnabled } from './core/kvBackend.js';
import { mountAnalytics } from './core/analyticsRoutes.js';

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

/**
 * Which settings this deployment has (names and yes/no only, never values), and what is missing.
 * Open /api/health on Vercel to see why a number is empty.
 */
export function setupReport(env = process.env, { credentialsOk = null, clientsSource = null } = {}) {
  const has = (...keys) => keys.every((k) => String(env[k] || '').trim() !== '');
  const missing = [];
  const storage = isKvEnabled(env) ? 'redis' : env.VERCEL ? 'temporary (/tmp, lost on every cold start)' : 'files (backend/data)';
  if (env.VERCEL && !isKvEnabled(env)) missing.push('Redis is not connected (Vercel > Storage > Upstash for Redis). Without it Sarvam and Vobiz history restarts on every cold start.');
  if (!has('AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY') && (env.VERCEL || env.RENDER)) missing.push('AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY are not set, so every AWS figure (products and the AWS share of each client) is empty.');
  else if (credentialsOk === false) missing.push('AWS keys are set but AWS rejected them, or Cost Explorer is not allowed for this user.');
  if (!has('SARVAM_APPS_API_KEY', 'SARVAM_APP_IDS')) missing.push('Sarvam is not configured (SARVAM_APPS_API_KEY, SARVAM_APP_IDS).');
  if (!has('VOBIZ_AUTH_ID', 'VOBIZ_AUTH_TOKEN')) missing.push('Vobiz is not configured (VOBIZ_AUTH_ID, VOBIZ_AUTH_TOKEN).');
  if (!has('VOIZ_PLATFORM_BASE_URL', 'VOIZ_PLATFORM_KEY')) missing.push('Voiz is not configured (VOIZ_PLATFORM_BASE_URL, VOIZ_PLATFORM_KEY).');
  if (clientsSource && clientsSource !== 'CLIENTS_JSON' && clientsSource !== 'clients.json') missing.push('CLIENTS_JSON is not set, so clients use placeholder names.');
  if (env.DEMO_MODE !== 'false' && (env.VERCEL || env.RENDER)) missing.push('DEMO_MODE is not "false": the hosted app replays saved snapshots instead of live numbers.');
  return {
    host: env.VERCEL ? 'vercel' : env.RENDER ? 'render' : 'local',
    storage,
    configured: {
      aws: has('AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY') || Boolean(env.AWS_PROFILE),
      sarvam: has('SARVAM_APPS_API_KEY', 'SARVAM_APP_IDS'),
      vobiz: has('VOBIZ_AUTH_ID', 'VOBIZ_AUTH_TOKEN'),
      voiz: has('VOIZ_PLATFORM_BASE_URL', 'VOIZ_PLATFORM_KEY'),
      clientsJson: has('CLIENTS_JSON'),
      cron: has('CRON_SECRET'),
      mcp: has('CLOUDPULSE_MCP_TOKEN'),
    },
    missing,
  };
}

const isHosted = (env = process.env) => env.NODE_ENV === 'production' || Boolean(env.RENDER) || Boolean(env.VERCEL);

function actionsAllowed(env = process.env) {
  if (env.CLOUDPULSE_ALLOW_ACTIONS === 'true') return true;
  if (env.CLOUDPULSE_ALLOW_ACTIONS === 'false') return false;
  return !isHosted(env);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** A hosted deployment without a login would let anyone on the internet see company spend and stop servers. */
export function assertSafeToExpose(env = process.env) {
  if (isHosted(env) && !String(env.CLOUDPULSE_PASSWORD || '').trim()) {
    throw new Error('Refusing to start: a hosted deployment (NODE_ENV=production or Render) needs CLOUDPULSE_PASSWORD set (NODE_ENV=production, Render or Vercel).');
  }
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
  vendorRegistry = defaultVendorRegistry,
  vendorStore = defaultVendorStore,
  snapshotStore = defaultSnapshotStore,
} = {}) {
  if (productClassifier && pluginRegistry) {
    pluginRegistry.productClassifier = productClassifier;
  }
  await pluginRegistry.loadPlugins();
  await vendorRegistry.loadVendors();

  const app = express();
  // Hosted deployments are same-origin only; locally the Vite dev server (another port) needs CORS.
  app.use(cors(isHosted() ? { origin: false } : undefined));
  app.use(express.json());

  // Health check for the host (Render). Carries no data, so it sits outside the login.
  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  // Claude (MCP) and the scheduled warm-up have their own tokens, so they sit before the browser login.
  const self = createSelfClient(app);
  mountMcp(app, self);

  // Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET". It refreshes every source once so the
  // caches in Redis are warm and day roll-ups keep building, even when nobody opens the dashboard.
  app.get('/api/cron/warm', async (req, res) => {
    const secret = String(process.env.CRON_SECRET || '');
    if (!secret || !safeEqual(String(req.headers.authorization || ''), `Bearer ${secret}`)) {
      return res.status(401).json({ error: 'Bad or missing cron secret.' });
    }
    const steps = [
      ['vendors', '/api/vendors?forceRefresh=true'],
      ['costs', '/api/costs?forceRefresh=true'],
      ['products', '/api/products'],
      ['clients', '/api/clients'],
      // Fill the day-by-day history (finished days are saved once) so trend questions answer fast.
      ['series', `/api/series?from=${new Date(Date.now() + 330 * 60_000 - 30 * 86_400_000).toISOString().slice(0, 10)}&budgetMs=100000`],
      ['vobiz-calls', `/api/vobiz/calls?from=${new Date(Date.now() + 330 * 60_000 - 14 * 86_400_000).toISOString().slice(0, 10)}&budgetMs=60000`],
    ];
    const results = {};
    for (const [name, url] of steps) {
      const t0 = Date.now();
      try {
        await self.get(url);
        results[name] = { ok: true, ms: Date.now() - t0 };
      } catch (err) {
        results[name] = { ok: false, ms: Date.now() - t0, error: err.message };
      }
    }
    console.log('[cron] warm-up', JSON.stringify(results));
    res.json({ ok: Object.values(results).every((r) => r.ok), results });
  });

  // Login (HTTP Basic) whenever CLOUDPULSE_PASSWORD is set. Fail-closed on hosted deployments (see assertSafeToExpose).
  // The two agent write routes keep their own bearer-token check, so agents are not asked for the browser login.
  const AGENT_WRITE_ROUTE = /^\/api\/vendors\/[^/]+\/(usage|manual)$/;
  app.use((req, res, next) => {
    const password = process.env.CLOUDPULSE_PASSWORD;
    if (!password) return next();
    if (req.method === 'POST' && AGENT_WRITE_ROUTE.test(req.path)) return next();
    const header = String(req.headers.authorization || '');
    if (/^basic /i.test(header)) {
      const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
      const cut = decoded.indexOf(':');
      const user = cut >= 0 ? decoded.slice(0, cut) : decoded;
      const pass = cut >= 0 ? decoded.slice(cut + 1) : '';
      if (safeEqual(user, process.env.CLOUDPULSE_USER || 'admin') && safeEqual(pass, password)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="CloudPulse", charset="UTF-8"').status(401).send('Login required');
  });

  // Start, stop, reboot and retag change real AWS resources. Allowed on a developer machine,
  // OFF by default on a hosted deployment, and only turned on by CLOUDPULSE_ALLOW_ACTIONS=true.
  function refuseActions(res) {
    if (!actionsAllowed()) {
      res.status(403).json({ error: 'Start, stop, reboot and retag are disabled on this deployment (read-only). Set CLOUDPULSE_ALLOW_ACTIONS=true to enable them.' });
      return true;
    }
    return false;
  }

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
    usingSnapshot: false, // true while demo mode is replaying saved live inventory (it is read-only)
  };

  // ---- Demo mode = replay of the last LIVE numbers, never invented ones -----------------------------
  // Live pulls are saved as snapshots. Demo mode serves them with the time they were captured.
  // If nothing has been captured yet it falls back to the old simulated data and says so (fromSnapshot:false).
  const rawCostService = costService;
  costService = Object.create(rawCostService);
  costService.getCosts = async (opts = {}) => {
    const key = `costs-${opts.excludeCredits === false ? 'net' : 'gross'}`;
    if (opts.demoMode) {
      const snap = await snapshotStore.read(key);
      if (snap) return { ...snap.data, fromSnapshot: true, snapshotAt: snap.savedAt };
      return { ...(await rawCostService.getCosts(opts)), fromSnapshot: false, snapshotAt: null };
    }
    const live = await rawCostService.getCosts(opts);
    await snapshotStore.write(key, live).catch(() => {});
    return live;
  };
  costService.getBillingSummary = async (opts = {}) => {
    if (opts.demoMode) {
      const snap = await snapshotStore.read('billing');
      if (snap) return { ...snap.data, fromSnapshot: true, snapshotAt: snap.savedAt };
      return { ...(await rawCostService.getBillingSummary(opts)), fromSnapshot: false, snapshotAt: null };
    }
    const live = await rawCostService.getBillingSummary(opts);
    await snapshotStore.write('billing', live).catch(() => {});
    return live;
  };

  async function readInventorySnapshot(regions, services) {
    const resources = [];
    const stamps = [];
    for (const key of await snapshotStore.keys('inventory-')) {
      const snap = await snapshotStore.read(key);
      if (!snap) continue;
      const region = key.slice('inventory-'.length);
      if (regions.length > 0 && !regions.includes(region)) continue;
      stamps.push(snap.savedAt);
      resources.push(...snap.data.filter((r) => services.length === 0 || services.includes(r.service)));
    }
    if (stamps.length === 0) return null;
    return { resources, errors: [], snapshotAt: stamps.sort()[0] };
  }

  async function writeInventorySnapshot(resources, regions) {
    const byRegion = new Map(regions.map((r) => [r, []]));
    for (const res of resources) {
      if (!byRegion.has(res.region)) byRegion.set(res.region, []);
      byRegion.get(res.region).push(res);
    }
    for (const [region, list] of byRegion) await snapshotStore.write(`inventory-${region}`, list).catch(() => {});
  }

  async function getCachedInventory({ regions, services = [], forceRefresh = false }) {
    const key = `${state.demoMode ? 'demo' : 'live'}:${regions.slice().sort().join(',')}:${services.slice().sort().join(',')}`;
    const existing = state.inventoryCache.get(key);
    if (!forceRefresh && existing && existing.expiresAt > Date.now()) {
      state.usingSnapshot = state.demoMode && Boolean(existing.value.snapshotAt);
      return existing.value;
    }
    let value = null;
    if (state.demoMode) value = await readInventorySnapshot(regions, services);
    state.usingSnapshot = Boolean(value);
    if (!value) {
      value = await pluginRegistry.listAllResources({ regions, services, demoMode: state.demoMode, mockStore });
      // Save a snapshot only from a full live scan of ALL services (a filtered scan would hide other services).
      if (!state.demoMode && services.length === 0 && value.resources.length > 0) await writeInventorySnapshot(value.resources, regions);
    }
    state.inventoryCache.set(key, { value, expiresAt: Date.now() + 45_000 });
    return value;
  }

  function refuseWhileSnapshot(res) {
    if (state.demoMode && state.usingSnapshot) {
      res.status(409).json({ error: 'Demo mode is replaying saved live data, which is read-only. Switch to Live AWS to start, stop or retag resources.' });
      return true;
    }
    return false;
  }

  app.get('/api/health', async (_req, res) => {
    const credentials = await credentialDetector();
    res.json({
      status: 'ok',
      app: 'CloudPulse',
      demoMode: state.demoMode,
      hosted: isHosted(), // lets the UI explain AWS problems for a server (add keys in Render) vs a laptop (aws sso login)
      credentials,
      plugins: pluginRegistry.getPlugins(),
      defaultRegions: activeDefaultRegions,
      availableRegions: Array.from(new Set([...activeDefaultRegions, ...DEFAULT_REGIONS])),
      sseClients: sseEmitter.getClientCount(),
      learningCenterLlm: learningService.getStatus(),
      snapshots: await snapshotStore.summary(),
      setup: setupReport(process.env, { credentialsOk: Boolean(credentials?.detected), clientsSource: loadClientConfig().source }),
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

      // Sarvam, Voiz and Vobiz are live without AWS, so an expired AWS sign-in must not lock the app in demo.
      const env = vendorRegistry.env;
      const otherLiveSource = Boolean(env.SARVAM_APPS_API_KEY || env.VOBIZ_AUTH_ID || isVoizConfigured(env));
      if (!requestedDemo && !credentials.detected && !otherLiveSource) {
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

      vendorRegistry.invalidate();
      res.json({
        demoMode: state.demoMode,
        credentials,
        snapshots: await snapshotStore.summary(),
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

      const inventory = await getCachedInventory({
        regions: effectiveRegions,
        services,
        forceRefresh: req.query.notify === 'true',
      });
      const { resources: rawResources, errors } = inventory;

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
          snapshotAt: inventory.snapshotAt || null,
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
      if (refuseActions(res)) return;
      if (refuseWhileSnapshot(res)) return;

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
      if (refuseActions(res)) return;
      if (refuseWhileSnapshot(res)) return;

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
      const accountId = credentials.accountId || 'default';

      // ?month=YYYY-MM for a finished month: real month cost from Cost Explorer, split across products the same way
      // (by resource run-rate, an estimate). The daily series comes from the 3-month history.
      const wanted = String(req.query.month || '');
      const thisUtcMonth = new Date().toISOString().slice(0, 7);
      const pastMonth = !state.demoMode && /^\d{4}-(0[1-9]|1[0-2])$/.test(wanted) && wanted < thisUtcMonth ? wanted : null;
      const loadCostData = async () => {
        if (!pastMonth) {
          return costService.getCosts({ demoMode: state.demoMode, accountId, excludeCredits }).catch(() => null);
        }
        const [m, current] = await Promise.all([
          costService.getMonthCosts({ month: pastMonth, accountId }),
          costService.getCosts({ demoMode: false, accountId, excludeCredits: true }).catch(() => null),
        ]);
        const [yy, mm] = pastMonth.split('-').map(Number);
        const daysInMonth = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
        const days = (current?.historicalDailySpend || []).filter((d) => String(d.date).startsWith(pastMonth));
        const total = excludeCredits ? m.grossUsd : m.netUsd;
        return { mtdTotal: total, forecastedTotal: total, daysInMonth, daysElapsed: daysInMonth, dailySpend: days, historicalDailySpend: days, serviceBreakdown: m.services, monthlyHistory: [] };
      };

      const [{ resources }, costData] = await Promise.all([
        getCachedInventory({ regions: effectiveRegions }),
        loadCostData(),
      ]);

      res.json({
        ...productClassifier.summarizeByProduct({ resources, costData }),
        rules: productClassifier.getRules(),
        demoMode: state.demoMode,
        month: pastMonth,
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

  app.get('/api/billing', async (req, res, next) => {
    try {
      const forceRefresh = req.query.forceRefresh === 'true';
      const credentials = state.demoMode ? { accountId: 'demo' } : await credentialDetector();
      const billing = await costService.getBillingSummary({
        demoMode: state.demoMode,
        accountId: credentials.accountId || 'default',
        forceRefresh,
      });
      res.json({
        ...billing,
        demoMode: state.demoMode,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/deployments', async (req, res, next) => {
    try {
      const regions = parseCommaList(req.query.regions);
      const effectiveRegions = regions.length > 0 ? regions : activeDefaultRegions;
      const { resources } = await getCachedInventory({ regions: effectiveRegions });
      const deployments = await getRecentDeployments({
        resources,
        regions: effectiveRegions,
        demoMode: state.demoMode,
      });
      res.json({
        deployments,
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

  // ---- Company services (non-AWS vendors) ------------------------------------------------
  // Writes (manual balances, usage events) need VENDOR_INGEST_TOKEN. With no token set they are refused.
  function requireIngestToken(req, res, next) {
    const expected = String(process.env.VENDOR_INGEST_TOKEN || '');
    const given = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Missing or wrong bearer token (set VENDOR_INGEST_TOKEN).' });
    }
    next();
  }

  app.get('/api/vendors', async (req, res, next) => {
    try {
      if (state.demoMode) {
        // Demo mode: replay each service's last LIVE numbers with the time they were captured. No outside calls.
        const vendors = [];
        for (const v of vendorRegistry.list()) {
          const snap = await snapshotStore.read(`vendor-${v.id}`);
          vendors.push(
            snap
              ? { ...snap.data, snapshotAt: snap.savedAt }
              : { ...v, mode: 'api', status: 'no_snapshot', configured: false, spendInr: null, spendBasis: null, balance: null, usage: [], series: [], hourly: [], warnings: [], notes: [], unverified: [], snapshotAt: null, setup: 'No live data has been captured for this service yet. Switch to Live to capture it.' }
          );
        }
        const withSpend = vendors.filter((v) => v.spendInr !== null && v.spendInr !== undefined);
        const stamps = vendors.map((v) => v.snapshotAt).filter(Boolean).sort();
        return res.json({
          vendors,
          totals: { spendInr: Math.round(withSpend.reduce((s, v) => s + v.spendInr, 0) * 100) / 100, reporting: withSpend.length, notReporting: vendors.filter((v) => v.spendInr === null || v.spendInr === undefined).map((v) => v.id) },
          usdInr: Number(process.env.USD_INR) || 88,
          demo: true,
          snapshotAt: stamps[0] || null,
          generatedAt: new Date().toISOString(),
        });
      }
      const data = await vendorRegistry.collectAll({ forceRefresh: req.query.forceRefresh === 'true' });
      // Keep the last good result per service; a service that errors now does not overwrite its last good numbers.
      for (const v of data.vendors) {
        if (v.status === 'ok') await snapshotStore.write(`vendor-${v.id}`, v).catch(() => {});
      }
      res.json({ ...data, demo: false, snapshotAt: null });
    } catch (err) {
      next(err);
    }
  });

  // Drill-down for one service (Vobiz: today + last 7 days). Demo mode replays the last live copy, like everything else.
  app.get('/api/vendors/:id/detail', async (req, res, next) => {
    try {
      const vendor = vendorRegistry.get(req.params.id);
      if (!vendor || typeof vendor.detail !== 'function') return res.status(404).json({ error: 'This service has no detail view.' });
      const key = `vendor-detail-${req.params.id}`;
      if (state.demoMode) {
        const snap = await snapshotStore.read(key);
        if (!snap) return res.status(404).json({ error: 'No saved detail for this service yet. Switch to Live once to capture it.', demo: true });
        return res.json({ ...snap.data, demo: true, snapshotAt: snap.savedAt });
      }
      const data = await vendorRegistry.getDetail(req.params.id, { forceRefresh: req.query.forceRefresh === 'true' });
      await snapshotStore.write(key, data).catch(() => {});
      res.json({ ...data, demo: false, snapshotAt: null });
    } catch (err) {
      next(err);
    }
  });

  // Client burn: this month's cost per client and for internal use, per service, gross / credits / net.
  // Vobiz per-number data costs ~1 request per number, so it is cached for 10 minutes.
  const vobizNumbersCache = new Map(); // month -> { at, data }
  const voizCache = new Map(); // month -> { at, data }
  app.get('/api/clients', async (req, res, next) => {
    try {
      // ?date=YYYY-MM-DD (IST): one day. Sarvam from the stored daily roll-ups, Vobiz from that day's ledger and call
      // records, AWS from Cost Explorer's daily history (UTC day), Voiz from its API for that day.
      // ?from=YYYY-MM-DD&to=YYYY-MM-DD (IST, both included): a date range, summed day by day.
      const isoDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
      const dayParam = isoDay(req.query.date) || isoDay(req.query.from);
      if (dayParam) {
        const day = dayParam;
        const toDay = isoDay(req.query.to) && !isoDay(req.query.date) ? isoDay(req.query.to) : day;
        const isRange = toDay !== day;
        const nowD = vendorRegistry.now();
        const istToday = new Date(nowD.getTime() + 330 * 60_000).toISOString().slice(0, 10);
        if (day > istToday) return res.status(400).json({ error: 'That day has not happened yet.' });
        if (toDay < day) return res.status(400).json({ error: 'The end date is before the start date.' });
        if (toDay > istToday) return res.status(400).json({ error: 'The end date has not happened yet.' });
        const rangeDays = daysInRange(day, toDay);
        if (rangeDays.length > 92) return res.status(400).json({ error: 'Pick at most 92 days (Cost Explorer daily history covers about 3 months).' });
        const nextDay = new Date(new Date(`${toDay}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
        const snapKeyDay = isRange ? `clients-range-${day}_${toDay}` : `clients-day-${day}`;
        if (state.demoMode) {
          const snap = await snapshotStore.read(snapKeyDay);
          if (!snap) return res.status(404).json({ error: 'No saved view for that day yet. Switch to Live once to capture it.', demo: true });
          return res.json({ ...snap.data, demo: true, snapshotAt: snap.savedAt });
        }
        const forceRefreshDay = req.query.forceRefresh === 'true';
        const configDay = loadClientConfig();
        const usdInrDay = Number(process.env.USD_INR) || 88;
        const envDay = vendorRegistry.env;
        const cacheKey = isRange ? `range:${day}:${toDay}` : `day:${day}`;
        const stale = (entry) => !entry || forceRefreshDay || (toDay === istToday && Date.now() - entry.at > 10 * 60_000);

        const sarvamDay = envDay.SARVAM_APPS_API_KEY ? await sarvamDayAllocation({ env: envDay, store: vendorRegistry.store, day, to: toDay }).catch(() => null) : null;

        let vob = vobizNumbersCache.get(cacheKey);
        if (stale(vob) && envDay.VOBIZ_AUTH_ID) {
          const data = await vobizDay({ env: envDay, fetch: vendorRegistry.fetch, store: vendorRegistry.store, day, to: toDay, extraNumbers: Object.values(configDay.vobizNumbers || {}).map((v) => v?.number).filter(Boolean) }).catch(() => null);
          if (data) vobizNumbersCache.set(cacheKey, { at: Date.now(), data });
          vob = vobizNumbersCache.get(cacheKey);
        }

        let awsDay = null;
        let awsReasonDay = null;
        let awsMissingDays = 0;
        try {
          const credentials = await credentialDetector();
          const accountId = credentials.accountId || 'default';
          const [g, n, inventory] = await Promise.all([
            costService.getCosts({ demoMode: false, accountId, excludeCredits: true }),
            costService.getCosts({ demoMode: false, accountId, excludeCredits: false }),
            getCachedInventory({ regions: activeDefaultRegions }),
          ]);
          const inRange = (list) => (list || []).filter((d) => d.date >= day && d.date <= toDay);
          const gds = inRange(g.historicalDailySpend || g.dailySpend);
          const nds = inRange(n.historicalDailySpend || n.dailySpend);
          if (gds.length) {
            const svc = {};
            for (const d of gds) for (const [k, v] of Object.entries(d.services || {})) svc[k] = (svc[k] || 0) + Number(v || 0);
            const sumOf = (list) => list.reduce((t, d) => t + Number(d.total || 0), 0);
            awsMissingDays = rangeDays.length - gds.length;
            awsDay = {
              grossUsd: sumOf(gds),
              netUsd: nds.length ? sumOf(nds) : sumOf(gds),
              services: Object.entries(svc).map(([service, cost]) => ({ service, cost })),
              resources: (inventory.resources || []).map((r) => ({ product: r.product, service: r.service, serviceName: r.serviceName, estimatedMonthlyUsd: r.estimatedMonthlyUsd })),
            };
          } else {
            awsReasonDay = `has no figure for ${isRange ? `${day} to ${toDay}` : day} (Cost Explorer posts about a day late, and only the last 3 months are loaded).`;
          }
        } catch (err) {
          awsReasonDay = /expired|sso|token/i.test(String(err?.message)) ? 'your AWS sign-in has expired (run aws sso login), so AWS is missing from every client.' : `could not be read (${String(err?.message || err).slice(0, 120)}).`;
        }

        let voizDayData = null;
        if (isVoizConfigured(process.env)) {
          let cachedVoiz = voizCache.get(cacheKey);
          if (stale(cachedVoiz)) {
            try {
              voizCache.set(cacheKey, { at: Date.now(), data: await fetchVoizClients({ env: process.env, fetch: vendorRegistry.fetch, from: `${day}T00:00:00+05:30`, to: `${nextDay}T00:00:00+05:30` }) });
            } catch (err) {
              voizCache.set(cacheKey, { at: Date.now(), data: { error: String(err.message || err).replace(/vzp_[A-Za-z0-9_-]+/g, 'vzp_…') } });
            }
            cachedVoiz = voizCache.get(cacheKey);
          }
          voizDayData = cachedVoiz.data;
        }

        const resultDay = computeClientBurn({
          config: configDay, usdInr: usdInrDay, sarvam: sarvamDay, vobiz: vob?.data?.vendor || null, vobizNumbers: vob?.data?.numbers || null,
          aws: awsDay, livekit: null, others: [], voiz: voizDayData, awsReason: awsReasonDay, period: isRange ? 'range' : 'day',
        });
        if (process.env.VERCEL && !isKvEnabled()) resultDay.gaps.unshift('Storage: Redis is not connected on Vercel, so Sarvam day history is short. Connect Upstash for Redis in Vercel > Storage, then redeploy.');
        if (sarvamDay?.missing?.length) resultDay.gaps.unshift(`Sarvam: ${isRange ? `${day} to ${toDay}` : day} is not fully loaded for ${sarvamDay.missing.join(', ')} (only this month and the last 30 days are kept), so Sarvam is missing for them.`);
        if (awsDay && awsMissingDays > 0) resultDay.gaps.push(`AWS: ${awsMissingDays} of ${rangeDays.length} days have no Cost Explorer figure yet (it posts about a day late), so AWS covers only the other days.`);
        if (awsDay) resultDay.assumptions.push(`AWS ${isRange ? `${day} to ${toDay}` : day}: Cost Explorer days run on UTC (5:30 am IST to 5:30 am IST the next day), so AWS is shifted 5.5 hours from the other services. Split across products using today\u2019s resources.`);
        const payloadDay = {
          ...resultDay,
          usdInr: usdInrDay,
          month: day.slice(0, 7),
          date: isRange ? null : day,
          from: day,
          to: toDay,
          configSource: configDay.source,
          vobizNumbers: vob?.data?.numbers ? { numbers: vob.data.numbers.numbers, mapped: Object.keys(configDay.vobizNumbers || {}), unexplainedCallCostInr: vob.data.numbers.unexplainedCallCostInr } : null,
          costRule: SARVAM_COST_RULE,
          generatedAt: new Date().toISOString(),
        };
        await snapshotStore.write(snapKeyDay, payloadDay).catch(() => {});
        return res.json({ ...payloadDay, demo: false, snapshotAt: null });
      }

      // ?month=YYYY-MM (IST). Default: this month. A past month is collected as of its last day; AWS is not
      // available for past months yet (Cost Explorer is read for the current month only).
      const nowReal = vendorRegistry.now();
      const currentMonth = new Date(nowReal.getTime() + 330 * 60_000).toISOString().slice(0, 7);
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? String(req.query.month) : currentMonth;
      if (month > currentMonth) return res.status(400).json({ error: 'That month has not started yet.' });
      const isPast = month < currentMonth;
      const [yy, mm] = month.split('-').map(Number);
      const asOf = isPast ? new Date(Date.UTC(yy, mm, 0, 12, 0, 0)) : null; // last day of that month, 17:30 IST
      const monthEnd = new Date(Date.UTC(yy, mm, 1)).toISOString().slice(0, 10); // first day of the next month
      const snapKey = isPast ? `clients-${month}` : 'clients';
      if (state.demoMode) {
        const snap = await snapshotStore.read(snapKey);
        if (!snap) return res.status(404).json({ error: 'No saved client view yet. Switch to Live once to capture it.', demo: true });
        return res.json({ ...snap.data, demo: true, snapshotAt: snap.savedAt });
      }
      const forceRefresh = req.query.forceRefresh === 'true';
      const config = loadClientConfig();
      const usdInr = Number(process.env.USD_INR) || 88;
      const vendorData = await vendorRegistry.collectAll({ forceRefresh, now: asOf });
      const byId = Object.fromEntries(vendorData.vendors.map((v) => [v.id, v]));

      let vobizNumbers = null;
      if (byId.vobiz?.status === 'ok') {
        const cached = vobizNumbersCache.get(month);
        if (!cached || forceRefresh || Date.now() - cached.at > 10 * 60_000) {
          const ctx = {
            env: vendorRegistry.env,
            fetch: vendorRegistry.fetch,
            now: asOf || nowReal,
            store: vendorRegistry.store,
            extraNumbers: Object.values(config.vobizNumbers || {}).map((v) => v?.number).filter(Boolean),
          };
          const data = await vobizByNumber(ctx).catch(() => null);
          if (data) vobizNumbersCache.set(month, { at: Date.now(), data });
        }
        vobizNumbers = vobizNumbersCache.get(month)?.data || null;
      }

      let aws = null;
      let awsReason = null;
      try {
        const credentials = await credentialDetector();
        const accountId = credentials.accountId || 'default';
        const monthCosts = isPast ? costService.getMonthCosts({ month, accountId, forceRefresh }) : null; // one call serves gross and net
        const [gross, net, inventory] = isPast
          ? await Promise.all([
              monthCosts.then((m) => ({ mtdTotal: m.grossUsd, serviceBreakdown: m.services })),
              monthCosts.then((m) => ({ mtdTotal: m.netUsd })),
              getCachedInventory({ regions: activeDefaultRegions }),
            ])
          : await Promise.all([
              costService.getCosts({ demoMode: false, accountId, excludeCredits: true }),
              costService.getCosts({ demoMode: false, accountId, excludeCredits: false }),
              getCachedInventory({ regions: activeDefaultRegions }),
            ]);
        aws = {
          grossUsd: gross.mtdTotal,
          netUsd: net.mtdTotal,
          services: (gross.serviceBreakdown || []).map((s) => ({ service: s.service, cost: s.cost })),
          resources: (inventory.resources || []).map((r) => ({ product: r.product, service: r.service, serviceName: r.serviceName, estimatedMonthlyUsd: r.estimatedMonthlyUsd })),
        };
      } catch (err) {
        aws = null; // reported as a gap, with the reason
        awsReason = /expired|sso|token/i.test(String(err?.message)) ? 'your AWS sign-in has expired (run aws sso login), so AWS is missing from every client.' : `could not be read (${String(err?.message || err).slice(0, 120)}).`;
      }

      const others = ['interakt', 'elevenlabs']
        .map((id) => byId[id] || (id === 'interakt' ? { id, name: 'Interakt', status: 'not_configured' } : null))
        .filter(Boolean)
        .map((v) => {
          const owner = config.otherServices?.[v.id];
          const ownerName = owner ? (config.clients || []).find((c) => c.id === owner)?.name : null;
          return { name: v.name, status: v.status, usedBy: ownerName || null };
        });

      // Voiz platform: this month's campaigns and billing per client (IST month start to tomorrow).
      let voiz = null;
      if (isVoizConfigured(process.env)) {
        const cachedVoiz = voizCache.get(month);
        if (!cachedVoiz || forceRefresh || Date.now() - cachedVoiz.at > 10 * 60_000) {
          try {
            voizCache.set(month, { at: Date.now(), data: await fetchVoizClients({ env: process.env, fetch: vendorRegistry.fetch, from: `${month}-01T00:00:00+05:30`, to: `${monthEnd}T00:00:00+05:30` }) });
          } catch (err) {
            voizCache.set(month, { at: Date.now(), data: { error: String(err.message || err).replace(/vzp_[A-Za-z0-9_-]+/g, 'vzp_…') } });
          }
        }
        voiz = voizCache.get(month).data;
      }

      const result = computeClientBurn({ config, usdInr, sarvam: byId['sarvam-voice'], vobiz: byId.vobiz, vobizNumbers, aws, livekit: byId.livekit, others, voiz, awsReason });
      for (const v of ['sarvam-voice', 'vobiz']) {
        if (byId[v] && byId[v].status !== 'ok' && byId[v].status !== 'not_configured') result.gaps.unshift(`${byId[v].name || v}: could not be read (${String(byId[v].error || byId[v].status).slice(0, 140)}), so it is missing from every client.`);
      }
      if (process.env.VERCEL && !isKvEnabled()) result.gaps.unshift('Storage: Redis is not connected on Vercel, so Sarvam and Vobiz history is rebuilt on every cold start and may be short. Connect Upstash for Redis in Vercel > Storage, then redeploy.');
      if (isPast && aws) result.assumptions.push(`AWS ${month}: cost is real (Cost Explorer, UTC days). It is split across products using TODAY\u2019s resources, because past inventory is not stored.`);
      const payload = {
        ...result,
        usdInr,
        month,
        configSource: config.source,
        vobizNumbers: vobizNumbers
          ? { numbers: vobizNumbers.numbers, mapped: Object.keys(config.vobizNumbers || {}), unexplainedCallCostInr: vobizNumbers.unexplainedCallCostInr }
          : null,
        generatedAt: new Date().toISOString(),
      };
      await snapshotStore.write(snapKey, payload).catch(() => {});
      res.json({ ...payload, demo: false, snapshotAt: null });
    } catch (err) {
      next(err);
    }
  });

  mountAnalytics(app, { self, snapshotStore, vendorRegistry, now: () => vendorRegistry.now() });

  app.post('/api/vendors/:id/manual', requireIngestToken, async (req, res, next) => {
    try {
      if (!vendorRegistry.get(req.params.id)) return res.status(404).json({ error: 'Unknown vendor' });
      const entry = await vendorStore.setManual(req.params.id, req.body || {});
      vendorRegistry.invalidate();
      res.json({ ok: true, entry });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/vendors/:id/usage', requireIngestToken, async (req, res, next) => {
    try {
      const vendor = vendorRegistry.get(req.params.id);
      if (!vendor) return res.status(404).json({ error: 'Unknown vendor' });
      const body = { ...(req.body || {}) };
      if ((body.costInr === undefined || body.costInr === null) && typeof vendor.priceEvent === 'function') {
        body.costInr = vendor.priceEvent(body); // e.g. Sarvam: priced from config/sarvam-rates.json
      }
      const result = await vendorStore.addEvent(req.params.id, body);
      if (result.stored) vendorRegistry.invalidate();
      res.json({ ok: true, ...result });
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
  try {
    assertSafeToExpose();
  } catch (err) {
    console.error(`[aws-manager-backend] ${err.message}`);
    process.exit(1);
  }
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

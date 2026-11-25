import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';

import { detectAwsCredentials, clearCredentialCache } from './core/awsCredentials.js';
import { sseEmitter as defaultSseEmitter } from './core/sseEmitter.js';
import { costService as defaultCostService } from './core/costService.js';
import { mockStore as defaultMockStore } from './core/demoData.js';
import { pluginRegistry as defaultPluginRegistry } from './core/pluginRegistry.js';
import { formatResourcesCsv } from './core/exportFormatter.js';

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

function filterResources(resources, { search = '', status = '' } = {}) {
  const q = search.trim().toLowerCase();
  const s = status.trim().toLowerCase();

  return resources.filter((item) => {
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
} = {}) {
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
  };

  app.get('/api/health', async (_req, res) => {
    const credentials = await credentialDetector();
    res.json({
      status: 'ok',
      demoMode: state.demoMode,
      credentials,
      plugins: pluginRegistry.getPlugins(),
      defaultRegions: activeDefaultRegions,
      availableRegions: Array.from(new Set([...activeDefaultRegions, ...DEFAULT_REGIONS])),
      sseClients: sseEmitter.getClientCount(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/events', (req, res) => {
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

      const { resources: rawResources, errors } = await pluginRegistry.listAllResources({
        regions: effectiveRegions,
        services,
        demoMode: state.demoMode,
        mockStore,
      });

      const filtered = filterResources(rawResources, {
        search: req.query.search || '',
        status: req.query.status || '',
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

  app.get('/api/costs', async (req, res, next) => {
    try {
      const forceRefresh = req.query.forceRefresh === 'true';
      const credentials = state.demoMode ? { accountId: 'demo' } : await credentialDetector();
      const costs = await costService.getCosts({
        demoMode: state.demoMode,
        accountId: credentials.accountId || 'default',
        forceRefresh,
      });
      res.json({
        ...costs,
        demoMode: state.demoMode,
      });
    } catch (err) {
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
      });

      const dateSlug = new Date().toISOString().slice(0, 10);
      if (format === 'csv') {
        const csv = formatResourcesCsv(filtered, costs);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="aws-resources-${dateSlug}.csv"`
        );
        return res.send(csv);
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="aws-resources-${dateSlug}.json"`
      );
      return res.send(
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            demoMode: state.demoMode,
            regions: effectiveRegions,
            count: filtered.length,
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
  });
}

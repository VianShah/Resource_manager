import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { enrichResourceWithCost } from './pricingEstimator.js';
import { defaultProductClassifier } from './productClassifier.js';
import { listSupplementalInfraResources } from '../plugins/_infraNetwork.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGINS_DIR = path.resolve(__dirname, '../plugins');

/**
 * Normalizes AWS Tag arrays ([{ Key, Value }]) or plain objects into a sorted key-value map.
 */
export function normalizeTags(rawTags) {
  if (!rawTags) return {};
  if (Array.isArray(rawTags)) {
    const out = {};
    for (const tag of rawTags) {
      if (tag?.Key) {
        out[tag.Key] = tag.Value ?? '';
      }
    }
    return out;
  }
  if (typeof rawTags === 'object') {
    return { ...rawTags };
  }
  return {};
}

/**
 * Discovers and manages modular AWS service adapter plugins in /backend/plugins/*.js.
 */
export class PluginRegistry {
  constructor({ pluginsDir = PLUGINS_DIR, productClassifier = defaultProductClassifier } = {}) {
    this.pluginsDir = pluginsDir;
    this.productClassifier = productClassifier;
    this.plugins = new Map();
  }

  async loadPlugins() {
    this.plugins.clear();
    const entries = await fs.readdir(this.pluginsDir, { withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.js') && !entry.name.startsWith('_'))
      .map((entry) => entry.name)
      .sort();

    for (const file of files) {
      const fullPath = path.join(this.pluginsDir, file);
      const mod = await import(pathToFileURL(fullPath).href);
      const plugin = mod.default;

      if (!plugin || !plugin.id || typeof plugin.listResources !== 'function') {
        throw new Error(`Invalid service plugin in ${file}: must default-export { id, listResources }.`);
      }
      this.plugins.set(plugin.id, plugin);
    }

    return this.getPlugins();
  }

  getPlugins() {
    return Array.from(this.plugins.values()).map((plugin) => ({
      id: plugin.id,
      name: plugin.name,
      category: plugin.category || 'AWS',
      global: Boolean(plugin.global),
      supportedActions: plugin.supportedActions || [],
    }));
  }

  getPlugin(serviceId) {
    return this.plugins.get(serviceId) || null;
  }

  async listAllResources({ regions = [], services = [], demoMode = true, mockStore } = {}) {
    const targetPlugins = Array.from(this.plugins.values()).filter(
      (plugin) => services.length === 0 || services.includes(plugin.id)
    );

    const results = await Promise.allSettled(
      targetPlugins.map((plugin) => plugin.listResources({ regions, demoMode, mockStore }))
    );

    const resources = [];
    const errors = [];

    results.forEach((result, index) => {
      const plugin = targetPlugins[index];
      if (result.status === 'fulfilled') {
        resources.push(...(result.value || []));
      } else {
        errors.push({
          service: plugin.id,
          message: result.reason?.message || `Failed to query ${plugin.name}`,
        });
      }
    });

    const wantsSupplemental =
      services.length === 0 ||
      services.some((s) =>
        ['ecs', 'elb', 'nat', 'elasticache', 'dynamodb', 'ebs', 'bedrock', 'codepipeline'].includes(s)
      );
    if (wantsSupplemental) {
      try {
        const infra = await listSupplementalInfraResources({ regions, demoMode, mockStore });
        const filteredInfra =
          services.length === 0 ? infra : infra.filter((item) => services.includes(item.service));
        resources.push(...filteredInfra);
      } catch {
        // Non-fatal if supplemental infra discovery is unavailable
      }
    }

    resources.sort((a, b) => a.service.localeCompare(b.service) || a.name.localeCompare(b.name));
    const classified = resources.map((res) =>
      this.productClassifier.classifyResource(enrichResourceWithCost(res))
    );
    // A disk with no tags of its own belongs with the server it is attached to.
    const servers = new Map(classified.filter((r) => r.service === 'ec2').map((r) => [r.id, r]));
    for (const disk of classified) {
      const server = disk.service === 'ebs' && disk.classificationSource === 'fallback' ? servers.get(disk.metadata?.attachedTo) : null;
      if (server) Object.assign(disk, { name: `${server.name}-disk`, product: server.product, productColor: server.productColor, classificationSource: 'attached-server' });
    }

    return {
      resources: classified,
      errors,
    };
  }

  async performAction({
    serviceId,
    resourceId,
    action,
    region,
    demoMode = true,
    mockStore,
    sseEmitter,
    transitionDelayMs,
  }) {
    const plugin = this.getPlugin(serviceId);
    if (!plugin) {
      const err = new Error(`Unsupported service plugin: ${serviceId}`);
      err.statusCode = 404;
      throw err;
    }

    if (typeof plugin.performAction !== 'function' || !(plugin.supportedActions || []).includes(action)) {
      const err = new Error(`Action "${action}" is not supported by ${plugin.name} plugin.`);
      err.statusCode = 400;
      throw err;
    }

    return plugin.performAction({
      resourceId,
      action,
      region,
      demoMode,
      mockStore,
      sseEmitter,
      transitionDelayMs,
    });
  }
}

export const pluginRegistry = new PluginRegistry();

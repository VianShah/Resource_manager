import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { defaultVendorStore } from './vendorStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VENDORS_DIR = path.resolve(__dirname, '../vendors');
const CACHE_TTL_MS = 60_000;

export function maskNumber(value, keep = 4) {
  const s = String(value ?? '');
  if (s.length <= keep) return '*'.repeat(s.length);
  return '*'.repeat(s.length - keep) + s.slice(-keep);
}

/** Replace any configured secret value found in text so it can never reach a log, API response or the UI. */
export function redactSecrets(text, secrets = []) {
  let out = String(text ?? '');
  for (const secret of secrets) {
    if (secret && String(secret).length >= 6) out = out.split(String(secret)).join('***');
  }
  return out;
}

function num(value) {
  return value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
}

/**
 * Every vendor adapter returns this one shape (anything missing becomes null/[]):
 *  spendInr / spendBasis   what it cost this month, and whether that is 'billed' (vendor figure),
 *                          'estimated' (we priced usage) or 'manual' (typed in)
 *  balance                 { amountInr, label } credit balance or amount owed
 *  usage                   [{ label, value, unit }] volumes, concurrency, quotas
 *  series                  [{ day, inr }] daily spend where the vendor gives it
 *  unverified              things we could not confirm against official docs (shown on screen)
 */
export function normalizeVendorResult(raw = {}) {
  return {
    spendInr: num(raw.spendInr),
    spendBasis: raw.spendBasis || null,
    balance: raw.balance ? { amountInr: num(raw.balance.amountInr), label: raw.balance.label || 'Balance' } : null,
    usage: Array.isArray(raw.usage) ? raw.usage.map((u) => ({ label: String(u.label), value: u.value, unit: u.unit || '' })) : [],
    series: Array.isArray(raw.series) ? raw.series.map((s) => ({ day: s.day, inr: num(s.inr) ?? 0 })) : [],
    byProduct: raw.byProduct && typeof raw.byProduct === 'object' ? raw.byProduct : {},
    hourly: Array.isArray(raw.hourly) ? raw.hourly : [],
    warnings: Array.isArray(raw.warnings) ? raw.warnings : [],
    notes: Array.isArray(raw.notes) ? raw.notes : [],
    unverified: Array.isArray(raw.unverified) ? raw.unverified : [],
    asOf: raw.asOf || null,
    freshness: raw.freshness || null,
  };
}

/**
 * Discovers vendor adapters in /backend/vendors/*.js. Each default-exports
 * { id, name, category, envKeys, secretKeys?, collect(ctx) }.
 * One vendor failing never affects the others.
 */
export class VendorRegistry {
  constructor({ dir = VENDORS_DIR, store = defaultVendorStore, env = process.env, fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
    this.dir = dir;
    this.store = store;
    this.env = env;
    this.fetch = fetchImpl;
    this.now = now;
    this.vendors = new Map();
    this.cache = null;
  }

  async loadVendors() {
    this.vendors.clear();
    const entries = await fs.readdir(this.dir, { withFileTypes: true });
    const files = entries.filter((e) => e.isFile() && e.name.endsWith('.js') && !e.name.startsWith('_')).map((e) => e.name).sort();
    for (const file of files) {
      const mod = await import(pathToFileURL(path.join(this.dir, file)).href);
      const vendor = mod.default;
      if (!vendor?.id || typeof vendor.collect !== 'function') {
        throw new Error(`Invalid vendor adapter in ${file}: must default-export { id, collect }.`);
      }
      this.vendors.set(vendor.id, vendor);
    }
    return this.list();
  }

  list() {
    return Array.from(this.vendors.values()).map((v) => ({ id: v.id, name: v.name, category: v.category || 'Other' }));
  }

  get(id) {
    return this.vendors.get(id) || null;
  }

  isConfigured(vendor) {
    const keys = vendor.envKeys || [];
    return keys.length === 0 || keys.every((k) => String(this.env[k] || '').trim() !== '');
  }

  async collectOne(vendor) {
    const started = Date.now();
    const base = { id: vendor.id, name: vendor.name, category: vendor.category || 'Other', mode: vendor.mode || 'api' };
    const secrets = [...(vendor.envKeys || []), ...(vendor.secretKeys || [])].map((k) => this.env[k]);
    const manual = await this.store.getManual(vendor.id);

    if (!this.isConfigured(vendor) && !manual && vendor.mode !== 'ingest') {
      return {
        ...base, status: 'not_configured', configured: false, ...normalizeVendorResult(),
        error: null, setup: vendor.setup || `Set ${(vendor.envKeys || []).join(', ')} in .env`, durationMs: 0,
      };
    }
    try {
      const raw = await vendor.collect({
        env: this.env,
        fetch: this.fetch,
        now: this.now(),
        store: this.store,
        manual,
        usdInr: Number(this.env.USD_INR) || 88,
      });
      const result = normalizeVendorResult(raw);
      if (manual && result.spendInr === null && manual.spendMtdInr !== undefined) {
        result.spendInr = manual.spendMtdInr;
        result.spendBasis = 'manual';
      }
      if (manual && !result.balance && manual.balanceInr !== undefined) {
        result.balance = { amountInr: manual.balanceInr, label: 'Balance (entered by hand)' };
      }
      return {
        ...base, status: 'ok', configured: this.isConfigured(vendor), ...result,
        manualUpdatedAt: manual?.updatedAt || null, error: null, durationMs: Date.now() - started,
      };
    } catch (err) {
      return {
        ...base, status: 'error', configured: this.isConfigured(vendor), ...normalizeVendorResult(),
        error: redactSecrets(err?.message || 'collection failed', secrets), durationMs: Date.now() - started,
      };
    }
  }

  async collectAll({ forceRefresh = false } = {}) {
    if (!forceRefresh && this.cache && this.cache.expiresAt > Date.now()) return this.cache.value;
    const vendors = await Promise.all(Array.from(this.vendors.values()).map((v) => this.collectOne(v)));
    const totalInr = vendors.reduce((sum, v) => sum + (v.spendInr || 0), 0);
    const value = {
      vendors,
      totals: {
        spendInr: Math.round(totalInr * 100) / 100,
        reporting: vendors.filter((v) => v.spendInr !== null).length,
        notReporting: vendors.filter((v) => v.spendInr === null).map((v) => v.id),
      },
      usdInr: Number(this.env.USD_INR) || 88,
      generatedAt: this.now().toISOString(),
    };
    this.cache = { value, expiresAt: Date.now() + CACHE_TTL_MS };
    return value;
  }

  invalidate() {
    this.cache = null;
  }
}

export const defaultVendorRegistry = new VendorRegistry();

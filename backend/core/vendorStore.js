import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isKvEnabled, kvGetJson, kvSetJson } from './kvBackend.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Vercel's code folder is read-only: without Redis, fall back to /tmp (kept only while that instance lives).
export const dataDir = () => (process.env.VERCEL ? path.join(os.tmpdir(), 'cloudpulse') : path.resolve(__dirname, '../data'));
const DEFAULT_FILE = path.join(dataDir(), 'vendor-store.json');
const MAX_EVENTS = 50_000;
const KV_KEY = 'vendor-store';
const KV_RELOAD_MS = 30_000; // other Vercel instances may have written since we last read

/** Union of two store documents: daily roll-ups merged, newest manual entry wins, events de-duplicated. */
export function mergeStoreData(remote, local) {
  const out = { manual: { ...(remote?.manual || {}) }, events: [...(remote?.events || [])], daily: {} };
  for (const [id, entry] of Object.entries(local?.manual || {})) {
    const prev = out.manual[id];
    if (!prev || String(entry.updatedAt || '') >= String(prev.updatedAt || '')) out.manual[id] = entry;
  }
  const seen = new Set(out.events.map((e) => `${e.vendor}|${e.ref || ''}|${e.ts}`));
  for (const e of local?.events || []) {
    const k = `${e.vendor}|${e.ref || ''}|${e.ts}`;
    if (!seen.has(k)) { seen.add(k); out.events.push(e); }
  }
  for (const src of [remote?.daily || {}, local?.daily || {}]) {
    for (const [vendor, days] of Object.entries(src)) out.daily[vendor] = { ...(out.daily[vendor] || {}), ...days };
  }
  return out;
}

/**
 * Small JSON-file store for the two things vendors cannot tell us themselves:
 *  - manual entries (credit balances, invoice totals typed in by a person)
 *  - usage events pushed by our own agents (for vendors with no usage API)
 * Lives in backend/data/ (git-ignored). Never holds API keys.
 */
export class VendorStore {
  constructor({ file = DEFAULT_FILE, useKv = null } = {}) {
    this.file = file;
    this.useKv = useKv; // null = decide from env (Redis when configured, else the JSON file)
    this.loadedAt = 0;
    this.data = null;
    this.writing = Promise.resolve();
  }

  kv() {
    return this.useKv ?? isKvEnabled();
  }

  async load() {
    if (this.data && !(this.kv() && Date.now() - this.loadedAt > KV_RELOAD_MS)) return this.data;
    try {
      if (this.kv()) {
        const remote = (await kvGetJson(KV_KEY)) || { manual: {}, events: [] };
        this.data = this.data ? mergeStoreData(remote, this.data) : remote;
      } else {
        this.data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      }
    } catch {
      this.data ||= { manual: {}, events: [] };
    }
    this.loadedAt = Date.now();
    this.data.manual ||= {};
    this.data.events ||= [];
    return this.data;
  }

  async save() {
    if (this.kv()) {
      // Read-merge-write so two Vercel instances do not wipe each other's roll-ups.
      this.writing = this.writing.then(async () => {
        const remote = (await kvGetJson(KV_KEY).catch(() => null)) || {};
        this.data = mergeStoreData(remote, this.data);
        await kvSetJson(KV_KEY, this.data);
        this.loadedAt = Date.now();
      }).catch((err) => {
        if (!this.warned) console.warn(`[vendor-store] Redis save failed (${err.message}); keeping data in memory only.`);
        this.warned = true;
      });
      return this.writing;
    }
    const snapshot = JSON.stringify(this.data);
    this.writing = this.writing
      .then(async () => {
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        await fs.writeFile(this.file, snapshot, 'utf8');
      })
      .catch((err) => {
        // A disk we cannot write must never stop the numbers: keep them in memory and say so once.
        if (!this.warned) console.warn(`[vendor-store] cannot save to ${this.file} (${err.code || err.message}); keeping data in memory only.`);
        this.warned = true;
      });
    return this.writing;
  }

  /** Manual entry: { balanceInr?, spendMtdInr?, note?, ... } stamped with when it was typed in. */
  async setManual(vendorId, entry, now = new Date()) {
    const data = await this.load();
    const clean = {};
    for (const key of ['balanceInr', 'spendMtdInr', 'creditLimitInr']) {
      if (entry[key] !== undefined && entry[key] !== null && entry[key] !== '') {
        const n = Number(entry[key]);
        if (!Number.isFinite(n)) {
          const err = new Error(`${key} must be a number`);
          err.statusCode = 422;
          throw err;
        }
        clean[key] = n;
      }
    }
    if (typeof entry.note === 'string') clean.note = entry.note.slice(0, 300);
    if (Object.keys(clean).length === 0) {
      const err = new Error('Provide at least one of balanceInr, spendMtdInr, creditLimitInr');
      err.statusCode = 422;
      throw err;
    }
    data.manual[vendorId] = { ...(data.manual[vendorId] || {}), ...clean, updatedAt: now.toISOString() };
    await this.save();
    return data.manual[vendorId];
  }

  async getManual(vendorId) {
    return (await this.load()).manual[vendorId] || null;
  }

  /** Idempotent on `ref`: the same event sent twice is stored once. */
  async addEvent(vendorId, event, now = new Date()) {
    const data = await this.load();
    const ref = event.ref ? String(event.ref).slice(0, 120) : null;
    if (ref && data.events.some((e) => e.vendor === vendorId && e.ref === ref)) {
      return { stored: false, duplicate: true };
    }
    const costInr = Number(event.costInr);
    if (!Number.isFinite(costInr) || costInr < 0) {
      const err = new Error('costInr must be a number >= 0');
      err.statusCode = 422;
      throw err;
    }
    data.events.push({
      vendor: vendorId,
      ref,
      ts: event.ts ? new Date(event.ts).toISOString() : now.toISOString(),
      costInr,
      product: String(event.product || 'EXTRAS').toUpperCase().slice(0, 20),
      campaign: event.campaign ? String(event.campaign).slice(0, 80) : null,
      kind: event.kind ? String(event.kind).slice(0, 40) : null,
      units: event.units && typeof event.units === 'object' ? event.units : null,
    });
    if (data.events.length > MAX_EVENTS) data.events.splice(0, data.events.length - MAX_EVENTS);
    await this.save();
    return { stored: true, duplicate: false };
  }

  /** Per-day roll-ups fetched from a vendor (finished days never change, so we keep them). */
  async setDaily(vendorId, key, day, aggregate) {
    const data = await this.load();
    data.daily ||= {};
    data.daily[vendorId] ||= {};
    data.daily[vendorId][`${key}|${day}`] = aggregate;
    await this.save();
  }

  async getDaily(vendorId, key) {
    const data = await this.load();
    const out = {};
    for (const [k, v] of Object.entries(data.daily?.[vendorId] || {})) {
      if (k.startsWith(`${key}|`)) out[k.split('|')[1]] = v;
    }
    return out;
  }

  async eventsFor(vendorId, { since } = {}) {
    const data = await this.load();
    const from = since ? new Date(since).getTime() : 0;
    return data.events.filter((e) => e.vendor === vendorId && new Date(e.ts).getTime() >= from);
  }
}

export const defaultVendorStore = new VendorStore();

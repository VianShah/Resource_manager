import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FILE = path.resolve(__dirname, '../data/vendor-store.json');
const MAX_EVENTS = 50_000;

/**
 * Small JSON-file store for the two things vendors cannot tell us themselves:
 *  - manual entries (credit balances, invoice totals typed in by a person)
 *  - usage events pushed by our own agents (for vendors with no usage API)
 * Lives in backend/data/ (git-ignored). Never holds API keys.
 */
export class VendorStore {
  constructor({ file = DEFAULT_FILE } = {}) {
    this.file = file;
    this.data = null;
    this.writing = Promise.resolve();
  }

  async load() {
    if (this.data) return this.data;
    try {
      this.data = JSON.parse(await fs.readFile(this.file, 'utf8'));
    } catch {
      this.data = { manual: {}, events: [] };
    }
    this.data.manual ||= {};
    this.data.events ||= [];
    return this.data;
  }

  async save() {
    const snapshot = JSON.stringify(this.data);
    this.writing = this.writing.then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await fs.writeFile(this.file, snapshot, 'utf8');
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

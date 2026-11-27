import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Last-known-good snapshots of LIVE data (AWS costs, AWS inventory per region, each company service).
 * Demo mode replays these, labelled with when they were captured, instead of inventing numbers.
 * Files live in backend/data/snapshots/ (git-ignored). They hold only what the dashboard already shows:
 * no API keys, no phone numbers.
 */
export class SnapshotStore {
  constructor({ dir = process.env.CLOUDPULSE_SNAPSHOT_DIR || path.resolve(__dirname, '../data/snapshots') } = {}) {
    this.dir = dir;
  }

  file(key) {
    return path.join(this.dir, `${String(key).replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
  }

  async write(key, data, savedAt = new Date()) {
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = `${this.file(key)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ savedAt: savedAt.toISOString(), data }), 'utf8');
    await fs.rename(tmp, this.file(key)); // atomic: a crash never leaves a half-written snapshot
  }

  /** @returns {{savedAt: string, data: any} | null} */
  async read(key) {
    try {
      const snap = JSON.parse(await fs.readFile(this.file(key), 'utf8'));
      return snap && snap.savedAt ? snap : null;
    } catch {
      return null;
    }
  }

  async keys(prefix = '') {
    try {
      return (await fs.readdir(this.dir)).filter((f) => f.endsWith('.json') && f.startsWith(prefix)).map((f) => f.slice(0, -5));
    } catch {
      return [];
    }
  }

  /** Oldest capture time among the snapshots whose key starts with `prefix` (the honest "how stale"), or null. */
  async oldest(prefix) {
    const times = [];
    for (const key of await this.keys(prefix)) {
      const snap = await this.read(key);
      if (snap) times.push(snap.savedAt);
    }
    return times.length ? times.sort()[0] : null;
  }

  async summary() {
    return {
      costs: await this.oldest('costs-'),
      billing: await this.oldest('billing'),
      inventory: await this.oldest('inventory-'),
      vendors: await this.oldest('vendor-'),
    };
  }
}

export const defaultSnapshotStore = new SnapshotStore();

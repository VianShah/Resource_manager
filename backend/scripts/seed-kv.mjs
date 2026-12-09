// One-off: copy this laptop's caches (backend/data) into the Vercel Redis store, so the hosted app does not
// spend its first runs rebuilding 30 days of Sarvam roll-ups and Vobiz history.
// Usage (from the project root):
//   vercel env pull .env.vercel
//   node --env-file=.env.vercel backend/scripts/seed-kv.mjs
// Holds no secrets itself; reads the Redis URL/token from env and never prints them.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isKvEnabled, kvSetJson } from '../core/kvBackend.js';

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data');

if (!isKvEnabled()) {
  console.error('Set KV_REST_API_URL and KV_REST_API_TOKEN (vercel env pull) first.');
  process.exit(1);
}

async function readJson(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

let count = 0;
for (const [file, key] of [['vendor-store.json', 'vendor-store'], ['cost-cache.json', 'cost-cache']]) {
  const doc = await readJson(path.join(dataDir, file));
  if (doc) {
    await kvSetJson(key, doc);
    count += 1;
    console.log(`copied ${file}`);
  }
}
const snapDir = path.join(dataDir, 'snapshots');
for (const f of (await fs.readdir(snapDir).catch(() => [])).filter((x) => x.endsWith('.json'))) {
  const doc = await readJson(path.join(snapDir, f));
  if (doc?.savedAt) {
    await kvSetJson(`snap:${f.slice(0, -5)}`, doc);
    count += 1;
  }
}
console.log(`done: ${count} documents copied to Redis`);

/**
 * Shared key-value storage for hosts with no lasting disk (Vercel).
 *
 * Locally and on a server with a disk, CloudPulse keeps its caches as JSON files in backend/data/.
 * On Vercel each request may run on a fresh machine and the disk is thrown away, so the same JSON
 * documents go to Redis instead (Upstash, added from the Vercel Marketplace). We talk to Upstash's
 * REST API with plain fetch, so no extra package is needed.
 *
 * Env (either pair; Vercel's Upstash integration sets the KV_* pair automatically):
 *   KV_REST_API_URL + KV_REST_API_TOKEN
 *   UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 * Never logs the token.
 */

const PREFIX = 'cloudpulse:';

export function kvConfig(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '';
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '';
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

export function isKvEnabled(env = process.env) {
  return Boolean(kvConfig(env));
}

async function command(args, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const cfg = kvConfig(env);
  if (!cfg) throw new Error('Redis storage is not configured');
  const res = await fetchImpl(cfg.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    throw new Error(`Redis ${args[0]} failed (HTTP ${res.status}${body.error ? `: ${body.error}` : ''})`);
  }
  return body.result;
}

/** Read one JSON document, or null when it does not exist. */
export async function kvGetJson(key, opts) {
  const raw = await command(['GET', PREFIX + key], opts);
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Write one JSON document. */
export async function kvSetJson(key, value, opts) {
  await command(['SET', PREFIX + key, JSON.stringify(value)], opts);
}

export async function kvDel(key, opts) {
  await command(['DEL', PREFIX + key], opts);
}

/** Keys (without the cloudpulse: prefix) that start with `prefix`. */
export async function kvKeys(prefix = '', opts) {
  const out = [];
  let cursor = '0';
  do {
    const [next, batch] = await command(['SCAN', cursor, 'MATCH', `${PREFIX}${prefix}*`, 'COUNT', '200'], opts);
    cursor = String(next);
    for (const k of batch || []) out.push(String(k).slice(PREFIX.length));
  } while (cursor !== '0');
  return out;
}

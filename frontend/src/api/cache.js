/**
 * One copy of each answer for the whole visit, so moving between pages never waits for the server again.
 * The same question asked twice at once shares one request. Errors are never kept. Refresh buttons clear it.
 */
export const KEEP_MS = 30 * 60_000;
const INCOMPLETE_MS = 30_000; // the server said some days are still loading: ask again soon
const entries = new Map();

const incomplete = (data) => [...(data?.gaps || []), ...(data?.notes || [])].some((n) => /not fully loaded/.test(n));
const fresh = (e, now) => e && (!e.done || now - e.at < (e.incomplete ? INCOMPLETE_MS : KEEP_MS));

export function cachedLoad(key, load, { force = false, now = Date.now } = {}) {
  const hit = entries.get(key);
  if (!force && fresh(hit, now())) return hit.promise;
  const entry = { done: false, at: 0, data: undefined, incomplete: false, promise: null };
  entry.promise = Promise.resolve().then(load).then(
    (data) => Object.assign(entry, { done: true, at: now(), data, incomplete: incomplete(data) }).data,
    (err) => { if (entries.get(key) === entry) entries.delete(key); throw err; }
  );
  entries.set(key, entry);
  return entry.promise;
}

/** The kept answer right now, or null: lets a page draw at once. A partly loaded one still counts; cachedLoad replaces it. */
export function peek(key, now = Date.now) {
  const hit = entries.get(key);
  return hit?.done && now() - hit.at < KEEP_MS ? hit.data : null;
}

export const clearCache = () => entries.clear();

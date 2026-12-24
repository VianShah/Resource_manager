import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedLoad, clearCache, KEEP_MS, peek } from '../../frontend/src/api/cache.js';

test('page cache: one request per question, shared while in flight, refreshed on force, expiry and clear', async () => {
  clearCache();
  let calls = 0;
  let t = 1000;
  const now = () => t;
  const load = async () => ({ n: ++calls });
  const [a, b] = await Promise.all([cachedLoad('k', load, { now }), cachedLoad('k', load, { now })]);
  assert.equal(a, b);
  assert.equal(peek('k', now).n, 1);
  assert.equal((await cachedLoad('k', load, { now })).n, 1);
  assert.equal((await cachedLoad('k', load, { now, force: true })).n, 2);
  t += KEEP_MS + 1;
  assert.equal(peek('k', now), null);
  assert.equal((await cachedLoad('k', load, { now })).n, 3);
  clearCache();
  assert.equal((await cachedLoad('k', load, { now })).n, 4);
});

test('page cache: errors are not kept and a partly loaded answer is kept only briefly', async () => {
  clearCache();
  let t = 0;
  const now = () => t;
  await assert.rejects(cachedLoad('bad', async () => { throw new Error('x'); }, { now }));
  assert.equal(await cachedLoad('bad', async () => 'ok', { now }), 'ok');
  let calls = 0;
  const load = async () => ({ n: ++calls, gaps: ['Sarvam: 2 days are not fully loaded yet.'] });
  await cachedLoad('part', load, { now });
  t = 31_000;
  assert.equal((await cachedLoad('part', load, { now })).n, 2);
});

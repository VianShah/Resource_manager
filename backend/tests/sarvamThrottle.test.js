import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

import { VendorRegistry } from '../core/vendorRegistry.js';
import { VendorStore } from '../core/vendorStore.js';
import { resetSarvamPause } from '../vendors/sarvamvoice.js';

// Sarvam answered HTTP 429 on 28-Nov-2026. The card must keep showing what is already loaded, not go blank.

const NOW = new Date('2026-11-28T10:00:00Z'); // 15:30 IST on 28 Nov
const json = (body, status = 200, headers = {}) => ({ ok: status < 400, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => body });
const ENV = { SARVAM_APPS_API_KEY: 'key_abcdef123456', SARVAM_ORG_ID: 'o', SARVAM_WORKSPACE_ID: 'w', SARVAM_APP_IDS: 'app_zzzz9999', SARVAM_VOICE_PLAN: 'billed_average' };
const day = (units) => ({ v: 4, rate: 3.29, attempts: 100, connected: 20, answered: 20, seconds: 1200, billableMin: units, costInr: 0, outboundOutsideWindow: 0, status: {}, hourly: Array.from({ length: 24 }, (_, h) => ({ hour: h, attempts: 0, connected: 0 })), fetchedAt: '2026-11-27T20:00:00.000Z' });

async function setup() {
  const store = new VendorStore({ file: path.join(os.tmpdir(), `thr-${Date.now()}-${Math.random().toString(36).slice(2)}.json`) });
  // two FINAL days already loaded (saved the next morning), 10 units each
  await store.setDaily('sarvam-voice', 'app_zzzz9999', '2026-11-25', { ...day(10), fetchedAt: '2026-11-26T05:00:00.000Z' });
  await store.setDaily('sarvam-voice', 'app_zzzz9999', '2026-11-26', { ...day(10), fetchedAt: '2026-11-27T05:00:00.000Z' });
  return store;
}

test('a 429 does not blank the card: loaded days stay on screen, with a note, and the cost uses the current rate', async () => {
  resetSarvamPause();
  const store = await setup();
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return json({}, 429, { 'retry-after': '120' }); };
  const reg = new VendorRegistry({ env: ENV, fetchImpl, store, now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam-voice'));
  assert.equal(v.status, 'ok', 'rate limiting must not turn the card into an error');
  assert.equal(v.spendInr, Math.round(20 * 3.29 * 100) / 100, 'the 2 loaded days (20 units) at the current rate');
  assert.match(v.notes.join(' '), /slowing us down.*already loaded/i);
  assert.equal(calls, 1, 'stop at the first 429, do not keep asking');

  // while Sarvam says "wait", the next refresh makes NO requests at all
  const before = calls;
  reg.invalidate();
  const again = await reg.collectOne(reg.get('sarvam-voice'));
  assert.equal(calls, before, 'no requests while paused (Retry-After honoured)');
  assert.equal(again.status, 'ok');
  assert.equal(again.spendInr, v.spendInr);
  resetSarvamPause();
});

test('a different rate re-prices cached days instead of showing old prices', async () => {
  resetSarvamPause();
  const store = await setup();
  const fetchImpl = async () => json({}, 429);
  const reg = new VendorRegistry({ env: { ...ENV, SARVAM_VOICE_RATE_INR_PER_MIN: '4' }, fetchImpl, store, now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam-voice'));
  assert.equal(v.spendInr, 80); // 20 units x 4.00
  resetSarvamPause();
});

test('other Sarvam failures still surface as errors (only 429 is treated as "slow down")', async () => {
  resetSarvamPause();
  const store = await setup();
  const reg = new VendorRegistry({ env: ENV, fetchImpl: async () => json({}, 403), store, now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam-voice'));
  assert.equal(v.status, 'error');
  assert.match(v.error, /credentials rejected/);
  resetSarvamPause();
});

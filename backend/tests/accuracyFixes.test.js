import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

import { VendorRegistry } from '../core/vendorRegistry.js';
import { VendorStore } from '../core/vendorStore.js';
import { aggregateAttempts } from '../vendors/sarvamvoice.js';

// Fixes found by cross-checking the dashboard against independent sources on 28-Nov-2026.

const NOW = new Date('2026-11-28T10:00:00Z'); // 15:30 IST on 28 Nov
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const tmpStore = () => new VendorStore({ file: path.join(os.tmpdir(), `acc-${Date.now()}-${Math.random().toString(36).slice(2)}.json`) });

// ---- Vobiz: spend is the LEDGER total, not just call charges
const VOBIZ_ENV = { VOBIZ_AUTH_ID: 'MA_TEST', VOBIZ_AUTH_TOKEN: 'tok_abcdef123456' };
const ledger = {
  summary: {
    total_debit: 34219.6,
    total_credit: 0,
    by_reference_type: [
      { reference_type: 'cdr', total_debit: 10243.17, count: 31030 },
      { reference_type: 'channel_rental', total_debit: 9000, count: 1 },
      { reference_type: 'stream_cdr', total_debit: 4428.23, count: 23781 },
      { reference_type: 'did_rental', total_debit: 3700, count: 7 },
      { reference_type: 'recording', total_debit: 3248.2, count: 27267 },
      { reference_type: 'did_purchase', total_debit: 2200, count: 4 },
      { reference_type: 'did_release', total_debit: 1400, count: 2 },
    ],
  },
};
function vobizFetch({ ledgerStatus = 200 } = {}) {
  const seen = [];
  const fn = async (url) => {
    const u = String(url);
    seen.push(u);
    if (u.includes('/transactions')) return ledgerStatus === 200 ? json(ledger) : json({}, ledgerStatus);
    if (u.includes('/balance/')) return json({ available_balance: -100, credit_limit: 1000, is_postpaid: true });
    if (u.includes('/concurrency')) return json({ concurrent_calls: 0, max_concurrent: 100, utilization_pct: 0 });
    return json({ summary: { totalCalls: 153118, answeredCalls: 30000, answerRate: 19.6, total_billable_seconds: 600000, total_cost: 10243.17 } });
  };
  return { fn, seen };
}

test('Vobiz total spend is the ledger total with a breakdown, and call charges alone match the call records', async () => {
  const { fn, seen } = vobizFetch();
  const reg = new VendorRegistry({ env: VOBIZ_ENV, fetchImpl: fn, store: tmpStore(), now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('vobiz'));
  assert.equal(v.status, 'ok');
  assert.equal(v.spendInr, 34219.6, 'headline is everything debited, not only call minutes');
  assert.equal(v.spendBasis, 'billed');
  const row = (label) => v.usage.find((u) => u.label === label)?.value;
  assert.equal(row('Spend: Call charges'), 10243.17);
  assert.equal(row('Spend: Channel rental'), 9000);
  assert.equal(row('Spend: Streaming'), 4428.23);
  assert.equal(row('Spend: Recordings'), 3248.2);
  assert.equal(row('Spend: Number rental'), 3700);
  assert.equal(row('Spend: Number purchase'), 2200);
  assert.equal(row('Spend: Number release'), 1400);
  assert.match(v.notes.join(' '), /Call charges alone are ₹10243\.17/);
  // the ledger is asked for IST dates with the "+" encoded, from the 1st of the month to tomorrow
  const q = decodeURIComponent(seen.find((u) => u.includes('/transactions')));
  assert.match(q, /from_date=2026-11-01T00:00:00\+05:30/);
  assert.match(q, /to_date=2026-11-29T00:00:00\+05:30/);
  assert.ok(seen.find((u) => u.includes('/transactions')).includes('%2B05%3A30'), 'raw + would make Vobiz answer 500');
});

test('if the Vobiz ledger is unavailable, the card says it shows call charges only instead of pretending it is the total', async () => {
  const { fn } = vobizFetch({ ledgerStatus: 500 });
  const reg = new VendorRegistry({ env: VOBIZ_ENV, fetchImpl: fn, store: tmpStore(), now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('vobiz'));
  assert.equal(v.status, 'ok');
  assert.equal(v.spendInr, 10243.17);
  assert.match(v.notes.join(' '), /ledger was unavailable.*call charges only.*NOT included/i);
});

// ---- Sarvam: answered means talk time, not just Sarvam's "connected" status
test('answered counts only connected calls with real talk time (connected alone overstates it)', () => {
  const at = '2026-11-27T05:00:00Z';
  const rows = [
    { start_datetime: at, connectivity_status: 'connected', duration_in_seconds: 45 },
    { start_datetime: at, connectivity_status: 'connected', duration_in_seconds: 0 },   // connected, nobody spoke
    { start_datetime: at, connectivity_status: 'connected', duration_in_seconds: 0 },
    { start_datetime: at, connectivity_status: 'no_answer', duration_in_seconds: 0 },
  ];
  const a = aggregateAttempts(rows, 3.29);
  assert.equal(a.connected, 3);
  assert.equal(a.answered, 1);
  assert.equal(a.billableMin, 1); // only the real conversation is billed
});

// ---- Sarvam: a day saved while it was still in progress is fetched again once the day is over
test('a partial day saved earlier the same day is re-fetched after midnight, but a final day is not', async () => {
  const store = tmpStore();
  const env = { SARVAM_APPS_API_KEY: 'key_abcdef123456', SARVAM_ORG_ID: 'o', SARVAM_WORKSPACE_ID: 'w', SARVAM_APP_IDS: 'app_zzzz9999', SARVAM_VOICE_PLAN: 'payg' };
  const partial = (fetchedAt) => ({ v: 4, rate: 3.5, attempts: 10, connected: 2, answered: 2, seconds: 100, billableMin: 2, costInr: 7, outboundOutsideWindow: 0, status: {}, hourly: Array.from({ length: 24 }, (_, h) => ({ hour: h, attempts: 0, connected: 0 })), fetchedAt });
  // 27 Nov was saved at 11:00 IST on 27 Nov (still in progress). 26 Nov was saved on 27 Nov (final).
  await store.setDaily('sarvam-voice', 'app_zzzz9999', '2026-11-27', partial('2026-11-27T05:30:00.000Z'));
  await store.setDaily('sarvam-voice', 'app_zzzz9999', '2026-11-26', partial('2026-11-27T05:30:00.000Z'));
  const requestedDays = new Set();
  const fetchImpl = async (url) => {
    requestedDays.add(decodeURIComponent(new URL(url).searchParams.get('start_datetime')).slice(0, 10));
    return json({ attempts: [] });
  };
  const reg = new VendorRegistry({ env, fetchImpl, store, now: () => NOW });
  await reg.loadVendors();
  await reg.collectOne(reg.get('sarvam-voice'));
  assert.ok(requestedDays.has('2026-11-27'), 'the partial 27 Nov must be fetched again');
  assert.ok(!requestedDays.has('2026-11-26'), 'a day that was already final must not be fetched again');
});

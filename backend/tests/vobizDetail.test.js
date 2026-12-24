import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { createApp } from '../server.js';
import { VendorRegistry } from '../core/vendorRegistry.js';
import { VendorStore } from '../core/vendorStore.js';
import { SnapshotStore } from '../core/snapshotStore.js';

// Vobiz card: click for today + the last 7 days.

const NOW = new Date('2026-11-28T10:00:00Z'); // 15:30 IST on 28 Nov 2026
const ENV = { VOBIZ_AUTH_ID: 'MA_TEST', VOBIZ_AUTH_TOKEN: 'tok_abcdef123456' };
const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const dayNum = (iso) => Number(iso.slice(8, 10));

/** A fake Vobiz where every number is derived from the day of the month, so each row is checkable by hand:
 *  calls d*100, answered d*10, call charges d, ledger total d*2 (calls d + recording d/2 + channel rental d/2). */
function fakeVobiz({ ledgerStatus = 200, cdrStatus = 200 } = {}) {
  const seen = [];
  const fn = async (url) => {
    const u = new URL(String(url));
    seen.push(u.pathname + u.search);
    if (u.pathname.endsWith('/cdr')) {
      if (cdrStatus !== 200) return json({}, cdrStatus);
      const d = dayNum(u.searchParams.get('start_date'));
      return json({ summary: { totalCalls: d * 100, answeredCalls: d * 10, total_cost: d } });
    }
    if (u.pathname.endsWith('/transactions')) {
      if (ledgerStatus !== 200) return json({}, ledgerStatus);
      const d = dayNum(u.searchParams.get('from_date'));
      return json({ summary: { total_debit: d * 2, by_reference_type: [
        { reference_type: 'cdr', total_debit: d }, { reference_type: 'recording', total_debit: d / 2 }, { reference_type: 'channel_rental', total_debit: d / 2 },
      ] } });
    }
    return json({});
  };
  return { fn, seen };
}

const registry = (fetchImpl, env = ENV) =>
  new VendorRegistry({ env, fetchImpl, store: new VendorStore({ file: path.join(os.tmpdir(), `vd-${uniq()}.json`) }), now: () => NOW });

test('detail returns today plus the 7 days before it, with the right numbers per day', async () => {
  const { fn } = fakeVobiz();
  const reg = registry(fn);
  await reg.loadVendors();
  const d = await reg.getDetail('vobiz');
  assert.deepEqual(d.days.map((r) => r.date), ['2026-11-28', '2026-11-27', '2026-11-26', '2026-11-25', '2026-11-24', '2026-11-23', '2026-11-22', '2026-11-21']);
  assert.deepEqual(d.days.map((r) => r.isToday), [true, false, false, false, false, false, false, false]);
  const today = d.days[0];
  assert.equal(today.calls, 2800);
  assert.equal(today.answered, 280);
  assert.equal(today.callChargesInr, 28);
  assert.equal(today.totalDebitedInr, 56);
  assert.equal(today.streamingAndRecordingsInr, 14);
  assert.equal(today.rentalsAndNumbersInr, 14);
  assert.equal(today.byType.channel_rental, 14);
  // the "last 7 days" total is the 7 COMPLETE days (21 to 27 Nov), not including today
  assert.equal(d.last7Days.from, '2026-11-21');
  assert.equal(d.last7Days.to, '2026-11-27');
  assert.equal(d.last7Days.calls, 100 * (21 + 22 + 23 + 24 + 25 + 26 + 27));
  assert.equal(d.last7Days.answered, 10 * 168);
  assert.equal(d.last7Days.callChargesInr, 168);
  assert.equal(d.last7Days.totalDebitedInr, 336);
});

test('detail asks Vobiz for IST days, call-record end dates are exclusive, and the + in the ledger offset is encoded', async () => {
  const { fn, seen } = fakeVobiz();
  const reg = registry(fn);
  await reg.loadVendors();
  await reg.getDetail('vobiz');
  assert.equal(seen.length, 16, '8 days x (call records + ledger)');
  const todayCdr = seen.find((s) => s.includes('/cdr') && s.includes('start_date=2026-11-28'));
  assert.match(todayCdr, /end_date=2026-11-29/);
  const todayLedger = seen.find((s) => s.includes('/transactions') && decodeURIComponent(s).includes('from_date=2026-11-28T00:00:00+05:30'));
  assert.ok(todayLedger, 'ledger window for today');
  assert.ok(todayLedger.includes('%2B05%3A30'), 'a raw "+" makes Vobiz answer 500');
  assert.match(decodeURIComponent(todayLedger), /to_date=2026-11-29T00:00:00\+05:30/);
});

test('late at night IST the "today" is still the IST day (not the UTC day)', async () => {
  const { fn } = fakeVobiz();
  const reg = new VendorRegistry({ env: ENV, fetchImpl: fn, store: new VendorStore({ file: path.join(os.tmpdir(), `vd-${uniq()}.json`) }), now: () => new Date('2026-11-27T20:30:00Z') }); // 02:00 IST on the 28th
  await reg.loadVendors();
  const d = await reg.getDetail('vobiz');
  assert.equal(d.days[0].date, '2026-11-28');
});

test('a failed ledger leaves total debited blank (not zero) and says so', async () => {
  const { fn } = fakeVobiz({ ledgerStatus: 500 });
  const reg = registry(fn);
  await reg.loadVendors();
  const d = await reg.getDetail('vobiz');
  assert.ok(d.days.every((r) => r.totalDebitedInr === null));
  assert.equal(d.days[0].callChargesInr, 28, 'call figures still shown');
  assert.equal(d.last7Days.totalDebitedInr, null);
  assert.match(d.notes.join(' '), /ledger did not answer.*blank, not zero/i);
});

test('detail is cached for 5 minutes, refreshes on request, and never leaks the token in an error', async () => {
  const { fn, seen } = fakeVobiz();
  const reg = registry(fn);
  await reg.loadVendors();
  await reg.getDetail('vobiz');
  const first = seen.length;
  await reg.getDetail('vobiz');
  assert.equal(seen.length, first, 'second call served from cache');
  await reg.getDetail('vobiz', { forceRefresh: true });
  assert.equal(seen.length, first * 2, 'forceRefresh asks Vobiz again');

  const bad = registry(async () => { throw new Error(`socket hang up for token tok_abcdef123456`); });
  await bad.loadVendors();
  await assert.rejects(bad.getDetail('vobiz'), (e) => e.statusCode === 502 && !e.message.includes('tok_abcdef123456') && e.message.includes('***'));
  const rejected = registry(fakeVobiz({ cdrStatus: 401 }).fn);
  await rejected.loadVendors();
  await assert.rejects(rejected.getDetail('vobiz'), /credentials rejected/);
});

test('services without a detail view, and unconnected services, are refused politely', async () => {
  const reg = registry(fakeVobiz().fn, {});
  await reg.loadVendors();
  await assert.rejects(reg.getDetail('airtel'), (e) => e.statusCode === 404);
  await assert.rejects(reg.getDetail('nope'), (e) => e.statusCode === 404);
  await assert.rejects(reg.getDetail('vobiz'), (e) => e.statusCode === 409 && /not connected/i.test(e.message));
  const all = await reg.collectAll({ forceRefresh: true });
  assert.equal(all.vendors.find((v) => v.id === 'vobiz').hasDetail, true);
  assert.equal(all.vendors.find((v) => v.id === 'airtel').hasDetail, false);
});

function request(base, pathname) {
  return new Promise((resolve, reject) => {
    http.get(new URL(base + pathname), (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : {} }));
    }).on('error', reject);
  });
}
function postJson(base, pathname, body) {
  return new Promise((resolve, reject) => {
    const r = http.request(new URL(base + pathname), { method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : {} }));
    });
    r.on('error', reject);
    r.write(JSON.stringify(body));
    r.end();
  });
}

test('API: live detail is saved, and demo mode replays that saved copy (no outside calls, 404 if never captured)', async () => {
  const { fn, seen } = fakeVobiz();
  const reg = registry(fn);
  const snaps = new SnapshotStore({ dir: path.join(os.tmpdir(), `vd-snap-${uniq()}`) });
  const app = await createApp({
    initialDemoMode: false,
    vendorRegistry: reg,
    vendorStore: reg.store,
    snapshotStore: snaps,
    credentialDetector: async () => ({ detected: true, accountId: '123456789012', source: 'test' }),
  });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await request(base, '/api/vendors/airtel/detail')).status, 404);
    const demoFirst = await (async () => { await postJson(base, '/api/mode', { demoMode: true }); return request(base, '/api/vendors/vobiz/detail'); })();
    assert.equal(demoFirst.status, 404, 'demo mode with nothing captured yet');
    await postJson(base, '/api/mode', { demoMode: false });

    const live = await request(base, '/api/vendors/vobiz/detail');
    assert.equal(live.status, 200);
    assert.equal(live.body.days.length, 8);
    assert.equal(live.body.demo, false);

    const callsBefore = seen.length;
    await postJson(base, '/api/mode', { demoMode: true });
    const replay = await request(base, '/api/vendors/vobiz/detail');
    assert.equal(replay.status, 200);
    assert.equal(replay.body.demo, true);
    assert.ok(replay.body.snapshotAt);
    assert.equal(replay.body.days[0].calls, 2800, 'the same numbers come back');
    assert.equal(seen.length, callsBefore, 'demo mode must not call Vobiz');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('API: an expired AWS sign-in does not lock the app in demo when another live source is connected', async () => {
  const reg = registry(fakeVobiz().fn);
  const app = await createApp({
    initialDemoMode: true,
    vendorRegistry: reg,
    vendorStore: reg.store,
    snapshotStore: new SnapshotStore({ dir: path.join(os.tmpdir(), `vd-mode-${uniq()}`) }),
    credentialDetector: async () => ({ detected: false, accountId: null, source: 'None detected' }),
  });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await postJson(`http://127.0.0.1:${server.address().port}`, '/api/mode', { demoMode: false });
    assert.equal(res.status, 200);
    assert.equal(res.body.demoMode, false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

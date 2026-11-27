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

// Demo mode replays the last LIVE numbers (with their age) instead of inventing numbers.

const NOW = new Date('2026-11-26T10:00:00Z');
const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const tmpDir = (label) => path.join(os.tmpdir(), `cp-${label}-${uniq()}`);
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const fakeCreds = async () => ({ detected: true, accountId: '123456789012', source: 'test' });

function registry(env, fetchImpl) {
  return new VendorRegistry({ env, fetchImpl, store: new VendorStore({ file: path.join(tmpDir('vs'), 'v.json') }), now: () => NOW });
}

async function startApp(opts) {
  const app = await createApp(opts);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

function request(base, method, pathname, { body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(new URL(base + pathname), { method, headers: { 'Content-Type': 'application/json' } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : {} }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test('demo mode replays the last live costs, vendors and inventory with their capture time, and makes no outside calls', async () => {
  const snaps = new SnapshotStore({ dir: tmpDir('snap') });
  let costCalls = 0;
  const costService = {
    async getCosts() { costCalls += 1; return { currency: 'USD', mtdTotal: 626.86, forecastedTotal: 1380.25, excludeCredits: true }; },
    async getBillingSummary() { return { credits: [{ id: 'c1' }] }; },
  };
  const live = [
    { id: 'i-1', name: 'voiz-api', service: 'ec2', serviceName: 'EC2', region: 'ap-south-1', status: 'running', type: 't3.small', tags: {}, product: 'Voiz' },
    { id: 'i-2', name: 'kollect-db', service: 'rds', serviceName: 'RDS', region: 'ap-south-1', status: 'running', type: 'db.t3', tags: {}, product: 'Kollect' },
  ];
  let inventoryCalls = 0;
  const pluginRegistry = {
    productClassifier: null,
    async loadPlugins() {},
    getPlugins: () => [],
    async listAllResources() { inventoryCalls += 1; return { resources: live, errors: [] }; },
    async performAction() { throw new Error('must not be called in snapshot demo'); },
  };
  let vendorFetches = 0;
  const reg = registry({ VOBIZ_AUTH_ID: 'MA_T', VOBIZ_AUTH_TOKEN: 'tok_abcdef123456' }, async (url) => {
    vendorFetches += 1;
    if (String(url).includes('/balance/')) return json({ available_balance: -100, credit_limit: 1000, is_postpaid: true });
    return json({ summary: { totalCalls: 10, answeredCalls: 2, answerRate: 20, total_billable_seconds: 120, total_cost: 99.5 } });
  });
  const { server, base } = await startApp({ initialDemoMode: false, costService, pluginRegistry, vendorRegistry: reg, vendorStore: reg.store, snapshotStore: snaps, credentialDetector: fakeCreds });
  try {
    // 1. Live pulls capture snapshots
    assert.equal((await request(base, 'GET', '/api/costs?excludeCredits=true')).body.mtdTotal, 626.86);
    assert.equal((await request(base, 'GET', '/api/costs?excludeCredits=false')).body.mtdTotal, 626.86);
    await request(base, 'GET', '/api/billing');
    assert.equal((await request(base, 'GET', '/api/resources?regions=ap-south-1')).body.resources.length, 2);
    assert.equal((await request(base, 'GET', '/api/vendors?forceRefresh=true')).body.vendors.find((v) => v.id === 'vobiz').spendInr, 99.5);

    // 2. Switch to demo: nothing outside is called, and the SAME numbers come back, stamped with their age
    const costBefore = costCalls;
    const invBefore = inventoryCalls;
    const fetchBefore = vendorFetches;
    assert.equal((await request(base, 'POST', '/api/mode', { body: { demoMode: true } })).body.demoMode, true);
    const costs = (await request(base, 'GET', '/api/costs?excludeCredits=true')).body;
    assert.equal(costs.mtdTotal, 626.86);
    assert.equal(costs.fromSnapshot, true);
    assert.match(costs.snapshotAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal((await request(base, 'GET', '/api/billing')).body.fromSnapshot, true);
    const inv = (await request(base, 'GET', '/api/resources?regions=ap-south-1')).body;
    assert.deepEqual(inv.resources.map((r) => r.id).sort(), ['i-1', 'i-2']);
    assert.ok(inv.meta.snapshotAt);
    const vend = (await request(base, 'GET', '/api/vendors')).body;
    assert.equal(vend.demo, true);
    assert.equal(vend.vendors.find((v) => v.id === 'vobiz').spendInr, 99.5);
    assert.ok(vend.vendors.find((v) => v.id === 'vobiz').snapshotAt);
    assert.equal(vend.vendors.find((v) => v.id === 'elevenlabs').status, 'no_snapshot'); // never captured: says so, no invented numbers
    assert.equal(costCalls, costBefore, 'demo mode must not call Cost Explorer');
    assert.equal(inventoryCalls, invBefore, 'demo mode must not scan AWS');
    assert.equal(vendorFetches, fetchBefore, 'demo mode must not call vendor APIs');

    // 3. The snapshot is read-only
    const act = await request(base, 'POST', '/api/resources/ec2/i-1/action', { body: { action: 'stop', region: 'ap-south-1' } });
    assert.equal(act.status, 409);
    assert.match(act.body.error, /read-only/);
    assert.notEqual((await request(base, 'GET', '/api/health')).body.snapshots.costs, null);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('demo mode with nothing captured yet falls back to simulated data and says so', async () => {
  const snaps = new SnapshotStore({ dir: tmpDir('snap-empty') });
  const costService = { async getCosts() { return { currency: 'USD', mtdTotal: 4911.93 }; }, async getBillingSummary() { return {}; } };
  const reg = registry({}, async () => json({}));
  const { server, base } = await startApp({ initialDemoMode: true, costService, vendorRegistry: reg, vendorStore: reg.store, snapshotStore: snaps, credentialDetector: fakeCreds });
  try {
    const c = (await request(base, 'GET', '/api/costs')).body;
    assert.equal(c.fromSnapshot, false);
    assert.equal(c.snapshotAt, null);
    const v = (await request(base, 'GET', '/api/vendors')).body;
    assert.ok(v.vendors.every((x) => x.status === 'no_snapshot'));
    assert.equal(v.snapshotAt, null);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('a vendor that errors does not overwrite its last good snapshot', async () => {
  const snaps = new SnapshotStore({ dir: tmpDir('snap-err') });
  let fail = false;
  const reg = registry({ VOBIZ_AUTH_ID: 'MA_T', VOBIZ_AUTH_TOKEN: 'tok_abcdef123456' }, async (url) => {
    if (fail) return json({}, 500);
    return String(url).includes('/balance/') ? json({ available_balance: 5 }) : json({ summary: { total_cost: 42 } });
  });
  const { server, base } = await startApp({ initialDemoMode: false, vendorRegistry: reg, vendorStore: reg.store, snapshotStore: snaps, credentialDetector: fakeCreds });
  try {
    await request(base, 'GET', '/api/vendors?forceRefresh=true');
    fail = true;
    const bad = (await request(base, 'GET', '/api/vendors?forceRefresh=true')).body.vendors.find((x) => x.id === 'vobiz');
    assert.equal(bad.status, 'error');
    await request(base, 'POST', '/api/mode', { body: { demoMode: true } });
    const replay = (await request(base, 'GET', '/api/vendors')).body.vendors.find((x) => x.id === 'vobiz');
    assert.equal(replay.status, 'ok');
    assert.equal(replay.spendInr, 42);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('snapshot store writes atomically and reports the oldest capture time', async () => {
  const snaps = new SnapshotStore({ dir: tmpDir('snap-store') });
  assert.equal(await snaps.read('nope'), null);
  await snaps.write('inventory-ap-south-1', [{ id: 'a' }], new Date('2026-11-26T08:00:00Z'));
  await snaps.write('inventory-us-east-1', [{ id: 'b' }], new Date('2026-11-26T09:00:00Z'));
  assert.equal((await snaps.read('inventory-ap-south-1')).data[0].id, 'a');
  assert.equal(await snaps.oldest('inventory-'), '2026-11-26T08:00:00.000Z');
  assert.equal((await snaps.summary()).costs, null);
});

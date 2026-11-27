import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { createApp, assertSafeToExpose } from '../server.js';
import { SnapshotStore } from '../core/snapshotStore.js';
import { VendorRegistry } from '../core/vendorRegistry.js';
import { VendorStore } from '../core/vendorStore.js';

const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

async function withApp(env, fn) {
  const saved = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  const store = new VendorStore({ file: path.join(os.tmpdir(), `hosting-vs-${uniq()}.json`) });
  const app = await createApp({
    initialDemoMode: true,
    snapshotStore: new SnapshotStore({ dir: path.join(os.tmpdir(), `hosting-snap-${uniq()}`) }),
    vendorStore: store,
    vendorRegistry: new VendorRegistry({ env: {}, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({}) }), store }),
    credentialDetector: async () => ({ detected: true, accountId: '123456789012', source: 'test' }),
  });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(base);
  } finally {
    await new Promise((r) => server.close(r));
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

function req(base, method, pathname, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(new URL(base + pathname), { method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: data }));
    });
    r.on('error', reject);
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

test('with CLOUDPULSE_PASSWORD set every page and API needs the login, except the data-free health check', async () => {
  await withApp({ CLOUDPULSE_PASSWORD: 'pw-123456', CLOUDPULSE_USER: undefined }, async (base) => {
    for (const p of ['/api/health', '/api/costs', '/api/resources', '/api/vendors', '/api/export?format=csv']) {
      const r = await req(base, 'GET', p);
      assert.equal(r.status, 401, p);
      assert.match(r.headers['www-authenticate'], /Basic/);
      assert.ok(!r.text.includes('123456789012'), 'no account detail before login');
    }
    assert.equal((await req(base, 'GET', '/healthz')).status, 200);
    assert.equal((await req(base, 'GET', '/api/health', { headers: { Authorization: basic('admin', 'wrong') } })).status, 401);
    assert.equal((await req(base, 'GET', '/api/health', { headers: { Authorization: basic('root', 'pw-123456') } })).status, 401);
    assert.equal((await req(base, 'GET', '/api/health', { headers: { Authorization: 'Basic !!!' } })).status, 401);
    assert.equal((await req(base, 'GET', '/api/health', { headers: { Authorization: basic('admin', 'pw-123456') } })).status, 200);
    // passwords containing a colon still work
  });
  await withApp({ CLOUDPULSE_PASSWORD: 'a:b:c', CLOUDPULSE_USER: 'ops' }, async (base) => {
    assert.equal((await req(base, 'GET', '/api/health', { headers: { Authorization: basic('ops', 'a:b:c') } })).status, 200);
  });
});

test('agent write routes keep their own bearer token and are not blocked by the browser login', async () => {
  await withApp({ CLOUDPULSE_PASSWORD: 'pw-123456', VENDOR_INGEST_TOKEN: 'ingest-token-123456' }, async (base) => {
    const noToken = await req(base, 'POST', '/api/vendors/sarvam/usage', { body: { kind: 'stt', units: { seconds: 60 } } });
    assert.equal(noToken.status, 401);
    assert.match(noToken.text, /bearer/i); // refused by the route's own check, not the Basic login
    const ok = await req(base, 'POST', '/api/vendors/sarvam/usage', { headers: { Authorization: 'Bearer ingest-token-123456' }, body: { ref: 'h1', kind: 'stt', units: { seconds: 60 } } });
    assert.equal(ok.status, 200);
    // the exemption is only for those two POST routes
    assert.equal((await req(base, 'GET', '/api/vendors/sarvam/usage', { headers: { Authorization: 'Bearer ingest-token-123456' } })).status, 401);
  });
});

test('hosted deployments are read-only by default; local development keeps the buttons', async () => {
  await withApp({ NODE_ENV: 'production', CLOUDPULSE_PASSWORD: 'pw-123456', CLOUDPULSE_ALLOW_ACTIONS: undefined }, async (base) => {
    const auth = { Authorization: basic('admin', 'pw-123456') };
    const stop = await req(base, 'POST', '/api/resources/ec2/i-1/action', { headers: auth, body: { action: 'stop', region: 'ap-south-1' } });
    assert.equal(stop.status, 403);
    assert.match(stop.text, /disabled on this deployment/);
    const tag = await req(base, 'POST', '/api/resources/ec2/i-1/product', { headers: auth, body: { product: 'Voiz', region: 'ap-south-1' } });
    assert.equal(tag.status, 403);
  });
  await withApp({ NODE_ENV: 'production', CLOUDPULSE_PASSWORD: 'pw-123456', CLOUDPULSE_ALLOW_ACTIONS: 'true' }, async (base) => {
    const r = await req(base, 'POST', '/api/resources/ec2/i-missing/action', { headers: { Authorization: basic('admin', 'pw-123456') }, body: { action: 'stop', region: 'ap-south-1' } });
    assert.notEqual(r.status, 403, 'explicitly enabled actions are allowed through');
  });
  await withApp({ NODE_ENV: undefined, RENDER: undefined, CLOUDPULSE_PASSWORD: undefined, CLOUDPULSE_ALLOW_ACTIONS: undefined }, async (base) => {
    const r = await req(base, 'POST', '/api/resources/ec2/i-missing/action', { body: { action: 'stop', region: 'ap-south-1' } });
    assert.notEqual(r.status, 403, 'local development is unchanged');
  });
});

test('a hosted deployment refuses to start without a password', () => {
  assert.throws(() => assertSafeToExpose({ NODE_ENV: 'production' }), /CLOUDPULSE_PASSWORD/);
  assert.throws(() => assertSafeToExpose({ RENDER: 'true', CLOUDPULSE_PASSWORD: '   ' }), /CLOUDPULSE_PASSWORD/);
  assert.doesNotThrow(() => assertSafeToExpose({ NODE_ENV: 'production', CLOUDPULSE_PASSWORD: 'x' }));
  assert.doesNotThrow(() => assertSafeToExpose({}));
});

test('health tells the UI whether this is a hosted server, so AWS problems are explained correctly', async () => {
  await withApp({ NODE_ENV: 'production', CLOUDPULSE_PASSWORD: 'pw-123456' }, async (base) => {
    const r = await req(base, 'GET', '/api/health', { headers: { Authorization: basic('admin', 'pw-123456') } });
    assert.equal(JSON.parse(r.text).hosted, true);
  });
  await withApp({ NODE_ENV: undefined, RENDER: undefined, CLOUDPULSE_PASSWORD: undefined }, async (base) => {
    const r = await req(base, 'GET', '/api/health');
    assert.equal(JSON.parse(r.text).hosted, false);
  });
});

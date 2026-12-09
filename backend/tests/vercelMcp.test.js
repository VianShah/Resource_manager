import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeStoreData } from '../core/vendorStore.js';
import { maskPhones, compact, summariseClients } from '../core/mcp.js';
import { kvConfig } from '../core/kvBackend.js';
import { createApp } from '../server.js';

test('Redis store merge keeps both instances\' day roll-ups and the newest manual entry', () => {
  const remote = { manual: { a: { balanceInr: 1, updatedAt: '2026-12-01' } }, events: [{ vendor: 'x', ref: 'r1', ts: 't1' }], daily: { s: { 'k|2026-12-01': 1 } } };
  const local = { manual: { a: { balanceInr: 2, updatedAt: '2026-12-02' } }, events: [{ vendor: 'x', ref: 'r1', ts: 't1' }, { vendor: 'x', ref: 'r2', ts: 't2' }], daily: { s: { 'k|2026-12-02': 2 } } };
  const m = mergeStoreData(remote, local);
  assert.equal(m.manual.a.balanceInr, 2);
  assert.equal(m.events.length, 2);
  assert.deepEqual(Object.keys(m.daily.s).sort(), ['k|2026-12-01', 'k|2026-12-02']);
});

test('Redis is used only when both URL and token are set', () => {
  assert.equal(kvConfig({}), null);
  assert.equal(kvConfig({ KV_REST_API_URL: 'https://x' }), null);
  assert.deepEqual(kvConfig({ UPSTASH_REDIS_REST_URL: 'https://x/', UPSTASH_REDIS_REST_TOKEN: 't' }), { url: 'https://x', token: 't' });
});

test('MCP replies mask Indian mobile numbers but keep AWS account ids', () => {
  assert.equal(maskPhones('call +919876543210 or 9876501234'), 'call XXXXXX3210 or XXXXXX1234');
  assert.equal(maskPhones('account 123456789012'), 'account 123456789012');
  assert.equal(compact({ a: [1, 2, 3], series: [1] }, { maxArray: 2 }).a.length, 3);
  const s = summariseClients({ buckets: [{ name: 'A', kind: 'client', grossInr: 10.4, services: [], campaigns: [] }] });
  assert.equal(s.clients[0].spendInr, 10);
});

test('MCP endpoint: off without a token, 401 on a bad token, lists tools with the right token', async () => {
  const saved = process.env.CLOUDPULSE_MCP_TOKEN;
  const app = await createApp({ initialDemoMode: true });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  try {
    delete process.env.CLOUDPULSE_MCP_TOKEN;
    assert.equal((await fetch(`${base}/api/mcp`, { method: 'POST', headers, body })).status, 503);
    process.env.CLOUDPULSE_MCP_TOKEN = 'test-token-123';
    assert.equal((await fetch(`${base}/api/mcp/wrong`, { method: 'POST', headers, body })).status, 401);
    const ok = await fetch(`${base}/api/mcp`, { method: 'POST', headers: { ...headers, Authorization: 'Bearer test-token-123' }, body });
    assert.equal(ok.status, 200);
    const names = (await ok.json()).result.tools.map((t) => t.name);
    assert.ok(['client_burn', 'aws_costs', 'spend_by_day', 'client_report', 'compare_periods', 'aws_daily', 'aws_hourly', 'usage_patterns', 'forecast', 'cost_optimizer', 'chart', 'resources'].every((n) => names.includes(n)), names.join(','));
    const viaPath = await fetch(`${base}/api/mcp/test-token-123`, { method: 'POST', headers, body });
    assert.equal(viaPath.status, 200);
  } finally {
    if (saved === undefined) delete process.env.CLOUDPULSE_MCP_TOKEN; else process.env.CLOUDPULSE_MCP_TOKEN = saved;
    server.close();
  }
});

test('cron warm-up refuses calls without the Vercel cron secret', async () => {
  const app = await createApp({ initialDemoMode: true });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/cron/warm`);
    assert.equal(res.status, 401);
  } finally {
    server.close();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { pickRates, priceRow, kollectTenant, inlineParams, kollectQuery } from '../core/kollectCost.js';

const RATES = [
  { provider: 'vobiz', unit: 'per_minute', rate_inr: 0.45, pulse_seconds: 60, effective_from: '2026-01-01', created_at: '2026-10-08' },
  { provider: 'vobiz', unit: 'per_minute', rate_inr: 0.45, pulse_seconds: 30, effective_from: '2026-01-01', created_at: '2026-10-25' },
  { provider: 'sarvam', unit: 'per_minute', rate_inr: 4, pulse_seconds: 60, effective_from: '2026-01-01', created_at: '2026-10-08' },
  { provider: 'interakt', unit: 'per_message', rate_inr: 0.115, pulse_seconds: 60, effective_from: '2026-01-01', created_at: '2026-10-08' },
  { provider: 'sarvam', unit: 'per_minute', rate_inr: 9, pulse_seconds: 60, effective_from: '2027-01-01', created_at: '2026-12-01' },
];

test('pickRates: newest row wins, future-dated rate ignored', () => {
  const r = pickRates(RATES, '2026-12-20');
  assert.equal(r['vobiz:per_minute'].pulseSeconds, 30);
  assert.equal(r['sarvam:per_minute'].inr, 4);
});

test('priceRow: agent minutes, 30s trunk pulses, WhatsApp messages', () => {
  const rates = pickRates(RATES, '2026-12-20');
  const p = priceRow({ agentProvider: 'sarvam', agentMinutes: 10, trunkPulses: 20, waMessages: 100 }, rates);
  assert.equal(p.parts.agent, 40);
  assert.equal(p.parts.telephony, 4.5); // 20 pulses x 30s = 10 min x 0.45
  assert.equal(p.parts.whatsapp, 11.5);
  assert.equal(p.costInr, 56);
  assert.deepEqual(priceRow({ agentProvider: 'elevenlabs', agentMinutes: 1 }, rates).missing, ['no per-minute rate for elevenlabs']);
});

test('kollectTenant: rolls campaigns into channels and total, passes client id and dates', async () => {
  const seen = [];
  const query = async (sql, params) => {
    seen.push(params);
    if (!sql.includes('from cost_rates')) assert.equal(sql.match(/at time zone 'Asia\/Kolkata'/g)?.length, 2); // IST days, not UTC
    if (sql.includes('from cost_rates')) return RATES.slice(0, 4);
    if (sql.includes('from wa_messages')) return [{ id: '1', name: 'Dec reminder', message_type: 'campaign', sent: 200, delivered: 150 }];
    if (sql.includes('from sarvam_campaign_contacts')) return [{ id: '7', name: 'Voice A', provider: 'sarvam', attempts: 50, answered: 20, agent_minutes: 30, pulses: 70 }];
    if (sql.includes('from ivr_contacts')) return [];
    if (sql.includes("channel = 'voice'")) return [{ provider: 'sarvam', attempts: 60, answered: 25, agent_minutes: 40, pulses: 90 }];
    return [{ attempts: 0, answered: 0, pulses: 0 }];
  };
  const r = await kollectTenant({ query, clientId: 'k1', from: '2026-12-01', to: '2026-12-20' });
  assert.ok(seen.every((p) => p[0] === 'k1'));
  assert.equal(r.campaigns.length, 3);
  const rest = r.campaigns.find((c) => c.id === 'unlinked-sarvam');
  assert.equal(rest.sent, 10); // 60 calls in all, 50 tied to a campaign
  assert.equal(rest.costInr, 44.5); // 10 min x 4 + 10 min x .45
  assert.equal(r.campaigns[0].channel, 'ai-voice'); // 30x4 + 35min x .45 = 135.75
  assert.equal(r.campaigns[0].costInr, 135.75);
  assert.equal(r.byChannel.find((c) => c.channel === 'whatsapp').costInr, 23);
  assert.equal(r.totalInr, 203.25);
  assert.ok(r.notes.some((n) => /VERIFY/.test(n)));
});

test('inlineParams: ids and dates inline, anything else refused', () => {
  assert.equal(inlineParams('a = $1 and b >= $2::date', ['k1', '2026-12-01']), "a = 'k1' and b >= '2026-12-01'::date");
  assert.throws(() => inlineParams('a = $1', ["x'; drop table y; --"]));
});

test('kollectQuery: sends key header, calls only kollect_sql, unwraps rows, surfaces refusals', async () => {
  const env = { KOLLECT_MCP_URL: 'https://example.test/mcp', KOLLECT_MCP_KEY: 'kmcp_test' };
  let seen;
  const ok = async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ result: { content: [{ text: JSON.stringify({ ok: true, data: { rows: [{ n: 1 }], truncated: false } }) }] } }) };
  };
  assert.deepEqual(await kollectQuery(env, ok)('select $1', ['k1']), [{ n: 1 }]);
  assert.equal(seen.init.headers['x-kollect-mcp-key'], 'kmcp_test');
  assert.equal(seen.body.params.name, 'kollect_sql');
  assert.equal(seen.body.params.arguments.sql, "select 'k1'");
  const refused = async () => ({ ok: true, json: async () => ({ result: { content: [{ text: JSON.stringify({ ok: false, code: 'too_slow', message: 'slow' }) }] } }) });
  await assert.rejects(kollectQuery(env, refused)('select 1'), /too_slow/);
});

test('kollectQuery: a rejected key says what to do, without showing the key', async () => {
  const env = { KOLLECT_MCP_URL: 'https://example.test/mcp', KOLLECT_MCP_KEY: 'kmcp_test' };
  await assert.rejects(kollectQuery(env, async () => ({ ok: false, status: 401 }))('select 1'), (e) => /HTTP 401/.test(e.message) && /Analyst key/.test(e.message) && !e.message.includes('kmcp_test'));
});

import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { createApp } from '../server.js';
import { VendorRegistry, redactSecrets, maskNumber, normalizeVendorResult } from '../core/vendorRegistry.js';
import { VendorStore } from '../core/vendorStore.js';
import { priceSarvamEvent } from '../vendors/sarvam.js';
import { signLivekitToken } from '../vendors/livekit.js';
import { aggregateAttempts, ratePerMinute, istDay, parseTs } from '../vendors/sarvamvoice.js';

// 2026-11-26 03:00Z = 08:30 IST; 02:00Z = 07:30 IST (outside window); 14:00Z = 19:30 IST (outside window)
const attempt = (iso, extra = {}) => ({ start_datetime: iso, channel_direction: 'outbound', connectivity_status: 'connected', duration_in_seconds: 61, ...extra });

test('Sarvam voice: IST hours, 60s rounding up, free unanswered calls, out-of-window outbound', () => {
  const rows = [
    attempt('2026-11-26T03:00:00Z', { duration_in_seconds: 61, goal_overall_status: 'success' }), // 08:30 IST, 2 units
    attempt('2026-11-26T03:10:00Z', { duration_in_seconds: 60 }),                                   // 1 unit
    attempt('2026-11-26T03:20:00Z', { connectivity_status: 'no_answer', duration_in_seconds: 0 }),  // free
    attempt('2026-11-26T02:00:00Z'),                                                                // 07:30 IST outside window
    attempt('2026-11-26T14:00:00Z', { channel_direction: 'inbound' }),                              // inbound: not flagged
  ];
  const a = aggregateAttempts(rows, 3.5);
  assert.equal(a.attempts, 5);
  assert.equal(a.connected, 4);
  assert.equal(a.billableMin, 2 + 1 + 2 + 2);
  assert.equal(a.costInr, 7 * 3.5);
  assert.equal(a.hourly[8].attempts, 3);
  assert.equal(a.hourly[7].attempts, 1);
  assert.equal(a.outboundOutsideWindow, 1);
  assert.equal(a.status.success, 1);
  assert.equal(a.status.no_answer, 1);
});

test('Sarvam voice: timestamps without a zone marker are UTC (real API shape), not local time', () => {
  // 02:30 UTC = 08:00 IST: inside the window. Read as local time this used to land at hour 2 and raise a false warning.
  const rows = [
    attempt('2026-11-26T02:30:00', { duration_in_seconds: 30 }),
    attempt('2026-11-26T12:30:00.123456', { duration_in_seconds: 30 }), // 18:00 IST, still inside
    attempt('2026-11-26T13:30:00', { duration_in_seconds: 30 }),        // 19:00 IST: outside
  ];
  const a = aggregateAttempts(rows, 4);
  assert.equal(a.hourly[8].attempts, 1);
  assert.equal(a.hourly[18].attempts, 1);
  assert.equal(a.hourly[19].attempts, 1);
  assert.equal(a.outboundOutsideWindow, 1);
  assert.equal(parseTs('2026-11-26T02:30:00+05:30'), Date.UTC(2026, 10, 25, 21, 0, 0)); // explicit offsets still honoured
});

test('Sarvam voice: billed-average rate card reproduces the billing screen, and runway uses typed-in credits', async () => {
  // Billing screen: INR 176,917.75 over 53.8K units of 60s => about 3.29 per unit
  assert.equal(ratePerMinute({ SARVAM_VOICE_PLAN: 'billed_average' }).inr, 3.29);
  assert.ok(Math.abs(176917.75 / 53800 - 3.29) < 0.01);
  assert.ok(Math.abs(53800 * 3.29 - 176917.75) < 100); // within 0.06% of the billed figure

  const store = tmpStore();
  await store.setManual('sarvam-voice', { balanceInr: 100, note: 'credits' }, NOW);
  const env = { SARVAM_APPS_API_KEY: 'key_abcdef123456', SARVAM_ORG_ID: 'o', SARVAM_WORKSPACE_ID: 'w', SARVAM_APP_IDS: 'app_zzzz9999', SARVAM_VOICE_PLAN: 'billed_average' };
  // every day returns the same 100 connected calls of 60s => 100 units x 3.29 = 329 a day
  const fetchImpl = async () => json({ attempts: Array.from({ length: 100 }, () => attempt('2026-11-20T05:00:00Z', { duration_in_seconds: 60 })) });
  const reg = new VendorRegistry({ env, fetchImpl, store, now: () => NOW });
  await reg.loadVendors();
  for (let i = 0; i < 4; i += 1) { reg.invalidate(); await reg.collectOne(reg.get('sarvam-voice')); } // backfill 3 days per refresh
  const v = await reg.collectOne(reg.get('sarvam-voice'));
  assert.equal(v.balance.amountInr, 100);
  const runway = v.usage.find((u) => u.label === 'Credits runway at recent pace');
  assert.ok(runway && runway.value < 1, '₹100 of credits against about ₹329 a day is under a day');
  assert.match(v.warnings.join(' '), /cover about .* days/);
});

test('Sarvam voice: plan rate, override and unknown plan', () => {
  assert.deepEqual(ratePerMinute({}), { inr: 3.5, basis: 'payg plan list price' });
  assert.equal(ratePerMinute({ SARVAM_VOICE_PLAN: 'growth' }).inr, 3.15);
  assert.equal(ratePerMinute({ SARVAM_VOICE_RATE_INR_PER_MIN: '4.5' }).inr, 4.5);
  assert.throws(() => ratePerMinute({ SARVAM_VOICE_PLAN: 'gold' }), /Unknown SARVAM_VOICE_PLAN/);
  assert.equal(istDay(new Date('2026-11-26T19:00:00Z')), '2026-11-27'); // 00:30 IST next day
});

test('Sarvam voice adapter: X-API-Key header, paging, no phone numbers kept, warning raised', async () => {
  const calls = [];
  const env = { SARVAM_APPS_API_KEY: 'key_abcdef123456', SARVAM_ORG_ID: 'org1', SARVAM_WORKSPACE_ID: 'ws1', SARVAM_APP_IDS: 'app_aaaa1111', SARVAM_VOICE_RATE_INR_PER_MIN: '4.5' };
  const fetchImpl = async (url, opts) => {
    calls.push({ url: String(url), headers: opts.headers });
    const offset = Number(new URL(url).searchParams.get('offset'));
    if (offset === 0) {
      // full first page (1000 rows) forces a second request
      return json({ attempts: Array.from({ length: 1000 }, (_, i) => attempt('2026-11-26T04:00:00Z', { user_contact_masked: '******1234', duration_in_seconds: i === 0 ? 100 : 0, connectivity_status: i === 0 ? 'connected' : 'no_answer' })) });
    }
    return json({ attempts: [attempt('2026-11-26T01:00:00Z', { duration_in_seconds: 30 })] }); // 06:30 IST outside window
  };
  const store = tmpStore();
  const reg = new VendorRegistry({ env, fetchImpl, store, now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam-voice'));
  assert.equal(v.status, 'ok');
  assert.ok(calls.every((c) => c.headers['X-API-Key'] === 'key_abcdef123456'));
  assert.ok(calls.some((c) => c.url.includes('offset=1000')));
  assert.ok(calls.every((c) => c.url.includes('%2B05%3A30'))); // IST offset is URL-encoded
  assert.equal(v.spendBasis, 'estimated');
  // today: 1 connected 100s (2 units) + 1 connected 30s (1 unit) = 3 units x 4.5
  assert.equal(v.usage.find((u) => u.label === 'Est. spend today').value, 13.5);
  assert.equal(v.hourly.length, 24);
  assert.match(v.warnings[0], /outside 8am to 7pm IST/);
  assert.ok(!JSON.stringify(v).includes('1234'));
  assert.match(v.unverified.join(' '), /ESTIMATE/);
  // a second refresh inside 5 minutes does not hit the API for today again
  const before = calls.length;
  reg.invalidate();
  await reg.collectOne(reg.get('sarvam-voice'));
  const second = calls.slice(before);
  assert.ok(!second.some((c) => decodeURIComponent(c.url).includes('start_datetime=2026-11-26T')), 'today must not be re-fetched within 5 minutes');
  assert.ok(second.every((c) => !decodeURIComponent(c.url).includes('start_datetime=2026-11-27')));
});

test('Sarvam voice adapter reports rejected credentials without leaking the key', async () => {
  const env = { SARVAM_APPS_API_KEY: 'key_abcdef123456', SARVAM_ORG_ID: 'o', SARVAM_WORKSPACE_ID: 'w', SARVAM_APP_IDS: 'a' };
  const reg = new VendorRegistry({ env, fetchImpl: async () => json({}, 403), store: tmpStore(), now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam-voice'));
  assert.equal(v.status, 'error');
  assert.match(v.error, /credentials rejected/);
  assert.ok(!v.error.includes('key_abcdef123456'));
});

const NOW = new Date('2026-11-26T10:00:00Z');
const tmpStore = () => new VendorStore({ file: path.join(os.tmpdir(), `vendor-store-${Date.now()}-${Math.random().toString(36).slice(2)}.json`) });
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

function registry(env, fetchImpl, store = tmpStore()) {
  return new VendorRegistry({ env, fetchImpl, store, now: () => NOW });
}

test('registry loads all six vendors and unconfigured ones report setup, not errors', async () => {
  const reg = registry({}, async () => { throw new Error('should not be called'); });
  await reg.loadVendors();
  assert.deepEqual(reg.list().map((v) => v.id).sort(), ['airtel', 'elevenlabs', 'livekit', 'sarvam', 'sarvam-voice', 'supabase', 'vobiz']);
  const all = await reg.collectAll({ forceRefresh: true });
  const byId = Object.fromEntries(all.vendors.map((v) => [v.id, v]));
  for (const id of ['elevenlabs', 'livekit', 'sarvam-voice', 'supabase', 'vobiz']) {
    assert.equal(byId[id].status, 'not_configured', id);
    assert.match(byId[id].setup, /\.env|set /i);
  }
  assert.equal(byId.sarvam.status, 'ok'); // ingest vendor: shows "no usage yet", not a failure
  assert.equal(all.totals.spendInr, 0);
});

test('one vendor failing does not break the others, and its error never leaks the secret', async () => {
  const secret = 'sk_live_SUPERSECRET123';
  const env = { ELEVENLABS_API_KEY: secret, VOBIZ_AUTH_ID: 'MA_TEST', VOBIZ_AUTH_TOKEN: 'tok_abcdef123456' };
  const fetchImpl = async (url) => {
    if (String(url).includes('elevenlabs')) throw new Error(`boom with ${secret}`);
    if (String(url).includes('/balance/')) return json({ available_balance: -46277.6, credit_limit: 500000, is_postpaid: true, credit_limit_type: 'soft' });
    if (String(url).includes('/concurrency')) return json({ concurrent_calls: 1, max_concurrent: 100, utilization_pct: 1 });
    return json({ summary: { totalCalls: 100, answeredCalls: 20, answerRate: 20, total_billable_seconds: 1200, total_cost: 150.5 } });
  };
  const reg = registry(env, fetchImpl);
  await reg.loadVendors();
  const all = await reg.collectAll({ forceRefresh: true });
  const byId = Object.fromEntries(all.vendors.map((v) => [v.id, v]));
  assert.equal(byId.elevenlabs.status, 'error');
  assert.ok(!byId.elevenlabs.error.includes(secret));
  assert.equal(byId.vobiz.status, 'ok');
  assert.equal(byId.vobiz.spendInr, 150.5);
  assert.equal(byId.vobiz.spendBasis, 'billed');
  assert.match(byId.vobiz.balance.label, /Postpaid.*46,277.*of ₹5,00,000/);
  assert.equal(all.totals.spendInr, 150.5);
});

test('Vobiz sends auth headers and never asks for phone numbers', async () => {
  const seen = [];
  const reg = registry({ VOBIZ_AUTH_ID: 'MA_TEST', VOBIZ_AUTH_TOKEN: 'tok_abcdef123456' }, async (url, opts) => {
    seen.push({ url: String(url), headers: opts?.headers });
    return json({ summary: { total_cost: 1 }, available_balance: 10, is_postpaid: false });
  });
  await reg.loadVendors();
  await reg.collectOne(reg.get('vobiz'));
  assert.ok(seen.length >= 3);
  for (const s of seen) {
    assert.equal(s.headers['X-Auth-ID'], 'MA_TEST');
    assert.equal(s.headers['X-Auth-Token'], 'tok_abcdef123456');
    assert.ok(!/from_number|to_number/.test(s.url));
  }
  assert.ok(seen.some((s) => s.url.includes('per_page=1')));
  // CDR end_date is exclusive: both ranges must run up to TOMORROW (2026-11-27) or today's calls are lost
  const cdrUrls = seen.map((s) => s.url).filter((u) => u.includes('/cdr?'));
  assert.equal(cdrUrls.length, 2);
  assert.ok(cdrUrls.every((u) => u.includes('end_date=2026-11-27')), cdrUrls.join(' | '));
  assert.ok(cdrUrls.some((u) => u.includes('start_date=2026-11-26') && u.includes('end_date=2026-11-27')));
});

test('Vobiz 401 is reported as rejected credentials', async () => {
  const reg = registry({ VOBIZ_AUTH_ID: 'MA_TEST', VOBIZ_AUTH_TOKEN: 'tok_abcdef123456' }, async () => json({}, 401));
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('vobiz'));
  assert.equal(v.status, 'error');
  assert.match(v.error, /credentials rejected/);
});

test('Sarvam pricing from the rate table (ex-GST), including cached tokens', () => {
  assert.equal(priceSarvamEvent({ kind: 'stt', units: { seconds: 120 } }), 0.98);
  assert.equal(priceSarvamEvent({ kind: 'tts_bulbul_v4_flash', units: { chars: 500 } }), 1);
  assert.equal(priceSarvamEvent({ kind: 'translate', units: { chars: 1000 } }), 2);
  // 1M input (200k cached) + 100k output = 800k*10/1M + 200k*0.25/1M + 100k*25/1M = 8 + 0.05 + 2.5
  assert.equal(priceSarvamEvent({ kind: 'llm_sarvam_105b', units: { input_tokens: 1_000_000, cached_tokens: 200_000, output_tokens: 100_000 } }), 10.55);
  assert.throws(() => priceSarvamEvent({ kind: 'nonsense', units: {} }), /Unknown Sarvam kind/);
});

test('store is idempotent on ref, validates input, and rolls up in the Sarvam adapter', async () => {
  const store = tmpStore();
  assert.deepEqual(await store.addEvent('sarvam', { ref: 'a1', costInr: 2, product: 'kollect', kind: 'stt' }, NOW), { stored: true, duplicate: false });
  assert.deepEqual(await store.addEvent('sarvam', { ref: 'a1', costInr: 2 }, NOW), { stored: false, duplicate: true });
  await assert.rejects(store.addEvent('sarvam', { costInr: -1 }, NOW), /costInr/);
  await assert.rejects(store.setManual('sarvam', { balanceInr: 'abc' }), /number/);
  await assert.rejects(store.setManual('sarvam', {}), /at least one/);
  const reg = registry({}, async () => json({}), store);
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam'));
  assert.equal(v.spendInr, 2);
  assert.equal(v.spendBasis, 'estimated');
  assert.equal(v.byProduct.KOLLECT, 2);
});

test('manual balance shows on the card and is stamped', async () => {
  const store = tmpStore();
  await store.setManual('sarvam', { balanceInr: 12000, note: 'from dashboard' }, NOW);
  const reg = registry({}, async () => json({}), store);
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam'));
  assert.equal(v.balance.amountInr, 12000);
  assert.equal(v.manualUpdatedAt, NOW.toISOString());
});

test('ElevenLabs reads subscription and converts USD cost, never guesses other currencies', async () => {
  const mk = (currency) => registry({ ELEVENLABS_API_KEY: 'xi_key_123456', USD_INR: '90' }, async (url, opts) => {
    assert.equal(opts.headers['xi-api-key'], 'xi_key_123456');
    if (String(url).endsWith('/v1/user/subscription')) return json({ tier: 'creator', character_count: 250, character_limit: 1000, currency });
    return json({ total_cost: 10 });
  });
  const usd = mk('usd'); await usd.loadVendors();
  const a = await usd.collectOne(usd.get('elevenlabs'));
  assert.equal(a.spendInr, 900);
  assert.equal(a.usage.find((u) => u.label === 'Quota used').value, 25);
  const eur = mk('eur'); await eur.loadVendors();
  const b = await eur.collectOne(eur.get('elevenlabs'));
  assert.equal(b.spendInr, null);
});

test('Supabase sums request counts and says plainly it has no spend API', async () => {
  const reg = registry({ SUPABASE_ACCESS_TOKEN: 'sbp_token_123456', SUPABASE_PROJECT_REFS: 'abcdefghij' }, async (url, opts) => {
    assert.equal(opts.headers.Authorization, 'Bearer sbp_token_123456');
    return json({ result: [{ total_rest_requests: 5, total_auth_requests: 2, total_realtime_requests: 1, total_storage_requests: 0 }, { total_rest_requests: 3 }] });
  });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('supabase'));
  assert.equal(v.usage.find((u) => u.label === 'REST requests').value, 8);
  assert.equal(v.spendInr, null);
  assert.match(v.notes.join(' '), /no public spend/i);
  assert.ok(!JSON.stringify(v).includes('abcdefghij')); // project ref is shortened
});

test('LiveKit token is a valid HS256 JWT with the roomList grant', () => {
  const t = signLivekitToken({ apiKey: 'APIkey', apiSecret: 'secret', now: 1_700_000_000_000 });
  const [h, p, s] = t.split('.');
  assert.equal(JSON.parse(Buffer.from(h, 'base64url')).alg, 'HS256');
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(claims.iss, 'APIkey');
  assert.equal(claims.video.roomList, true);
  assert.ok(s.length > 20);
});

test('helpers: redaction, masking and normalisation', () => {
  assert.equal(redactSecrets('key=abcdef123 here', ['abcdef123']), 'key=*** here');
  assert.equal(maskNumber('9876543210'), '******3210');
  const n = normalizeVendorResult({ spendInr: '12.5', usage: [{ label: 'x', value: 1 }] });
  assert.equal(n.spendInr, 12.5);
  assert.equal(n.balance, null);
});

function request(baseUrl, method, pathname, { body, token } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(baseUrl + pathname);
    const req = http.request(url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : {} }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test('API: write routes need VENDOR_INGEST_TOKEN and fail closed when it is unset', async () => {
  const store = tmpStore();
  const reg = registry({}, async () => json({}), store);
  const app = await createApp({ initialDemoMode: false, vendorRegistry: reg, vendorStore: store });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const prev = process.env.VENDOR_INGEST_TOKEN;
  try {
    delete process.env.VENDOR_INGEST_TOKEN;
    assert.equal((await request(base, 'POST', '/api/vendors/sarvam/usage', { body: { kind: 'stt', units: { seconds: 60 } }, token: 'anything' })).status, 401);
    process.env.VENDOR_INGEST_TOKEN = 'good-token-123456';
    assert.equal((await request(base, 'POST', '/api/vendors/sarvam/usage', { body: { kind: 'stt', units: { seconds: 60 } }, token: 'wrong' })).status, 401);
    const ok = await request(base, 'POST', '/api/vendors/sarvam/usage', { body: { ref: 'r1', kind: 'stt', product: 'kollect', units: { seconds: 60 } }, token: 'good-token-123456' });
    assert.equal(ok.status, 200);
    assert.equal((await request(base, 'POST', '/api/vendors/nope/usage', { body: {}, token: 'good-token-123456' })).status, 404);
    assert.equal((await request(base, 'POST', '/api/vendors/sarvam/usage', { body: { kind: 'bogus', units: {} }, token: 'good-token-123456' })).status, 422);
    const list = await request(base, 'GET', '/api/vendors?forceRefresh=true');
    assert.equal(list.status, 200);
    assert.equal(list.body.vendors.find((v) => v.id === 'sarvam').spendInr, 0.49);
  } finally {
    if (prev === undefined) delete process.env.VENDOR_INGEST_TOKEN; else process.env.VENDOR_INGEST_TOKEN = prev;
    await new Promise((r) => server.close(r));
  }
});

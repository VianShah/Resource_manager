import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

import { awsPeriods, periodTotals, hasAnyPeriod } from '../../frontend/src/utils/periods.js';
import { VendorRegistry } from '../core/vendorRegistry.js';
import { VendorStore } from '../core/vendorStore.js';
import { resetSarvamPause, parseAgentLabels, agentLabel } from '../vendors/sarvamvoice.js';

const series = (...totals) => totals.map((t, i) => ({ date: `2026-11-${String(28 - (totals.length - 1 - i)).padStart(2, '0')}`, total: t }));

test('AWS periods: today blank until posted, last 7 = the 7 complete days, month = month to date', () => {
  const costs = { mtdTotal: 673.31, dailySpend: series(20, 21, 22, 23, 24, 25, 26, 23.58, 0) };
  const p = awsPeriods(costs, 88);
  assert.equal(p.todayInr, null);
  assert.match(p.reasons.today, /not posted/);
  assert.equal(p.last7Inr, Math.round((21 + 22 + 23 + 24 + 25 + 26 + 23.58) * 88));
  assert.equal(p.monthInr, Math.round(673.31 * 88));
  const posted = awsPeriods({ mtdTotal: 10, dailySpend: series(1, 2, 3, 4, 5, 6, 7, 8, 4) }, 100);
  assert.equal(posted.todayInr, 400);
  const early = awsPeriods({ mtdTotal: 5, dailySpend: series(2, 3, 0) }, 88);
  assert.equal(early.last7Inr, null);
  assert.equal(awsPeriods(null, 88), null);
});

test('period totals add what is known and name what is missing (never count missing as zero)', () => {
  const t = periodTotals([
    { name: 'Sarvam Voice Agents', periods: { todayInr: 3530, last7Inr: 15000, monthInr: 58516 } },
    { name: 'Vobiz', periods: { todayInr: 112, last7Inr: 5414, monthInr: 34331.84 } },
    { name: 'AWS', periods: { todayInr: null, last7Inr: 14535, monthInr: 59251 } },
  ]);
  assert.equal(t.todayInr, 3642);
  assert.deepEqual(t.missing.today, ['AWS']);
  assert.equal(t.last7Inr, 34949);
  assert.equal(t.monthInr, 152098.84);
  assert.deepEqual(t.missing.month, []);
  assert.equal(hasAnyPeriod({ periods: { todayInr: null, last7Inr: null, monthInr: null } }), false);
  assert.equal(hasAnyPeriod({ periods: { monthInr: 0 } }), true);
  assert.equal(periodTotals([]).monthInr, null);
});

test('agent labels match on the end of the agent id; unknown agents get a short anonymous label', () => {
  const labels = parseAgentLabels('71416bad-0055=Dev (Main book); 942dce58-6fdd = Main agent ;bad;=x');
  assert.equal(agentLabel('Client-Co-71416bad-0055', labels), 'Dev (Main book)');
  assert.equal(agentLabel('Client-Co-942dce58-6fdd', labels), 'Main agent');
  assert.equal(agentLabel('Other-Co-12345678-abcd', labels), 'Agent …abcd');
});

// ---- the adapters fill the periods
const NOW = new Date('2026-11-28T10:00:00Z'); // 15:30 IST, 28 Nov
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
const tmpStore = () => new VendorStore({ file: path.join(os.tmpdir(), `per-${Date.now()}-${Math.random().toString(36).slice(2)}.json`) });

test('Vobiz periods come from the ledger: today, the 7 complete days before today, and the month', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    seen.push(decodeURIComponent(u.search));
    if (u.pathname.endsWith('/transactions')) {
      const from = u.searchParams.get('from_date').slice(0, 10);
      const to = u.searchParams.get('to_date').slice(0, 10);
      const total = from === '2026-11-01' ? 34331.84 : from === '2026-11-28' && to === '2026-11-29' ? 112.4 : from === '2026-11-21' && to === '2026-11-28' ? 5414 : -1;
      return json({ summary: { total_debit: total, by_reference_type: [{ reference_type: 'cdr', total_debit: total }] } });
    }
    if (u.pathname.endsWith('/balance/INR')) return json({ available_balance: 10, is_postpaid: false });
    return json({ summary: { totalCalls: 10, answeredCalls: 2, total_cost: 70 } });
  };
  const reg = new VendorRegistry({ env: { VOBIZ_AUTH_ID: 'MA_T', VOBIZ_AUTH_TOKEN: 'tok_abcdef123456' }, fetchImpl, store: tmpStore(), now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('vobiz'));
  assert.deepEqual(v.periods, { todayInr: 112.4, last7Inr: 5414, monthInr: 34331.84 });
  assert.ok(seen.some((s) => s.includes('from_date=2026-11-21T00:00:00+05:30') && s.includes('to_date=2026-11-28T00:00:00+05:30')), 'last 7 complete days window');
});

test('Sarvam: talk time, today, per-agent table and periods (last 7 left blank until all 7 days are loaded)', async () => {
  resetSarvamPause();
  const store = tmpStore();
  const blankHours = Array.from({ length: 24 }, (_, h) => ({ hour: h, attempts: 0, connected: 0 }));
  const dayAgg = (attempts, answered, seconds, billableMin, fetchedAt) => ({ v: 4, rate: 3.29, attempts, connected: answered, answered, seconds, billableMin, costInr: 0, outboundOutsideWindow: 0, status: {}, hourly: blankHours, fetchedAt });
  // Agent A has every day from 21 to 27 Nov (final) plus today; agent B only today.
  for (let d = 21; d <= 27; d += 1) await store.setDaily('sarvam-voice', 'App-71416bad-0055', `2026-11-${d}`, dayAgg(100, 10, 600, 12, `2026-11-${d + 1}T05:00:00.000Z`));
  await store.setDaily('sarvam-voice', 'App-71416bad-0055', '2026-11-28', dayAgg(50, 5, 300, 6, NOW.toISOString()));
  await store.setDaily('sarvam-voice', 'App-942dce58-6fdd', '2026-11-28', dayAgg(20, 2, 120, 3, NOW.toISOString()));
  const env = { SARVAM_APPS_API_KEY: 'key_abcdef123456', SARVAM_ORG_ID: 'o', SARVAM_WORKSPACE_ID: 'w', SARVAM_APP_IDS: 'App-71416bad-0055,App-942dce58-6fdd', SARVAM_VOICE_PLAN: 'billed_average', SARVAM_AGENT_LABELS: '71416bad-0055=Dev (Main book);942dce58-6fdd=Main agent' };
  const reg = new VendorRegistry({ env, fetchImpl: async () => json({}, 429), store, now: () => NOW }); // 429: use only what is stored
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam-voice'));
  const u = Object.fromEntries(v.usage.map((r) => [r.label, r.value]));
  assert.equal(u['Calls dialled today'], 70);
  assert.equal(u['Answered today'], 7);
  assert.equal(u['Minutes spoken today'], 7); // (300 + 120) s = 7 min
  assert.equal(u['Talk time this month'], Math.round((7 * 600 + 420) / 60));
  assert.equal(u['Billed minutes (calls with talk time, rounded up)'], 7 * 12 + 9);
  assert.equal(v.periods.todayInr, Math.round(9 * 3.29 * 100) / 100);
  assert.equal(v.periods.last7Inr, null, 'agent B has no 21-27 Nov days loaded yet, so the week is not complete');
  assert.match(v.notes.join(' '), /Last 7 days is still loading/);
  const table = v.tables.find((t) => t.title === 'Talk time by agent');
  assert.deepEqual(table.columns, ['Agent', 'Today (min)', 'This month (min)', 'Calls this month', 'Answered', 'Est. ₹ this month']);
  assert.deepEqual(table.rows[0].slice(0, 5), ['Dev (Main book)', 5, Math.round((7 * 600 + 300) / 60), 750, 75]);
  assert.deepEqual(table.rows[1].slice(0, 5), ['Main agent', 2, 2, 20, 2]);
  resetSarvamPause();
});

test('Sarvam is costed on talk time only; zero-second connects are free, also in days already stored', async () => {
  const { aggregateAttempts, billedUnits } = await import('../vendors/sarvamvoice.js');
  const rows = [
    { connectivity_status: 'connected', duration_in_seconds: 0, start_datetime: '2026-11-27T05:00:00' }, // free: nobody talked
    { connectivity_status: 'connected', duration_in_seconds: 29, start_datetime: '2026-11-27T05:00:00' }, // 1 unit
    { connectivity_status: 'connected', duration_in_seconds: 61, start_datetime: '2026-11-27T05:00:00' }, // 2 units
    { connectivity_status: 'not_connected', duration_in_seconds: 0, start_datetime: '2026-11-27T05:00:00' }, // free
  ];
  const agg = aggregateAttempts(rows, 3.15);
  assert.equal(billedUnits(agg), 3);
  assert.equal(agg.costInr, 9.45);
  assert.equal(billedUnits(agg.campaigns.none), 3, 'campaign split follows the same rule');
  assert.equal(agg.hourly.reduce((t, h) => t + billedUnits(h), 0), 3, 'and so do the hours');
  const { billedUnits: _drop, ...oldShape } = agg; // a day cached before billedUnits existed
  assert.equal(billedUnits(oldShape), 3);
});

test('Sarvam timeline covers the last 30 days; a day missing for any agent is null, not zero', async () => {
  resetSarvamPause();
  const store = tmpStore();
  const blankHours = Array.from({ length: 24 }, (_, h) => ({ hour: h, attempts: 0, connected: 0 }));
  const agg = (units, fetchedAt) => ({ v: 4, rate: 3.15, attempts: 10, connected: units, answered: units, seconds: units * 30, billableMin: units, billedUnits: units, costInr: 0, outboundOutsideWindow: 0, status: {}, hourly: blankHours, fetchedAt });
  await store.setDaily('sarvam-voice', 'App-a', '2026-10-30', agg(10, '2026-10-31T05:00:00.000Z'));
  await store.setDaily('sarvam-voice', 'App-a', '2026-11-28', agg(4, NOW.toISOString()));
  const env = { SARVAM_APPS_API_KEY: 'key_abcdef123456', SARVAM_ORG_ID: 'o', SARVAM_WORKSPACE_ID: 'w', SARVAM_APP_IDS: 'App-a', SARVAM_VOICE_RATE_INR_PER_MIN: '3.15' };
  const reg = new VendorRegistry({ env, fetchImpl: async () => json({}, 429), store, now: () => NOW });
  await reg.loadVendors();
  const v = await reg.collectOne(reg.get('sarvam-voice'));
  assert.equal(v.timeline.length, 30);
  assert.deepEqual(v.timeline[0], { day: '2026-10-30', inr: 31.5 });
  assert.equal(v.timeline[1].inr, null);
  assert.deepEqual(v.timeline[29], { day: '2026-11-28', inr: 12.6 });
  resetSarvamPause();
});

test('Vobiz timeline: 30 IST days from the ledger, finished days cached, failed days null', async () => {
  const { vobizTimeline } = await import('../vendors/vobiz.js');
  const store = tmpStore();
  let calls = 0;
  const ledgerRange = async (from) => { calls += 1; return from === '2026-11-20' ? null : { summary: { total_debit: 100 } }; };
  const first = await vobizTimeline({ store, today: '2026-11-28', todayInr: 50, ledgerRange, now: NOW });
  assert.equal(first.timeline.length, 30);
  assert.equal(first.timeline[0].day, '2026-10-30');
  assert.deepEqual(first.timeline[29], { day: '2026-11-28', inr: 50 });
  assert.equal(calls, 10, 'at most 10 past days per refresh');
  assert.equal(first.timeline.find((t) => t.day === '2026-11-20').inr, null);
  assert.equal(first.timeline.find((t) => t.day === '2026-11-27').inr, 100);
  calls = 0;
  const second = await vobizTimeline({ store, today: '2026-11-28', todayInr: 60, ledgerRange, now: NOW });
  assert.equal(calls, 10, 'cached days are not fetched again; the next 10 missing ones are');
  assert.equal(second.missing, 30 - 1 - 18, '20 Nov keeps failing, so 9 new days load on each run');
});

test('timeline view: daily, Monday weeks and months; unloaded days excluded and counted', async () => {
  const { timelineView } = await import('../../frontend/src/utils/periods.js');
  const tl = [];
  for (let i = 0; i < 30; i += 1) {
    const day = new Date(Date.UTC(2026, 9, 30) + i * 86_400_000).toISOString().slice(0, 10); // 30 Oct .. 28 Nov
    tl.push({ day, inr: day === '2026-11-05' ? null : 100 });
  }
  const d = timelineView(tl, 'daily');
  assert.equal(d.bars.length, 30);
  assert.equal(d.bars[0].label, '30 Oct');
  assert.equal(d.summary.totalInr, 2900);
  assert.equal(d.summary.loadedDays, 29);
  assert.equal(d.summary.avgDayInr, 100);
  assert.equal(d.summary.projectedMonthInr, null, 'a missing November day means no projection');
  const w = timelineView(tl, 'weekly');
  assert.equal(w.bars[0].label, '26 Oct'); assert.equal(w.bars[0].range, '30 Oct to 1 Nov'); // 30 Oct 2026 is a Friday
  assert.equal(w.bars[0].inr, 300);
  assert.ok(w.bars[w.bars.length - 1].inProgress);
  const m = timelineView(tl, 'monthly');
  assert.deepEqual(m.bars.map((b) => [b.label, b.inr, b.missingDays]), [['Oct 2026', 200, 0], ['Nov 2026', 2700, 1]]);
  const full = timelineView(tl.map((t) => ({ ...t, inr: 100 })), 'daily');
  assert.equal(full.summary.projectedMonthInr, 3000, '27 complete days + 3 days left (28-30 Nov) at 100');
});

test('product periods: latest posted day, 7 complete days, month to date', async () => {
  const { productPeriods } = await import('../../frontend/src/utils/periods.js');
  const daily = Array.from({ length: 9 }, (_, i) => ({ date: `2026-11-${20 + i}`, total: i === 8 ? 0 : 10, Voiz: i === 8 ? 0 : 4 }));
  const p = productPeriods(daily, 'Voiz', 450);
  assert.deepEqual(p, { monthEndUsd: 8 * 4 + 4 * 3, latestDate: '2026-11-27', latestUsd: 4, latestIsToday: false, last7Usd: 28, monthUsd: 450 }); // 20-27 Nov complete + 4/day for 28-30 Nov
  daily[8] = { date: '2026-11-28', total: 2, Voiz: 0.5 };
  assert.equal(productPeriods(daily, 'Voiz', 450).latestIsToday, true);
});

test('spend for any day or range: sums the days that have data and counts the rest as missing, never as zero', async () => {
  const { rangeSpend, daysBetween } = await import('../../frontend/src/utils/periods.js');
  assert.deepEqual(daysBetween('2026-11-29', '2026-12-01'), ['2026-11-29', '2026-11-30', '2026-12-01']);
  assert.deepEqual(daysBetween('2026-12-02', '2026-12-01'), []);
  const series = [{ day: '2026-11-29', inr: 100 }, { day: '2026-11-30', inr: null }, { day: '2026-12-01', inr: 50.255 }];
  assert.deepEqual(rangeSpend(series, '2026-11-29', '2026-12-02'), { inr: 150.26, days: 4, haveDays: 2, missingDays: 2 });
  assert.deepEqual(rangeSpend(series, '2026-11-30', '2026-11-30'), { inr: null, days: 1, haveDays: 0, missingDays: 1 });
});

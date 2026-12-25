import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { describeSeries, unusualDays, forecastSeries, compareMaps, hourOfDay, optimizerFindings, chartSpec } from '../core/insights.js';
import { aggregateCallRows, peakConcurrency } from '../vendors/vobiz.js';
import { formatReply } from '../core/mcpTools.js';

const days = (n, f, start = '2026-11-01') => Array.from({ length: n }, (_, i) => {
  const date = new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
  return { date, value: f(i, date) };
});

test('describeSeries: totals, best/worst days, weekday pattern, rising trend', () => {
  const s = days(28, (i) => 100 + i * 5);
  assert.match(describeSeries(days(7, (i) => i)).trend.direction, /not enough/);
  const d = describeSeries(s);
  assert.equal(d.days, 28);
  assert.equal(d.highest[0].date, '2026-11-28');
  assert.equal(d.lowest[0].date, '2026-11-01');
  assert.equal(d.trend.direction, 'rising');
  assert.equal(d.weekdayAvg.length, 7);
});

test('unusualDays flags a spike, not normal days', () => {
  const s = days(20, (i) => (i === 10 ? 1000 : 100 + (i % 3)));
  const odd = unusualDays(s);
  assert.equal(odd.length, 1);
  assert.equal(odd[0].date, '2026-11-11');
});

test('forecast: weekday-aware, band contains likely, month end adds actuals', () => {
  // weekends half of weekdays
  const s = days(28, (i, date) => ([0, 6].includes(new Date(date).getUTCDay()) ? 50 : 100));
  const f = forecastSeries(s, { horizon: 7, monthEnd: { month: '2026-11', actualToDate: 2000 } });
  assert.match(f.method, /weekday/);
  const sat = f.days.find((d) => d.weekday === 'Sat');
  const mon = f.days.find((d) => d.weekday === 'Mon');
  assert.ok(sat.likely < mon.likely, 'weekend lower');
  for (const d of f.days) assert.ok(d.low <= d.likely && d.likely <= d.high);
  assert.equal(f.monthEnd.actualToDate, 2000);
  const short = forecastSeries(days(3, () => 10), { horizon: 2 });
  assert.match(short.method, /flat run-rate/);
});

test('compareMaps ranks by size of change', () => {
  const c = compareMaps({ a: 100, b: 50 }, { a: 90, b: 150, c: 5 }, { labelA: 'p', labelB: 'q' });
  assert.equal(c.rows[0].key, 'b');
  assert.equal(c.total.change, 95);
});

test('hourOfDay sums across days and finds busiest hours', () => {
  const h = hourOfDay([[{ hour: 10, n: 5 }, { hour: 11, n: 9 }], [{ hour: 11, n: 1 }, { hour: 15, n: 2 }]], 'n');
  assert.equal(h.busiest[0], '11:00');
  assert.equal(h.byHour[11].value, 10);
});

test('Vobiz call roll-up: IST hours, last 4 digits only, peak simultaneous calls', () => {
  assert.equal(peakConcurrency([[0, 10], [5, 15], [10, 20], [12, 13]]), 3);
  const rows = [
    { start_time: '2026-12-08T04:30:00Z', end_time: '2026-12-08T04:32:00Z', duration: 120, billsec: 120, answer_time: 'x', total_cost: 1.2, call_direction: 'outbound', caller_id_number: '+910000001234' },
    { start_time: '2026-12-08T04:31:00Z', end_time: '2026-12-08T04:33:00Z', duration: 120, billsec: 0, total_cost: 0.4, call_direction: 'outbound', caller_id_number: '+910000001234' },
  ];
  const a = aggregateCallRows(rows);
  assert.equal(a.hours[10].calls, 2, '04:30 UTC = 10:00 IST');
  assert.equal(a.numbers[0].last4, '1234');
  assert.equal(a.numbers[0].peakConcurrent, 2);
  assert.ok(!JSON.stringify(a).includes('0000001234'), 'full number never stored');
});

test('optimizer: unused number, idle channels, 0-second minutes, unattached disk, non-prod 24x7', () => {
  const out = optimizerFindings({
    usdInr: 100,
    resources: [
      { service: 'ebs', status: 'stopped', name: 'old-disk', type: 'gp3', estimatedMonthlyUsd: 8 },
      { service: 'nat', status: 'active', name: 'kollect-staging-nat', estimatedMonthlyUsd: 42 },
      { service: 'ec2', status: 'running', name: 'prod-api', estimatedMonthlyUsd: 50 },
    ],
    vobizNumbers: { channelRentalInr: 9000, numbers: [{ last4: '1111', monthlyFeeInr: 500, channels: 0, tags: ['X'] }, { last4: '8081', monthlyFeeInr: 500, channels: 15, tags: ['PROD'] }] },
    vobizCallDays: [{ numbers: [{ last4: '8081', calls: 500, peakConcurrent: 4 }] }, { numbers: [{ last4: '8081', calls: 400, peakConcurrent: 6 }] }],
    sarvamAgents: [{ agent: 'Dev', days: [{ attempts: 1000, connected: 300, answered: 100, billedMin: 500, costInr: 1575, zeroSecondConnects: 200 }] }],
  });
  const checks = out.findings.map((f) => f.check);
  assert.ok(checks.includes('Number with no calls'));
  const ch = out.findings.find((f) => f.check === 'Rented channels never used');
  assert.equal(ch.savingInrMonth, 4200, '15 rented, peak 6, keep 2 spare -> 7 x ₹600');
  assert.ok(checks.includes('Connected calls with no talk time'));
  assert.ok(checks.includes('Unattached disk'));
  assert.ok(out.findings.some((f) => f.check === 'Non-production running 24x7' && f.item === 'kollect-staging-nat'));
  assert.ok(!out.findings.some((f) => f.item === 'prod-api'), 'production left alone');
  assert.ok(out.findings[0].savingInrMonth >= out.findings[1].savingInrMonth, 'ranked by saving');
});

test('chart spec and reply format', () => {
  const spec = chartSpec({ title: 't', rows: [{ date: '2026-12-01', value: 1, series: 'a' }], color: 'series', type: 'stacked' });
  assert.equal(spec.mark.type, 'bar');
  assert.equal(spec.data.values.length, 1);
  const txt = formatReply({ answer: ['x ₹1', null], gaps: ['g', 'g'], data: { n: '+919876543210' } });
  assert.match(txt, /^ANSWER\n- x ₹1\n\nGAPS\n- g\n\nDATA\n/);
  assert.ok(txt.includes('XXXXXX3210'));
});

test('saved day views are rebuilt when a source failed that day, within limits', async () => {
  const { isFinal } = await import('../core/analyticsRoutes.js');
  const now = Date.parse('2026-12-11T06:00:00Z');
  const ok = { savedAt: '2026-12-10T05:00:00Z', data: { gaps: ['Interakt: not connected (used by X), so it is missing from client totals.'] } };
  const outage = { savedAt: '2026-12-10T05:00:00Z', data: { gaps: ['Voiz platform: Voiz platform API: HTTP 503'] } };
  assert.equal(isFinal(ok, '2026-12-05', now), true, 'permanent gaps do not force a rebuild');
  assert.equal(isFinal(outage, '2026-12-05', now), false, 'outage day is rebuilt');
  assert.equal(isFinal({ ...outage, savedAt: '2026-12-11T05:30:00Z' }, '2026-12-05', now), true, 'not retried within the hour');
  assert.equal(isFinal(outage, '2026-11-20', now), true, 'older than 14 days: accepted as is');
  assert.equal(isFinal({ savedAt: '2026-12-06T05:00:00Z', data: { gaps: [] } }, '2026-12-05', now), false, 'saved too soon after the day');
});

test('a day view saved under the old Sarvam rule is repriced while its data is still kept', async () => {
  const { needsReprice } = await import('../core/analyticsRoutes.js');
  const now = Date.parse('2026-12-24T06:00:00Z');
  const view = (extra, name = 'Sarvam Voice Agents') => ({ data: { buckets: [{ services: [{ name }] }], ...extra } });
  assert.equal(needsReprice(view({}), '2026-12-10', now), true);
  assert.equal(needsReprice(view({ costRule: 'talk-time' }), '2026-12-10', now), false);
  assert.equal(needsReprice(view({}, 'AWS Fixed servers and services'), '2026-12-10', now), true, 'old AWS split');
  assert.equal(needsReprice(view({ awsSplitRule: 'client-owner-tag' }, 'AWS Fixed servers and services'), '2026-12-10', now), false);
  assert.equal(needsReprice(view({}, 'Vobiz telephony'), '2026-12-10', now), false, 'no Sarvam in it');
  assert.equal(needsReprice(view({}), '2026-11-12', now), false, 'older than 30 days: a rebuild would lose Sarvam');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFinOpsInsights } from '../core/aiAdvisor.js';

const day = (i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);

test('timeline excludes the incomplete current day and forecasts follow the weekday pattern', () => {
  const hist = Array.from({ length: 30 }, (_, i) => {
    const wd = new Date(`${day(i)}T00:00:00Z`).getUTCDay();
    return { date: day(i), total: wd === 0 || wd === 6 ? 20 : 100 };
  });
  const todayIso = day(29);
  const costData = { historicalDailySpend: hist, dailySpend: hist, daysElapsed: 19, daysInMonth: 31, mtdTotal: 0, forecastedTotal: 0 };
  const realNow = Date;
  // buildFinOpsInsights uses the real clock: assert on dates relative to it instead.
  const out = buildFinOpsInsights({ resources: [], costData });
  const tl = out.timelineSeries;
  const today = new Date().toISOString().slice(0, 10);
  assert.ok(tl.every((r) => !(r.date >= today && r.actualDaily !== null)), 'no actual row for today or later');
  const fut = tl.filter((r) => r.isFuture);
  assert.ok(fut.length >= 14);
  const wkend = fut.find((r) => [0, 6].includes(new Date(`${r.date}T00:00:00Z`).getUTCDay()));
  const wkday = fut.find((r) => ![0, 6].includes(new Date(`${r.date}T00:00:00Z`).getUTCDay()));
  assert.ok(wkend.forecastDaily < wkday.forecastDaily, 'weekend forecast below weekday forecast');
  assert.ok(['rise', 'fall', 'flat'].includes(out.recommendedTrend.direction));
  void todayIso; void realNow;
});

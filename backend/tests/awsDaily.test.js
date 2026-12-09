import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { awsDailyView, awsLatestDay, dailyHeadlineLabel, dayLabel } from '../../frontend/src/utils/awsDaily.js';

// The last value is always "today" = 2026-11-27, the one before it is 26-Nov, and so on (as in the real series).
const series = (...totals) => ({
  dailySpend: totals.map((t, i) => ({ date: `2026-11-${String(27 - (totals.length - 1 - i)).padStart(2, '0')}`, total: t })),
});

test('before AWS posts today, the headline is yesterday (latest complete day), never a misleading zero', () => {
  // Real shape seen on 27-Nov-2026 at 11:07: today = 0, yesterday = 21.70
  const v = awsDailyView(series(21.05, 28.31, 24.22, 25.7, 21.7, 0), 88);
  assert.equal(v.today.posted, false);
  assert.equal(v.headline.isToday, false);
  assert.equal(v.headline.date, '2026-11-26');
  assert.equal(v.headline.usd, 21.7);
  assert.equal(v.headline.inr, Math.round(21.7 * 88)); // 1,910
  assert.match(dailyHeadlineLabel(v), /yesterday \(26 Nov\).*latest complete day.*not posted today yet/);
});

test('once AWS has posted something for today, the headline is today and it is marked partial', () => {
  const v = awsDailyView(series(20, 22, 24, 21.7, 6.5), 88);
  assert.equal(v.today.posted, true);
  assert.equal(v.headline.isToday, true);
  assert.equal(v.headline.usd, 6.5);
  assert.equal(v.yesterday.usd, 21.7);
  assert.match(dailyHeadlineLabel(v), /today so far \(27 Nov UTC\).*may still add more/);
});

test('7-day average uses only complete days (today excluded) and rounds sensibly', () => {
  const v = awsDailyView(series(10, 10, 10, 10, 10, 10, 10, 10, 99), 88); // 8 complete days of 10, partial today 99
  assert.equal(v.avg7.days, 7);
  assert.equal(v.avg7.usd, 10);
  assert.equal(v.avg7.inr, 880);
});

test('edge cases: no data, one day only, unsorted input, bad numbers', () => {
  assert.equal(awsDailyView({ dailySpend: [] }, 88), null);
  assert.equal(awsDailyView({}, 88), null);
  assert.equal(awsDailyView(series(1), NaN), null);
  const one = awsDailyView(series(0), 88); // only today, nothing posted, no yesterday: headline falls back to today
  assert.equal(one.headline.isToday, true);
  assert.equal(one.yesterday, null);
  assert.equal(one.avg7, null);
  const shuffled = awsDailyView({ dailySpend: [{ date: '2026-11-27', total: 0 }, { date: '2026-11-25', total: 5 }, { date: '2026-11-26', total: 7 }, { date: 'x', total: 'abc' }] }, 10);
  assert.equal(shuffled.headline.date, '2026-11-26');
  assert.equal(shuffled.headline.inr, 70);
  assert.equal(dayLabel('2026-12-03'), '3 Dec');
});

test('home screen: latest day is yesterday until AWS posts today, and day-over-day never compares with an unposted zero', () => {
  // Same shape as the real 28-Nov data: three complete days, then today at 0 (here "today" is the series' last date, 27-Nov)
  const v = awsLatestDay(series(25.7, 25, 23.58, 0));
  assert.equal(v.date, '2026-11-26');
  assert.equal(v.usd, 23.58);
  assert.equal(v.isToday, false);
  assert.equal(v.previous.date, '2026-11-25');
  assert.equal(v.deltaPct, Math.round(((23.58 - 25) / 25) * 100)); // -6%, not the old -100%
});

test('home screen: once today is posted it leads, marked partial, compared with yesterday', () => {
  const v = awsLatestDay(series(20, 22, 11));
  assert.equal(v.isToday, true);
  assert.equal(v.partial, true);
  assert.equal(v.usd, 11);
  assert.equal(v.previous.usd, 22);
  assert.equal(v.deltaPct, -50);
});

test('home screen: no data, a single day, and a zero previous day do not break', () => {
  assert.equal(awsLatestDay({}), null);
  assert.equal(awsLatestDay({ dailySpend: [] }), null);
  const one = awsLatestDay(series(0));
  assert.equal(one.isToday, true);
  assert.equal(one.previous, null);
  assert.equal(one.deltaPct, null);
  const zeroPrev = awsLatestDay(series(0, 5, 0));
  assert.equal(zeroPrev.usd, 5);
  assert.equal(zeroPrev.deltaPct, null); // previous day was 0: no percentage
});

test('on the 1st, before AWS posts anything for the new month, the home card keeps the last posted day (history fallback)', () => {
  const costs = {
    dailySpend: [{ date: '2026-12-01', total: 0 }],
    historicalDailySpend: [
      { date: '2026-11-29', total: 18.47 },
      { date: '2026-11-30', total: 20.59 },
      { date: '2026-12-01', total: 0 },
    ],
  };
  const latest = awsLatestDay(costs);
  assert.equal(latest.date, '2026-11-30');
  assert.equal(latest.usd, 20.59);
  assert.equal(latest.isToday, false);
  assert.equal(latest.previous.date, '2026-11-29');
  const view = awsDailyView(costs, 88);
  assert.equal(view.headline.date, '2026-11-30');
  assert.equal(view.headline.isToday, false);
});

// "What did AWS cost today?" from Cost Explorer's daily series.
//
// Cost Explorer posts a day's cost hours late (up to about a day), and its days run on UTC (a new day starts at
// 5:30 am IST). So early in the day "today" is often 0 or a small partial number. Showing that as the headline
// would be wrong, so we lead with today ONLY once AWS has posted something, and otherwise lead with the latest
// complete day (yesterday) and say so.

/**
 * The daily series to read. Cost Explorer's history (the last 3 months plus this one) keeps yesterday visible on the
 * 1st of a month, when this month has no posted day yet; it is the same query, so the days agree.
 */
function dailySeries(costs) {
  const history = costs?.historicalDailySpend;
  return Array.isArray(history) && history.length >= (costs?.dailySpend || []).length ? history : costs?.dailySpend || [];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dayLabel(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : String(isoDate || '');
}

const money = (usd, usdInr) => Math.round(Number(usd) * usdInr);

/**
 * @param {{dailySpend?: Array<{date: string, total: number}>}} costs
 * @param {number} usdInr
 * @returns {null | {
 *   headline: {date: string, usd: number, inr: number, isToday: boolean},
 *   today: {date: string, usd: number, inr: number, posted: boolean},
 *   yesterday: null | {date: string, usd: number, inr: number},
 *   avg7: null | {usd: number, inr: number, days: number},
 * }}
 */
export function awsDailyView(costs, usdInr) {
  const days = dailySeries(costs)
    .filter((d) => d && d.date && Number.isFinite(Number(d.total)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (days.length === 0 || !Number.isFinite(Number(usdInr))) return null;

  const todayEntry = days[days.length - 1];
  const completeDays = days.slice(0, -1);
  const yesterdayEntry = completeDays.length ? completeDays[completeDays.length - 1] : null;

  const today = {
    date: todayEntry.date,
    usd: Number(todayEntry.total),
    inr: money(todayEntry.total, usdInr),
    posted: Number(todayEntry.total) > 0,
  };
  const yesterday = yesterdayEntry
    ? { date: yesterdayEntry.date, usd: Number(yesterdayEntry.total), inr: money(yesterdayEntry.total, usdInr) }
    : null;
  const last7 = completeDays.slice(-7);
  const avg7 = last7.length
    ? (() => {
        const usd = last7.reduce((s, d) => s + Number(d.total), 0) / last7.length;
        return { usd: Math.round(usd * 100) / 100, inr: money(usd, usdInr), days: last7.length };
      })()
    : null;

  const headline = today.posted || !yesterday
    ? { ...today, isToday: true }
    : { date: yesterday.date, usd: yesterday.usd, inr: yesterday.inr, isToday: false };
  return { headline, today, yesterday, avg7 };
}

/** Text under the big number. */
export function dailyHeadlineLabel(view) {
  if (!view) return '';
  const { headline } = view;
  return headline.isToday
    ? `today so far (${dayLabel(headline.date)} UTC), AWS may still add more`
    : `yesterday (${dayLabel(headline.date)}), the latest complete day. AWS has not posted today yet`;
}

/**
 * The most recent day AWS has actually reported, in USD, for the home screen.
 * Today only counts once AWS has posted something for it; before that it is yesterday (latest complete day).
 * Day-over-day compares that day with the day before it, never with an unposted (zero) today.
 */
export function awsLatestDay(costs) {
  const days = dailySeries(costs)
    .filter((d) => d && d.date && Number.isFinite(Number(d.total)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (days.length === 0) return null;
  const today = days[days.length - 1];
  const complete = days.slice(0, -1);
  const posted = Number(today.total) > 0;
  const latest = posted || complete.length === 0 ? today : complete[complete.length - 1];
  const before = posted ? complete[complete.length - 1] : complete[complete.length - 2];
  const usd = Number(latest.total);
  const prevUsd = before ? Number(before.total) : null;
  return {
    date: latest.date,
    usd,
    isToday: latest === today,
    partial: latest === today, // today's figure is still growing
    previous: before ? { date: before.date, usd: prevUsd } : null,
    deltaPct: prevUsd && prevUsd > 0 ? Math.round(((usd - prevUsd) / prevUsd) * 100) : null,
  };
}

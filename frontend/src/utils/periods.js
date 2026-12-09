// Spend by period (today / last 7 days / this month) across services, for the summary table.
// A missing figure is shown as missing, never silently counted as zero, and the total says what it leaves out.

/** AWS from Cost Explorer's daily series. Today only once AWS has posted something (it posts hours late, UTC days). */
export function awsPeriods(costs, usdInr) {
  if (!costs || !Number.isFinite(Number(usdInr)) || !Number.isFinite(Number(costs.mtdTotal))) return null;
  const days = (costs.dailySpend || [])
    .filter((d) => d && d.date && Number.isFinite(Number(d.total)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const today = days[days.length - 1];
  const complete = days.slice(0, -1);
  const week = complete.slice(-7);
  const posted = Boolean(today) && Number(today.total) > 0;
  return {
    todayInr: posted ? Math.round(Number(today.total) * usdInr) : null,
    last7Inr: week.length === 7 ? Math.round(week.reduce((s, d) => s + Number(d.total), 0) * usdInr) : null,
    monthInr: Math.round(Number(costs.mtdTotal) * usdInr),
    reasons: {
      today: posted ? null : 'AWS has not posted today yet',
      last7: week.length === 7 ? null : 'fewer than 7 complete days this month',
    },
  };
}

const KEYS = [['todayInr', 'today'], ['last7Inr', 'last7'], ['monthInr', 'month']];

/**
 * @param {Array<{name: string, periods: {todayInr?: number|null, last7Inr?: number|null, monthInr?: number|null}}>} rows
 * @returns {{ todayInr: number|null, last7Inr: number|null, monthInr: number|null, missing: {today: string[], last7: string[], month: string[]} }}
 */
export function periodTotals(rows) {
  const out = { todayInr: null, last7Inr: null, monthInr: null, missing: { today: [], last7: [], month: [] } };
  for (const row of rows) {
    for (const [key, label] of KEYS) {
      const v = row.periods?.[key];
      if (v === null || v === undefined || !Number.isFinite(Number(v))) {
        out.missing[label].push(row.name);
      } else {
        out[key] = (out[key] || 0) + Number(v);
      }
    }
  }
  for (const [key] of KEYS) if (out[key] !== null) out[key] = Math.round(out[key] * 100) / 100;
  return out;
}

/** Only services that report at least one period are listed in the table. */
export const hasAnyPeriod = (row) => KEYS.some(([key]) => Number.isFinite(Number(row.periods?.[key])) && row.periods?.[key] !== null);

/**
 * One AWS product's spend from the per-product daily series (each row: { date, total, LeadX, Voiz, ... }).
 * Latest day = today if AWS has posted anything for it, else the last posted day. Last 7 = the 7 complete days
 * before today. Month = the product's month-to-date figure. All USD. null = not enough data, never zero.
 */
export function productPeriods(daily, productId, monthUsd, { final = false } = {}) {
  const days = (daily || [])
    .filter((d) => d && d.date && Number.isFinite(Number(d.total)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (days.length === 0) return { monthEndUsd: null, latestDate: null, latestUsd: null, latestIsToday: false, last7Usd: null, monthUsd: Number.isFinite(Number(monthUsd)) ? Number(monthUsd) : null };
  const val = (d) => Number(d?.[productId] || 0);
  const today = days[days.length - 1];
  // final = a finished month: its last day is complete (not "today so far"), and there is nothing left to project.
  const complete = final ? days : days.slice(0, -1);
  const todayPosted = final ? false : Number(today.total) > 0;
  const latest = final ? today : todayPosted ? today : complete[complete.length - 1] || null;
  const week = complete.slice(-7);
  const r2 = (n) => Math.round(n * 100) / 100;
  // Month-end at the recent pace: this month's complete days + (average of the last 7 complete days) for each day left
  // (today included). Replaces the Cost Explorer forecast, which predicted $752 for the last 2 days of Nov 2026.
  const month = String(today.date).slice(0, 7);
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const daysLeft = daysInMonth - Number(String(today.date).slice(8, 10)) + 1;
  const monthComplete = complete.filter((d) => String(d.date).startsWith(month)).reduce((s, d) => s + val(d), 0);
  const monthEndUsd = !final && week.length === 7 ? r2(monthComplete + (week.reduce((s, d) => s + val(d), 0) / 7) * daysLeft) : null;
  return {
    monthEndUsd,
    latestDate: latest?.date || null,
    latestUsd: latest ? r2(val(latest)) : null,
    latestIsToday: todayPosted,
    last7Usd: week.length === 7 ? r2(week.reduce((s, d) => s + val(d), 0)) : null,
    monthUsd: Number.isFinite(Number(monthUsd)) ? Number(monthUsd) : null,
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const mondayOf = (iso) => {
  const t = new Date(`${iso}T00:00:00Z`);
  const back = (t.getUTCDay() + 6) % 7; // days since Monday
  return new Date(t.getTime() - back * 86_400_000).toISOString().slice(0, 10);
};

/**
 * Group a day-by-day timeline ([{ day, inr|null }], oldest first, last entry = today) into daily, weekly
 * (Monday-start) or monthly bars. Unloaded days (null) are left out of sums and counted in `missingDays`.
 * The summary gives the range total, the average complete day and a month-end projection at that pace.
 */
export function timelineView(timeline, grain = 'daily') {
  const rows = (timeline || []).filter((t) => t && t.day);
  if (rows.length === 0) return { bars: [], summary: null };
  const today = rows[rows.length - 1].day;
  const groups = new Map();
  for (const t of rows) {
    const key = grain === 'weekly' ? mondayOf(t.day) : grain === 'monthly' ? t.day.slice(0, 7) : t.day;
    const g = groups.get(key) || { key, inr: 0, days: 0, missingDays: 0, hasToday: false, first: t.day, last: t.day };
    if (t.inr === null || t.inr === undefined) g.missingDays += 1;
    else { g.inr += Number(t.inr); g.days += 1; }
    if (t.day === today) g.hasToday = true;
    g.last = t.day;
    groups.set(key, g);
  }
  const bars = Array.from(groups.values()).map((g) => {
    const label = grain === 'weekly' ? dm(g.key) : grain === 'monthly' ? `${MONTHS[Number(g.key.slice(5, 7)) - 1]} ${g.key.slice(0, 4)}` : dm(g.key);
    const range = g.first === g.last ? dm(g.first) : `${dm(g.first)} to ${dm(g.last)}`; // weekly bars are labelled by their Monday
    return {
      key: g.key,
      label,
      range,
      inr: g.days > 0 ? Math.round(g.inr * 100) / 100 : null,
      days: g.days,
      missingDays: g.missingDays,
      inProgress: g.hasToday,
    };
  });
  const loaded = rows.filter((t) => t.inr !== null && t.inr !== undefined);
  const completeLoaded = loaded.filter((t) => t.day !== today);
  const total = loaded.reduce((s, t) => s + Number(t.inr), 0);
  const avgDay = completeLoaded.length > 0 ? completeLoaded.slice(-7).reduce((s, t) => s + Number(t.inr), 0) / Math.min(7, completeLoaded.length) : null;
  // Month-end projection: this month's loaded days + the average complete day for each day left (today counted as left).
  const month = today.slice(0, 7);
  const monthDays = rows.filter((t) => t.day.startsWith(month));
  const monthComplete = monthDays.every((t) => t.inr !== null && t.inr !== undefined) && monthDays[0]?.day.endsWith('-01');
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const daysLeft = daysInMonth - Number(today.slice(8, 10)) + 1;
  const monthSoFar = monthDays.filter((t) => t.day !== today).reduce((s, t) => s + Number(t.inr || 0), 0);
  return {
    bars,
    summary: {
      from: rows[0].day,
      to: today,
      totalInr: Math.round(total * 100) / 100,
      loadedDays: loaded.length,
      totalDays: rows.length,
      avgDayInr: avgDay === null ? null : Math.round(avgDay * 100) / 100,
      projectedMonthInr: monthComplete && avgDay !== null ? Math.round(monthSoFar + avgDay * daysLeft) : null,
    },
  };
}


/** Every ISO day from `from` to `to`, both included. */
export function daysBetween(from, to) {
  const out = [];
  if (!from || !to || from > to) return out;
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/**
 * Spend for a date range from a daily series ([{ day, inr|null }]). Days missing from the series or null are
 * counted as missing, never as zero. inr is null when no day in the range has data.
 */
export function rangeSpend(series, from, to) {
  const want = daysBetween(from, to);
  const byDay = new Map((series || []).filter((x) => x && x.day).map((x) => [x.day, x.inr]));
  let sum = 0;
  let have = 0;
  for (const d of want) {
    const v = byDay.get(d);
    if (v === null || v === undefined || !Number.isFinite(Number(v))) continue;
    sum += Number(v);
    have += 1;
  }
  return { inr: have ? Math.round(sum * 100) / 100 : null, days: want.length, haveDays: have, missingDays: want.length - have };
}

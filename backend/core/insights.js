/**
 * Pure analysis helpers for the MCP tools: trends, patterns, unusual days, forecasts, period comparison,
 * cost-optimizer checks and chart specs. No I/O here, so every rule is unit-tested.
 * Series are arrays of { date: 'YYYY-MM-DD', value: number }.
 */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const sum = (a) => a.reduce((t, x) => t + x, 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const pct = (a, b) => (b ? r2(((a - b) / Math.abs(b)) * 100) : null);

/** Least-squares slope per day. */
export function slopePerDay(values) {
  const n = values.length;
  if (n < 2) return 0;
  const xs = values.map((_, i) => i);
  const mx = mean(xs);
  const my = mean(values);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    num += (xs[i] - mx) * (values[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den ? num / den : 0;
}

/** Totals, averages, best/worst days, weekday pattern and direction for one daily series. */
export function describeSeries(series) {
  const s = series.filter((p) => Number.isFinite(p.value));
  if (!s.length) return { days: 0 };
  const vals = s.map((p) => p.value);
  const sorted = [...s].sort((a, b) => b.value - a.value);
  const byWd = Array.from({ length: 7 }, () => []);
  for (const p of s) byWd[weekday(p.date)].push(p.value);
  const avg = mean(vals);
  const slope = slopePerDay(vals);
  const weekly = slope * 7;
  return {
    days: s.length,
    total: r2(sum(vals)),
    avgPerDay: r2(avg),
    medianPerDay: r2(median(vals)),
    highest: sorted.slice(0, 3).map((p) => ({ date: p.date, weekday: WEEKDAYS[weekday(p.date)], value: r2(p.value) })),
    lowest: sorted.slice(-3).reverse().map((p) => ({ date: p.date, weekday: WEEKDAYS[weekday(p.date)], value: r2(p.value) })),
    weekdayAvg: byWd.map((a, i) => ({ weekday: WEEKDAYS[i], avg: r2(mean(a)), days: a.length })).filter((w) => w.days),
    // A weekly trend needs at least two weeks; on fewer days one spike decides the slope.
    trend: s.length < 14
      ? { direction: 'not enough days (need 14)', changePerWeek: null, changePerWeekPct: null }
      : {
          changePerWeek: r2(weekly),
          changePerWeekPct: avg ? r2(Math.max(-100, Math.min(300, (weekly / avg) * 100))) : null,
          direction: Math.abs(weekly) < avg * 0.05 ? 'flat' : weekly > 0 ? 'rising' : 'falling',
        },
  };
}

/** Days far from normal (robust z-score on median / MAD). */
export function unusualDays(series, threshold = 3) {
  const vals = series.map((p) => p.value);
  const med = median(vals);
  const mad = median(vals.map((v) => Math.abs(v - med))) * 1.4826;
  if (!mad) return [];
  return series
    .map((p) => ({ date: p.date, weekday: WEEKDAYS[weekday(p.date)], value: r2(p.value), score: r2((p.value - med) / mad), normal: r2(med) }))
    .filter((p) => Math.abs(p.score) >= threshold)
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
}

/**
 * Forecast the next `horizon` days: weekday-adjusted level plus a damped trend, with an 80% band.
 * Uses up to the last 28 days. Fewer than 7 days falls back to a flat run-rate (and says so).
 */
export function forecastSeries(series, { horizon = 14, monthEnd = null } = {}) {
  const hist = series.filter((p) => Number.isFinite(p.value)).slice(-28);
  if (!hist.length) return { method: 'none', note: 'No history to forecast from.', days: [] };
  const vals = hist.map((p) => p.value);
  const last = hist[hist.length - 1].date;
  let method;
  let factors = Array(7).fill(1);
  let level = mean(vals.slice(-7));
  let slope = 0;
  if (hist.length >= 7) {
    method = 'weekday-adjusted average of the last 28 days with a damped trend';
    const avg = mean(vals) || 1;
    const byWd = Array.from({ length: 7 }, () => []);
    for (const p of hist) byWd[weekday(p.date)].push(p.value);
    factors = byWd.map((a) => (a.length ? Math.max(0.2, Math.min(3, mean(a) / avg)) : 1));
    const deseason = hist.map((p) => p.value / factors[weekday(p.date)]);
    level = mean(deseason.slice(-7));
    slope = slopePerDay(deseason) * 0.5; // damped: half the fitted trend
  } else {
    method = `flat run-rate (only ${hist.length} days of history)`;
  }
  const fitted = hist.map((p) => level * factors[weekday(p.date)]);
  const resid = hist.map((p, i) => p.value - fitted[i]);
  const sd = Math.sqrt(mean(resid.map((r) => r * r))) || level * 0.25;
  const days = [];
  for (let k = 1; k <= horizon; k += 1) {
    const date = addDays(last, k);
    const v = Math.max(0, (level + slope * k) * factors[weekday(date)]);
    days.push({ date, weekday: WEEKDAYS[weekday(date)], likely: r2(v), low: r2(Math.max(0, v - 1.28 * sd)), high: r2(v + 1.28 * sd) });
  }
  // Day-to-day errors partly cancel out, so a total over h days widens with sqrt(h), not h.
  const band = (likely, h) => ({ likely: r2(likely), low: r2(Math.max(0, likely - 1.28 * sd * Math.sqrt(h))), high: r2(likely + 1.28 * sd * Math.sqrt(h)) });
  const out = { method, basedOnDays: hist.length, lastActual: last, days, next: band(sum(days.map((d) => d.likely)), days.length) };
  if (monthEnd) {
    const { month, actualToDate } = monthEnd;
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const rest = days.filter((d) => d.date <= lastDay);
    const missing = Math.max(0, Math.round((Date.parse(lastDay) - Date.parse(days[days.length - 1]?.date || last)) / 86_400_000));
    const tail = missing > 0 ? (level * missing) : 0;
    const restDays = rest.length + missing;
    const restLikely = sum(rest.map((d) => d.likely)) + tail;
    const spread = 1.28 * sd * Math.sqrt(Math.max(1, restDays));
    out.monthEnd = {
      month,
      actualToDate: r2(actualToDate),
      likely: r2(actualToDate + restLikely),
      low: r2(actualToDate + Math.max(0, restLikely - spread)),
      high: r2(actualToDate + restLikely + spread),
    };
  }
  return out;
}

/** Compare two maps of key -> amount. Sorted by size of change. */
export function compareMaps(a, b, { labelA = 'A', labelB = 'B' } = {}) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const rows = keys
    .map((k) => ({ key: k, [labelA]: r2(a[k] || 0), [labelB]: r2(b[k] || 0), change: r2((b[k] || 0) - (a[k] || 0)), changePct: pct(b[k] || 0, a[k] || 0) }))
    .sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
  const ta = sum(Object.values(a));
  const tb = sum(Object.values(b));
  return { total: { [labelA]: r2(ta), [labelB]: r2(tb), change: r2(tb - ta), changePct: pct(tb, ta) }, rows };
}

/** Add up per-hour buckets across days: [{hour, ...counts}] -> sorted busiest-first view. */
export function hourOfDay(dayHourLists, field) {
  const totals = Array.from({ length: 24 }, (_, h) => ({ hour: h, value: 0, days: 0 }));
  for (const list of dayHourLists) {
    for (const h of list || []) {
      if (h == null || !Number.isFinite(Number(h[field]))) continue;
      totals[h.hour].value += Number(h[field]);
      totals[h.hour].days += 1;
    }
  }
  const active = totals.filter((t) => t.days);
  const ranked = [...active].sort((a, b) => b.value - a.value);
  return {
    byHour: totals.map((t) => ({ hour: `${String(t.hour).padStart(2, '0')}:00`, value: r2(t.value), avgPerDay: t.days ? r2(t.value / t.days) : 0 })),
    busiest: ranked.slice(0, 3).map((t) => `${String(t.hour).padStart(2, '0')}:00`),
    quietest: ranked.filter((t) => t.value > 0).slice(-3).reverse().map((t) => `${String(t.hour).padStart(2, '0')}:00`),
  };
}

/**
 * Cost-optimizer rules. Inputs are plain data; output is a ranked list of findings with ₹/month savings.
 * Savings are estimates (stated basis); anything contractual is FOR FOUNDER REVIEW.
 */
export function optimizerFindings({ usdInr = 88, resources = [], vobizNumbers = null, vobizCallDays = [], sarvamAgents = [], spendByService = {}, awsAdvice = null, windowDays = 30 }) {
  const out = [];
  const push = (f) => out.push({ ...f, savingInrMonth: r2(f.savingInrMonth || 0) });

  // AWS: our own checks on the inventory.
  const usd = (r) => Number(r.estimatedMonthlyUsd || 0);
  const isNonProd = (r) => /stag|dev|test|uat|preprod|sandbox|qa/i.test(`${r.name || ''} ${Object.values(r.tags || {}).join(' ')}`);
  for (const r of resources) {
    if (r.service === 'ebs' && r.status === 'stopped') push({ area: 'AWS', check: 'Unattached disk', item: r.name || r.id, detail: `${r.type}, not attached to any server`, action: 'Snapshot it, then delete', savingInrMonth: usd(r) * usdInr });
    if (r.service === 'rds' && r.status === 'stopped') push({ area: 'AWS', check: 'Stopped database', item: r.name || r.id, detail: `${r.type}: storage still billed, and AWS restarts stopped databases after 7 days`, action: 'Delete if unused (take a final snapshot) or schedule it', savingInrMonth: usd(r) * usdInr });
    if (r.service === 'ec2' && r.status === 'stopped') push({ area: 'AWS', check: 'Stopped server', item: r.name || r.id, detail: `${r.type}: its disks are still billed`, action: 'Terminate if no longer needed', savingInrMonth: usd(r) * usdInr });
    const alwaysOn = ['ec2', 'ecs', 'rds', 'nat', 'elb'].includes(r.service) && ['running', 'active', 'available'].includes(String(r.status).toLowerCase());
    if (alwaysOn && isNonProd(r) && usd(r) > 0) push({ area: 'AWS', check: 'Non-production running 24x7', item: r.name || r.id, detail: `${r.serviceName || r.service} ${r.type || ''}`.trim(), action: 'Run it only in office hours (about 60 of 168 hours a week)', savingInrMonth: usd(r) * usdInr * (1 - 60 / 168) });
  }

  // AWS: AWS's own advice.
  for (const a of awsAdvice?.items || []) push({ area: 'AWS', check: a.source, item: a.resource, detail: a.type || a.detail || null, action: a.action, savingInrMonth: (a.savingUsdMonth || 0) * usdInr });

  // Vobiz: rented numbers with no calls, and rented channels never used.
  if (vobizNumbers?.numbers) {
    const use = {};
    for (const d of vobizCallDays) for (const n of d.numbers || []) {
      const u = (use[n.last4] ||= { calls: 0, peak: 0 });
      u.calls += n.calls;
      u.peak = Math.max(u.peak, n.peakConcurrent || 0);
    }
    const daysSeen = vobizCallDays.length;
    for (const n of vobizNumbers.numbers) {
      const u = use[n.last4] || { calls: 0, peak: 0 };
      const tag = n.tags?.join(', ') || 'no tag';
      if (daysSeen && u.calls === 0) push({ area: 'Vobiz', check: 'Number with no calls', item: `…${n.last4} (${tag})`, detail: `0 calls in ${daysSeen} days checked; ₹${n.monthlyFeeInr}/month rental`, action: 'Release it if not needed (check with the client team first)', savingInrMonth: n.monthlyFeeInr || 0 });
      else if (daysSeen && u.calls < daysSeen * 5) push({ area: 'Vobiz', check: 'Number barely used', item: `…${n.last4} (${tag})`, detail: `${u.calls} calls in ${daysSeen} days; ₹${n.monthlyFeeInr}/month`, action: 'Consider moving its traffic to another number and releasing it', savingInrMonth: 0 });
      if (n.channels > 0 && daysSeen) {
        const idle = Math.max(0, n.channels - u.peak);
        const perChannel = vobizNumbers.channelRentalInr && n.channels ? vobizNumbers.channelRentalInr / n.channels : null;
        if (idle > 0) push({ area: 'Vobiz', check: 'Rented channels never used', item: `…${n.last4} (${tag})`, detail: `${n.channels} channels rented, at most ${u.peak} calls at the same time in ${daysSeen} days`, action: `Reduce to ${Math.max(1, u.peak + 2)} channels (peak + 2 spare). VERIFY Vobiz allows reducing mid-term`, savingInrMonth: perChannel ? perChannel * Math.max(0, idle - 2) : 0, basis: perChannel ? `₹${r2(perChannel)} per channel from the channel rental in the ledger` : 'channel price unknown' });
      }
    }
  }

  // Sarvam: weakest agents and connects with no talk time.
  for (const a of sarvamAgents) {
    const t = a.days.reduce((x, d) => ({ attempts: x.attempts + d.attempts, connected: x.connected + d.connected, answered: x.answered + d.answered, billedMin: x.billedMin + d.billedMin, cost: x.cost + d.costInr, zero: x.zero + d.zeroSecondConnects }), { attempts: 0, connected: 0, answered: 0, billedMin: 0, cost: 0, zero: 0 });
    if (!t.attempts) continue;
    const perMin = t.billedMin ? t.cost / t.billedMin : 0;
    const connectRate = t.connected / t.attempts;
    const answerRate = t.connected ? t.answered / t.connected : 0;
    const monthly = (v) => (a.days.length ? (v / a.days.length) * 30 : 0);
    a.summary = { attempts: t.attempts, connectRatePct: r2(connectRate * 100), answerRatePct: r2(answerRate * 100), billedMin: t.billedMin, costInr: r2(t.cost), costPerAnswerInr: t.answered ? r2(t.cost / t.answered) : null };
    // Costed at 0, so no saving is claimed: this shows what the bill would add if Sarvam does charge for them.
    if (t.zero > 0) push({ area: 'Sarvam', check: 'Connected calls with no talk time', item: a.agent, detail: `${t.zero} connected calls had 0 seconds of talk (${r2((t.zero / t.connected) * 100)}% of connects). Costed at ₹0 here; if Sarvam bills each as 1 minute, add about ₹${Math.round(monthly(t.zero * perMin))} a month`, action: 'Check a Sarvam invoice for 0-second connects, and tighten retry/voicemail detection', savingInrMonth: 0, basis: 'Our rule: only calls with talk time are costed. VERIFY against the Sarvam invoice.' });
    if (connectRate < 0.15) push({ area: 'Sarvam', check: 'Low connect rate', item: a.agent, detail: `${r2(connectRate * 100)}% of ${t.attempts} attempts connected`, action: 'Clean the dialling list and move calls to better hours (see usage_patterns)', savingInrMonth: 0 });
  }
  const ranked = [...sarvamAgents].filter((a) => a.summary).sort((x, y) => x.summary.connectRatePct - y.summary.connectRatePct);
  if (ranked.length > 1) push({ area: 'Sarvam', check: 'Agent ranking by connect rate', item: ranked.map((a) => `${a.agent} ${a.summary.connectRatePct}%`).join(' · '), detail: 'lowest first', action: 'Shift volume to the best-connecting agent if scripts allow', savingInrMonth: 0 });

  // Where the money goes.
  const total = sum(Object.values(spendByService));
  const top = Object.entries(spendByService).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const concentration = top.map(([k, v]) => `${k} ₹${Math.round(v)} (${total ? r2((v / total) * 100) : 0}%)`).join(' · ');

  out.sort((a, b) => b.savingInrMonth - a.savingInrMonth);
  return { findings: out, potentialSavingInrMonth: r2(sum(out.map((f) => f.savingInrMonth))), biggestSpends: concentration, windowDays };
}

/** Vega-Lite spec with inline data (Claude can draw it as a chart). */
export function chartSpec({ title, rows, x = 'date', y = 'value', color = null, type = 'line', yTitle = '₹' }) {
  const mark = type === 'bar' || type === 'stacked' ? { type: 'bar', tooltip: true } : type === 'area' ? { type: 'area', tooltip: true } : { type: 'line', point: true, tooltip: true };
  return {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    title,
    width: 'container',
    height: 280,
    data: { values: rows },
    mark,
    encoding: {
      x: { field: x, type: x === 'date' ? 'temporal' : 'ordinal', title: x === 'date' ? 'Date (IST)' : x },
      y: { field: y, type: 'quantitative', title: yTitle, ...(type === 'stacked' ? { stack: 'zero' } : {}) },
      ...(color ? { color: { field: color, type: 'nominal', scale: { range: ['#022440', '#0B9E84', '#1A7FD4', '#E8A838', '#D95F4B', '#7C8DA6', '#4FC3A1'] } } } : {}),
    },
  };
}

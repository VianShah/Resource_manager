import { z } from 'zod';
import { describeSeries, unusualDays, forecastSeries, compareMaps, hourOfDay, optimizerFindings, chartSpec, pct } from './insights.js';

/**
 * CloudPulse MCP tools. Every tool is read-only (GETs on CloudPulse's own API).
 * Each reply has the same shape, short and plain first:
 *   ANSWER  - the answer in a few short lines, numbers first
 *   GAPS    - what is missing or estimated (read before quoting numbers)
 *   DATA    - the table behind the answer (compact JSON)
 * Money: ₹ unless marked USD. Days: IST calendar days, except AWS, which AWS reports in UTC days.
 */

export const SERVER_INSTRUCTIONS = `CloudPulse = Predixion AI spend tracker (AWS, Sarvam, Vobiz, Voiz, others) per client, product, campaign, day and hour.
How to answer with these tools:
- Read ANSWER first, then GAPS. Quote GAPS when they change the meaning (missing days, estimates, AWS not posted yet).
- Money is INR (₹) unless a field says USD. Use lakh/crore and DD-MMM-YYYY when talking to people.
- Days are IST. AWS days are UTC (5.5 h shift) and AWS posts about a day late, so "today" for AWS is usually empty.
- Pick the tool: one client = client_report; any day or range by client/service = spend_by_day; two periods = compare_periods;
  AWS = aws_daily / aws_hourly / aws_products / resources; busiest times and patterns = usage_patterns; future = forecast;
  savings = cost_optimizer; a picture = chart (returns a Vega-Lite spec; draw it).
- If DATA says days are "pending", they are still loading: call the same tool again in a minute.
- Write replies short and plain: answer first, numbers first, no filler. Mask phone numbers (last 4 digits only).
- Savings and pricing statements are estimates: say "estimate", and mark commitments FOR FOUNDER REVIEW.`;

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const DAY = (d) => ISO_DAY.describe(d);
const MONTH = z.string().regex(/^\d{4}-\d{2}$/).describe('Calendar month YYYY-MM (IST).');

const r0 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)) : null);
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const inr = (n) => `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;
const usd = (n) => `$${r2(n).toLocaleString('en-US')}`;
const pctText = (p) => (p == null ? 'n/a' : `${p > 0 ? '+' : ''}${p}%`);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dd = (iso) => (iso ? `${iso.slice(8, 10)}-${MON[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}` : '');
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

export function maskPhones(text) {
  return String(text).replace(/(?<![\d])(?:\+?91[- ]?)?[6-9]\d{5}(\d{4})(?![\d])/g, 'XXXXXX$1');
}

/** The standard reply: ANSWER, GAPS, DATA. */
export function formatReply({ answer = [], gaps = [], data = null }) {
  const parts = ['ANSWER', ...answer.filter(Boolean).map((l) => `- ${l}`)];
  if (gaps.length) parts.push('', 'GAPS', ...[...new Set(gaps.filter(Boolean))].slice(0, 12).map((g) => `- ${g}`));
  if (data != null) parts.push('', 'DATA', JSON.stringify(data));
  return maskPhones(parts.join('\n'));
}

function resolveRange({ from, to, days = 7, maxDays = 92, today = istToday() }) {
  const end = to && to <= today ? to : today;
  const start = from || addDays(end, -(days - 1));
  if (start > end) throw new Error('from is after to');
  if (daysBetween(start, end) > maxDays) throw new Error(`Pick at most ${maxDays} days`);
  return { from: start, to: end };
}

const matchName = (list, q, get = (x) => x.name) => {
  const s = String(q || '').toLowerCase().trim();
  if (!s) return null;
  return list.find((x) => String(x.id || '').toLowerCase() === s) || list.find((x) => String(get(x) || '').toLowerCase().includes(s)) || null;
};

/** What AWS says about an item. No state means a service charge, not a machine that can be off. */
const stateOf = (status) => (!status ? 'service charge' : /^(running|available|active)$/i.test(status) ? 'running' : 'stopped');

export function registerTools(server, self, { env = process.env } = {}) {
  const usdInr = Number(env.USD_INR) || 88;
  const qs = (params) => {
    const p = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
    return p.length ? `?${new URLSearchParams(p.map(([k, v]) => [k, String(v)])).toString()}` : '';
  };
  const tool = (name, meta, fn) =>
    server.registerTool(name, meta, async (args) => {
      try {
        return { content: [{ type: 'text', text: formatReply(await fn(args || {})) }] };
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: formatReply({ answer: [`Failed: ${err.message || err}`], gaps: ['Try a shorter date range, or call health to check setup.'] }) }] };
      }
    });

  // ---- shared loaders ----------------------------------------------------------------------------------
  const series = (from, to, budgetMs = 120_000) => self.get(`/api/series${qs({ from, to, budgetMs })}`);
  const awsCosts = () => self.get('/api/costs');
  const awsProducts = (month) => self.get(`/api/products${qs({ month })}`);
  const pendingGap = (s) => (s.pending?.length ? [`${s.pending.length} day(s) still loading (${dd(s.pending[0])}…${dd(s.pending[s.pending.length - 1])}). Call again in a minute for the full range.`] : []);
  const seriesFor = (s, pick) => (s.days || []).map((d) => ({ date: d.date, value: pick(d) }));
  const totalsBy = (s, key) => {
    const out = {};
    for (const d of s.days || []) {
      if (key === 'client') for (const c of d.clients) out[c.name] = (out[c.name] || 0) + c.spendInr;
      else for (const [k, v] of Object.entries(d.services)) out[k] = (out[k] || 0) + v;
    }
    return out;
  };
  const awsDaily = (costs, from, to) => (costs.historicalDailySpend || costs.dailySpend || []).filter((d) => d.date >= from && d.date <= to);

  // ---- clients ------------------------------------------------------------------------------------------
  tool('client_burn', {
    title: 'Client spend snapshot',
    description: 'Spend per client (plus internal testing and unassigned) by service for a month, one day or a date range: fixed vs variable, minutes, cost per minute, Voiz billed vs Voiz cost, campaigns. Give month, date, or from+to. Nothing = this month so far.',
    inputSchema: { month: MONTH.optional(), date: DAY('One IST day').optional(), from: DAY('Range start (IST)').optional(), to: DAY('Range end, included (IST)').optional() },
  }, async ({ month, date, from, to }) => {
    const params = from ? { from, to: to || from } : date ? { date } : { month };
    const d = await self.get(`/api/clients${qs(params)}`);
    const label = from ? `${dd(from)} to ${dd(to || from)}` : date ? dd(date) : d.month;
    const clients = (d.buckets || []).map((b) => ({
      name: b.name, kind: b.kind, spendInr: r0(b.grossInr), fixedInr: r0(b.fixedInr), variableInr: r0(b.variableInr), minutes: r0(b.minutes),
      costPerMinInr: b.grossPerMinInr != null ? r2(b.grossPerMinInr) : null,
      voiz: b.revenueInr != null || b.voizCostInr != null ? { billedInr: r0(b.revenueInr), costInr: r0(b.voizCostInr), profitInr: r0(b.marginInr) } : null,
      services: (b.services || []).map((s) => ({ service: s.name || s.id, inr: r0(s.grossInr), minutes: r0(s.minutes) })),
      campaigns: (b.campaigns || []).slice(0, 12).map((c) => ({ name: c.name, source: c.source, agent: c.agent, period: c.period, dials: c.dials, answered: c.answered, minutes: r0(c.minutes), costInr: r0(c.costInr), billedInr: r0(c.billedInr) })),
      campaignCount: (b.campaigns || []).length,
    }));
    const ranked = [...clients].sort((a, b) => (b.spendInr || 0) - (a.spendInr || 0));
    return {
      answer: [
        `${label}: total ${inr(d.totals?.grossInr)}.`,
        ...ranked.map((c) => `${c.name} ${inr(c.spendInr)}${c.services.length ? ` (${c.services.slice().sort((a, b) => b.inr - a.inr).slice(0, 3).map((s) => `${s.service} ${inr(s.inr)}`).join(', ')})` : ''}.`),
      ],
      gaps: d.gaps || [],
      data: { period: d.period, from: d.from, to: d.to, month: d.month, clients, serviceTotals: (d.serviceTotals || []).map((s) => ({ service: s.name, inr: r0(s.grossInr) })) },
    };
  });

  tool('spend_by_day', {
    title: 'Spend day by day',
    description: 'Date-wise spend for any range (max 92 days): per client, per service, or one client split by service. Answers "how much on each day", "which day was highest", "which service used most". Default: last 7 days.',
    inputSchema: {
      from: DAY('Start (IST)').optional(), to: DAY('End, included (IST). Default today').optional(),
      group: z.enum(['client', 'service', 'client_service']).default('client').describe('client = one row per client per day; service = per service; client_service = one client split by service (needs client)'),
      client: z.string().optional().describe('Client name or id, for client_service'),
    },
  }, async ({ from, to, group = 'client', client }) => {
    const r = resolveRange({ from, to });
    const s = await series(r.from, r.to);
    const rows = [];
    let label = group;
    for (const d of s.days) {
      if (group === 'service') for (const [k, v] of Object.entries(d.services)) rows.push({ date: d.date, service: k, inr: r0(v) });
      else if (group === 'client_service') {
        const c = matchName(d.clients, client);
        if (!c) continue;
        label = c.name;
        for (const [k, v] of Object.entries(c.services)) rows.push({ date: d.date, service: k, inr: r0(v) });
      } else for (const c of d.clients) rows.push({ date: d.date, client: c.name, inr: r0(c.spendInr) });
    }
    const totals = group === 'client' ? totalsBy(s, 'client') : (() => { const o = {}; for (const x of rows) o[x.service] = (o[x.service] || 0) + x.inr; return o; })();
    const daily = {};
    for (const x of rows) daily[x.date] = (daily[x.date] || 0) + x.inr;
    const desc = describeSeries(Object.entries(daily).map(([date, value]) => ({ date, value })));
    if (group === 'client_service' && !rows.length) return { answer: [`No client matching "${client}". Clients: ${[...new Set((s.days[0]?.clients || []).map((c) => c.name))].join(', ')}.`], gaps: pendingGap(s) };
    return {
      answer: [
        `${dd(r.from)} to ${dd(r.to)}${group === 'client_service' ? `, ${label}` : ''}: ${inr(desc.total)} over ${desc.days} day(s), avg ${inr(desc.avgPerDay)}/day.`,
        `Biggest: ${Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${inr(v)}`).join(', ')}.`,
        desc.highest?.length ? `Highest day ${dd(desc.highest[0].date)} (${desc.highest[0].weekday}) ${inr(desc.highest[0].value)}. Lowest ${dd(desc.lowest[0].date)} ${inr(desc.lowest[0].value)}.` : null,
        desc.trend ? `Trend: ${desc.trend.direction}${desc.trend.changePerWeekPct != null ? ` (${pctText(desc.trend.changePerWeekPct)} per week)` : ''}.` : null,
      ],
      gaps: [...pendingGap(s), ...(s.gaps || [])],
      data: { from: r.from, to: r.to, group, rows, totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, r0(v)])), pending: s.pending },
    };
  });

  tool('client_report', {
    title: 'One client in depth',
    description: 'Everything about one client over a range: spend per day and per service, cost per minute, campaigns, change vs the previous equal period and what drove it, unusual days, trend and a 7-day forecast. Default: last 14 days.',
    inputSchema: { client: z.string().describe('Client name or id as shown by client_burn, or "internal"'), from: DAY('Start (IST)').optional(), to: DAY('End, included (IST)').optional() },
  }, async ({ client, from, to }) => {
    const r = resolveRange({ from, to, days: 14 });
    const n = daysBetween(r.from, r.to);
    const prevTo = addDays(r.from, -1);
    const prevFrom = addDays(prevTo, -(n - 1));
    const [cur, prev, burn] = await Promise.all([
      series(r.from, r.to, 90_000),
      series(prevFrom, prevTo, 90_000),
      self.get(`/api/clients${qs({ from: r.from, to: r.to })}`).catch(() => null),
    ]);
    const pick = (s) => s.days.map((d) => ({ date: d.date, c: matchName(d.clients, client) })).filter((x) => x.c);
    const curRows = pick(cur);
    if (!curRows.length) return { answer: [`No client matching "${client}".`], gaps: pendingGap(cur) };
    const name = curRows[0].c.name;
    const svc = (rows) => { const o = {}; for (const x of rows) for (const [k, v] of Object.entries(x.c.services)) o[k] = (o[k] || 0) + v; return o; };
    const cmp = compareMaps(svc(pick(prev)), svc(curRows), { labelA: 'previous', labelB: 'current' });
    const ser = curRows.map((x) => ({ date: x.date, value: x.c.spendInr }));
    const desc = describeSeries(ser);
    const odd = unusualDays(ser, 2.5);
    const fc = forecastSeries(ser.filter((p) => p.date < istToday()), { horizon: 7 });
    const b = burn ? matchName(burn.buckets || [], client) : null;
    const minutes = curRows.reduce((t, x) => t + (x.c.minutes || 0), 0);
    const drivers = cmp.rows.filter((x) => Math.abs(x.change) >= 1).slice(0, 3).map((x) => `${x.key} ${x.change > 0 ? '+' : ''}${inr(x.change)}`);
    return {
      answer: [
        `${name}, ${dd(r.from)} to ${dd(r.to)}: ${inr(desc.total)} (avg ${inr(desc.avgPerDay)}/day${minutes ? `, ${minutes.toLocaleString('en-IN')} min, ${inr(desc.total / minutes)}/min` : ''}).`,
        `Vs previous ${n} days: ${pctText(cmp.total.changePct)} (${inr(cmp.total.previous)} -> ${inr(cmp.total.current)}).${drivers.length ? ` Drivers: ${drivers.join(', ')}.` : ''}`,
        `Top services: ${Object.entries(svc(curRows)).sort((a, b2) => b2[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${inr(v)}`).join(', ')}.`,
        desc.highest?.length ? `Peak day ${dd(desc.highest[0].date)} ${inr(desc.highest[0].value)}; quietest ${dd(desc.lowest[0].date)} ${inr(desc.lowest[0].value)}. Trend ${desc.trend.direction}.` : null,
        odd.length ? `Unusual: ${odd.slice(0, 3).map((o) => `${dd(o.date)} ${inr(o.value)} (normal ~${inr(o.normal)})`).join('; ')}.` : null,
        fc.days?.length ? `Next 7 days estimate: ${inr(fc.next.likely)} (range ${inr(fc.next.low)}-${inr(fc.next.high)}).` : null,
        b?.voizCostInr != null ? `Voiz: billed ${inr(b.revenueInr)} vs Voiz cost ${inr(b.voizCostInr)}.` : null,
      ],
      gaps: [...pendingGap(cur), ...pendingGap(prev), ...(cur.gaps || []).slice(0, 6)],
      data: {
        client: name, from: r.from, to: r.to,
        daily: curRows.map((x) => ({ date: x.date, inr: r0(x.c.spendInr), minutes: x.c.minutes, ...Object.fromEntries(Object.entries(x.c.services).map(([k, v]) => [k, r0(v)])) })),
        vsPrevious: { from: prevFrom, to: prevTo, ...cmp },
        pattern: { weekdayAvg: desc.weekdayAvg, trend: desc.trend, unusual: odd },
        forecast7: fc,
        campaigns: (b?.campaigns || []).slice(0, 20).map((c) => ({ name: c.name, source: c.source, agent: c.agent, period: c.period, dials: c.dials, answered: c.answered, minutes: r0(c.minutes), costInr: r0(c.costInr), billedInr: r0(c.billedInr) })),
      },
    };
  });

  tool('compare_periods', {
    title: 'Compare two periods',
    description: 'What went up or down between two date ranges, and why: by client, by service, one client by service, by AWS service or by AWS product. Example: last week vs this week, Nov vs Dec.',
    inputSchema: {
      scope: z.enum(['clients', 'services', 'client_services', 'aws_services', 'aws_products']).describe('What to compare'),
      a_from: DAY('First period start'), a_to: DAY('First period end (included)'),
      b_from: DAY('Second period start'), b_to: DAY('Second period end (included)'),
      client: z.string().optional().describe('For client_services'),
    },
  }, async ({ scope, a_from, a_to, b_from, b_to, client }) => {
    let A = {};
    let B = {};
    let unit = '₹';
    const gaps = [];
    if (scope.startsWith('aws')) {
      unit = 'USD';
      if (scope === 'aws_services') {
        const c = await awsCosts();
        const fold = (from, to) => { const o = {}; for (const d of awsDaily(c, from, to)) for (const [k, v] of Object.entries(d.services || {})) o[k] = (o[k] || 0) + Number(v); return o; };
        A = fold(a_from, a_to); B = fold(b_from, b_to);
      } else {
        const p = await awsProducts();
        const fold = (from, to) => { const o = {}; for (const d of (p.historicalDailyProductSpend || []).filter((x) => x.date >= from && x.date <= to)) for (const [k, v] of Object.entries(d)) if (!['date', 'total'].includes(k) && typeof v === 'number') o[k] = (o[k] || 0) + v; return o; };
        A = fold(a_from, a_to); B = fold(b_from, b_to);
      }
      gaps.push('AWS days are UTC and AWS posts about a day late; the last day may be incomplete.');
    } else {
      const [sa, sb] = await Promise.all([series(a_from, a_to, 100_000), series(b_from, b_to, 100_000)]);
      gaps.push(...pendingGap(sa), ...pendingGap(sb));
      const fold = (s) => {
        const o = {};
        for (const d of s.days) {
          if (scope === 'clients') for (const c of d.clients) o[c.name] = (o[c.name] || 0) + c.spendInr;
          else if (scope === 'services') for (const [k, v] of Object.entries(d.services)) o[k] = (o[k] || 0) + v;
          else { const c = matchName(d.clients, client); if (c) for (const [k, v] of Object.entries(c.services)) o[k] = (o[k] || 0) + v; }
        }
        return o;
      };
      A = fold(sa); B = fold(sb);
    }
    const lenA = daysBetween(a_from, a_to);
    const lenB = daysBetween(b_from, b_to);
    const cmp = compareMaps(A, B, { labelA: 'first', labelB: 'second' });
    const fmt = (v) => (unit === 'USD' ? `${usd(v)} (${inr(v * usdInr)})` : inr(v));
    if (lenA !== lenB) gaps.push(`Periods differ in length (${lenA} vs ${lenB} days): per-day averages are ${fmt(cmp.total.first / lenA)} vs ${fmt(cmp.total.second / lenB)}.`);
    return {
      answer: [
        `${dd(a_from)}-${dd(a_to)}: ${fmt(cmp.total.first)}. ${dd(b_from)}-${dd(b_to)}: ${fmt(cmp.total.second)}. Change ${pctText(cmp.total.changePct)}.`,
        ...cmp.rows.slice(0, 5).map((x) => `${x.key}: ${fmt(x.first)} -> ${fmt(x.second)} (${pctText(x.changePct)}).`),
      ],
      gaps,
      data: { scope, unit, first: { from: a_from, to: a_to, days: lenA }, second: { from: b_from, to: b_to, days: lenB }, ...cmp },
    };
  });

  // ---- AWS ----------------------------------------------------------------------------------------------
  tool('aws_daily', {
    title: 'AWS cost by day',
    description: 'AWS cost for each day in a range (max 92 days, about 3 months of history), by AWS service, by product (Voiz, Kollect, LeadX, PYNG, Security, Extras) or as a total. USD with INR.',
    inputSchema: { from: DAY('Start (UTC day)').optional(), to: DAY('End, included').optional(), group: z.enum(['total', 'service', 'product']).default('service') },
  }, async ({ from, to, group = 'service' }) => {
    const r = resolveRange({ from, to, days: 14 });
    const rows = [];
    const totals = {};
    let daily = [];
    if (group === 'product') {
      const p = await awsProducts();
      daily = (p.historicalDailyProductSpend || []).filter((d) => d.date >= r.from && d.date <= r.to);
      for (const d of daily) for (const [k, v] of Object.entries(d)) if (!['date', 'total'].includes(k) && typeof v === 'number') { rows.push({ date: d.date, product: k, usd: r2(v) }); totals[k] = (totals[k] || 0) + v; }
    } else {
      const c = await awsCosts();
      daily = awsDaily(c, r.from, r.to);
      for (const d of daily) {
        if (group === 'total') { rows.push({ date: d.date, usd: r2(d.total) }); totals.AWS = (totals.AWS || 0) + Number(d.total || 0); }
        else for (const [k, v] of Object.entries(d.services || {})) if (Number(v) > 0.005) { rows.push({ date: d.date, service: k, usd: r2(v) }); totals[k] = (totals[k] || 0) + Number(v); }
      }
    }
    const perDay = {};
    for (const x of rows) perDay[x.date] = (perDay[x.date] || 0) + x.usd;
    const desc = describeSeries(Object.entries(perDay).map(([date, value]) => ({ date, value })));
    const total = Object.values(totals).reduce((t, v) => t + v, 0);
    return {
      answer: [
        `AWS ${dd(r.from)} to ${dd(r.to)}: ${usd(total)} (${inr(total * usdInr)}), avg ${usd(desc.avgPerDay)}/day.`,
        `Top: ${Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${usd(v)}`).join(', ')}.`,
        desc.highest?.length ? `Highest day ${dd(desc.highest[0].date)} ${usd(desc.highest[0].value)}; lowest ${dd(desc.lowest[0].date)} ${usd(desc.lowest[0].value)}. Trend ${desc.trend.direction}.` : null,
      ],
      gaps: ['AWS days are UTC (5:30 am to 5:30 am IST) and post about a day late.', ...(group === 'product' ? ['Product split is an estimate: each AWS service\'s real daily bill is split among the resources of that service.'] : [])],
      data: { from: r.from, to: r.to, group, usdInr, rows, totalsUsd: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, r2(v)])) },
    };
  });

  tool('aws_hourly', {
    title: 'AWS cost by hour',
    description: 'AWS cost per hour (last 14 days max) by service, with the busiest IST hours. Needs "hourly granularity" switched on in AWS Billing; if it is off, says so.',
    inputSchema: { from: DAY('Start (UTC day)').optional(), to: DAY('End, included').optional() },
  }, async ({ from, to }) => {
    const r = resolveRange({ from, to, days: 2, maxDays: 14 });
    const h = await self.get(`/api/aws/hourly${qs(r)}`);
    if (!h.hours?.length) return { answer: ['No hourly AWS data.'], gaps: [h.note || 'AWS returned no hours for this range.'] };
    const byDay = {};
    for (const x of h.hours) (byDay[x.hourIst.slice(0, 10)] ||= []).push({ hour: x.istHour, usd: x.totalUsd });
    const hod = hourOfDay(Object.values(byDay), 'usd');
    const top = [...h.hours].sort((a, b) => b.totalUsd - a.totalUsd).slice(0, 5);
    const total = h.hours.reduce((t, x) => t + x.totalUsd, 0);
    return {
      answer: [
        `AWS ${dd(r.from)}-${dd(r.to)}: ${usd(total)} over ${h.hours.length} hours.`,
        `Busiest IST hours: ${hod.busiest.join(', ')}. Quietest: ${hod.quietest.join(', ')}.`,
        `Top hours: ${top.map((x) => `${x.hourIst} ${usd(x.totalUsd)}`).join('; ')}.`,
      ],
      gaps: ['Hourly AWS data covers only the last 14 days.'],
      data: { from: r.from, to: r.to, hourOfDayUsd: hod.byHour, hours: h.hours.map((x) => ({ ist: x.hourIst, usd: x.totalUsd, top: Object.entries(x.services).sort((a, b) => b[1] - a[1]).slice(0, 3) })) },
    };
  });

  tool('aws_costs', {
    title: 'AWS month summary',
    description: 'AWS this month: total so far, daily average, previous day, monthly history, cost by AWS service, the last 31 days, and how much credits paid each month. USD with INR.',
    inputSchema: {},
  }, async () => {
    const [c, billing] = await Promise.all([awsCosts(), self.get('/api/billing').catch(() => null)]);
    const credits = (billing?.months || []).map((m) => ({ month: m.month, usageUsd: r2(m.grossUsageUsd), creditsUsd: r2(m.creditsAppliedUsd), cashUsd: r2(m.netBilledUsd) }));
    const now = credits.find((m) => m.month === String(c.periodStart || '').slice(0, 7));
    const last = (c.historicalDailySpend || c.dailySpend || []).slice(-31).map((d) => ({ date: d.date, usd: r2(d.total) }));
    const svc = (c.serviceBreakdown || []).slice(0, 15).map((s) => ({ service: s.service, usd: r2(s.cost) }));
    return {
      answer: [
        `AWS month to date ${usd(c.mtdTotal)} (${inr(c.mtdTotal * usdInr)}). Avg ${usd(c.dailyAverage)}/day. Previous day ${usd(c.previousDaySpend)}.`,
        `Top services: ${svc.slice(0, 5).map((s) => `${s.service} ${usd(s.usd)}`).join(', ')}.`,
        now ? `Credits paid ${usd(now.creditsUsd)} of this month; cash due ${usd(now.cashUsd)}.` : null,
      ],
      gaps: ['Amounts are before credits unless marked. AWS days are UTC.', 'Credits left and their expiry are only visible in the AWS payer account.', ...(billing ? [] : ['Credits could not be read.'])],
      data: { periodStart: c.periodStart, periodEnd: c.periodEnd, mtdUsd: r2(c.mtdTotal), usdInr, services: svc, monthly: c.monthlyHistory, credits, last31Days: last },
    };
  });

  tool('aws_products', {
    title: 'AWS cost by product',
    description: 'AWS split across products (Voiz, Kollect, LeadX, PYNG, shared Security, Extras) with AWS services and resource counts per product, every cost not mapped to a product with whether it is running, plus the last 31 days per product. Optional month YYYY-MM.',
    inputSchema: { month: MONTH.optional() },
  }, async ({ month }) => {
    const p = await awsProducts(month);
    const products = (p.products || []).map((x) => ({ product: x.id, mtdUsd: r2(x.mtdSpend), sharePct: x.sharePercent, runRateUsdMonth: r2(x.estimatedMonthlyRunRate), resources: x.totalResources, running: x.runningCount, services: (x.services || []).slice(0, 8).map((s) => ({ service: s.service || s.name, usd: r2(s.mtdCost) })) }));
    const unmapped = (p.leftovers || []).map((x) => ({ item: x.name, service: x.service, usd: r2(x.usd), state: stateOf(x.status), chargedTo: x.clientName || 'Internal' }));
    return {
      answer: products.sort((a, b) => b.mtdUsd - a.mtdUsd).map((x) => `${x.product}: ${usd(x.mtdUsd)} (${x.sharePct}%), ${x.resources} resources, ${x.running} running.`)
        .concat(unmapped.length ? [`Not mapped to a product (this is Extras): ${unmapped.slice(0, 6).map((x) => `${x.item} ${usd(x.usd)} (${x.state})`).join(', ')}.`] : []),
      gaps: ['Product split is an estimate: each AWS service\'s real bill is split among the resources of that service. Costs with no product land in Extras, listed in "unmapped".', 'Security is shared by the whole account and divided equally between the clients.', '"Running" means switched on in AWS, not that someone is using it.'],
      data: { month: p.month || month || 'current', usdInr, products, unmapped, last31Days: (p.historicalDailyProductSpend || []).slice(-31) },
    };
  });

  tool('resources', {
    title: 'AWS resources',
    description: 'AWS inventory: servers, databases, containers, load balancers, disks, Bedrock and more, filtered by product, service or status, with estimated monthly cost. Answers "what is running", "most expensive resources".',
    inputSchema: {
      product: z.string().optional().describe('Voiz, Kollect, LeadX, PYNG or Extras'),
      service: z.string().optional().describe('e.g. ec2, rds, ecs, elb, nat, ebs, lambda, s3, bedrock'),
      status: z.string().optional().describe('e.g. running, stopped, active'),
    },
  }, async ({ product, service, status }) => {
    const d = await self.get('/api/resources');
    let list = d.resources || [];
    if (product) list = list.filter((r) => String(r.product || 'Extras').toLowerCase() === product.toLowerCase());
    if (service) list = list.filter((r) => String(r.service).toLowerCase() === service.toLowerCase());
    if (status) list = list.filter((r) => String(r.status).toLowerCase() === status.toLowerCase());
    const by = (k) => { const o = {}; for (const r of list) { const key = r[k] || 'Extras'; o[key] ||= { count: 0, usdMonth: 0 }; o[key].count += 1; o[key].usdMonth = r2(o[key].usdMonth + Number(r.estimatedMonthlyUsd || 0)); } return o; };
    const top = [...list].sort((a, b) => Number(b.estimatedMonthlyUsd || 0) - Number(a.estimatedMonthlyUsd || 0)).slice(0, 25);
    const total = list.reduce((t, r) => t + Number(r.estimatedMonthlyUsd || 0), 0);
    return {
      answer: [
        `${list.length} resources, about ${usd(total)}/month (${inr(total * usdInr)}) at current run-rate.`,
        `By product: ${Object.entries(by('product')).map(([k, v]) => `${k} ${v.count} (${usd(v.usdMonth)})`).join(', ')}.`,
        `Most expensive: ${top.slice(0, 5).map((r) => `${r.name || r.id} ${usd(r.estimatedMonthlyUsd)}`).join(', ')}.`,
      ],
      gaps: ['Monthly cost per resource is estimated from list prices, not the bill.'],
      data: { byService: by('service'), byProduct: by('product'), byStatus: by('status'), top: top.map((r) => ({ name: r.name || r.id, service: r.service, type: r.type, status: r.status, product: r.product, region: r.region, usdMonth: r2(r.estimatedMonthlyUsd) })) },
    };
  });

  // ---- patterns, forecast, optimizer ----------------------------------------------------------------------
  tool('usage_patterns', {
    title: 'Busiest days, hours and unusual spend',
    description: 'When resources are used most and least: best and worst days, weekday pattern, unusual days, busiest hours of the day for calls (Sarvam, Vobiz) and AWS (if hourly is on), peak simultaneous calls. Default: last 14 days.',
    inputSchema: { from: DAY('Start (IST)').optional(), to: DAY('End, included').optional() },
  }, async ({ from, to }) => {
    const r = resolveRange({ from, to, days: 14 });
    const vobizFrom = daysBetween(r.from, r.to) > 31 ? addDays(r.to, -30) : r.from;
    const [s, sar, vob] = await Promise.all([
      series(r.from, r.to, 100_000),
      self.get(`/api/sarvam/days${qs(r)}`).catch(() => null),
      self.get(`/api/vobiz/calls${qs({ from: vobizFrom, to: r.to, budgetMs: 90_000 })}`).catch(() => null),
    ]);
    const total = seriesFor(s, (d) => d.totalInr);
    const desc = describeSeries(total);
    const odd = unusualDays(total, 2.5);
    const sarHours = hourOfDay((sar?.agents || []).flatMap((a) => a.days.map((d) => d.hours)), 'attempts');
    const sarConn = hourOfDay((sar?.agents || []).flatMap((a) => a.days.map((d) => d.hours)), 'connected');
    const vobHours = hourOfDay((vob?.days || []).map((d) => d.hours), 'calls');
    const vobCost = hourOfDay((vob?.days || []).map((d) => d.hours), 'costInr');
    const peak = (vob?.days || []).reduce((m, d) => (d.peakConcurrent > (m?.peakConcurrent || 0) ? d : m), null);
    const connectRateByHour = sarHours.byHour.map((h, i) => ({ hour: h.hour, attempts: h.value, connected: sarConn.byHour[i].value, connectPct: h.value ? r2((sarConn.byHour[i].value / h.value) * 100) : null }));
    const bestConnect = connectRateByHour.filter((h) => h.attempts >= 50).sort((a, b) => b.connectPct - a.connectPct).slice(0, 3);
    return {
      answer: [
        desc.days ? `${dd(r.from)}-${dd(r.to)}: avg ${inr(desc.avgPerDay)}/day. Highest ${dd(desc.highest[0].date)} (${desc.highest[0].weekday}) ${inr(desc.highest[0].value)}. Lowest ${dd(desc.lowest[0].date)} ${inr(desc.lowest[0].value)}.` : 'No daily spend loaded yet.',
        desc.weekdayAvg?.length ? `Busiest weekday: ${[...desc.weekdayAvg].sort((a, b) => b.avg - a.avg)[0].weekday}; quietest: ${[...desc.weekdayAvg].sort((a, b) => a.avg - b.avg)[0].weekday}. Trend ${desc.trend.direction}${desc.trend.changePerWeekPct != null ? ` (${pctText(desc.trend.changePerWeekPct)}/week)` : ''}.` : null,
        sarHours.busiest.length ? `Sarvam calls peak at ${sarHours.busiest.join(', ')} IST. Best connect hours: ${bestConnect.map((h) => `${h.hour} ${h.connectPct}%`).join(', ') || 'n/a'}.` : null,
        vobHours.busiest.length ? `Vobiz calls peak at ${vobHours.busiest.join(', ')}; costliest hours ${vobCost.busiest.join(', ')}.` : null,
        peak ? `Most calls at once: ${peak.peakConcurrent} on ${dd(peak.date)}.` : null,
        odd.length ? `Unusual days: ${odd.slice(0, 4).map((o) => `${dd(o.date)} ${inr(o.value)} (normal ~${inr(o.normal)})`).join('; ')}.` : 'No unusual days.',
      ],
      gaps: [...pendingGap(s), ...(vob?.pending?.length ? [`Vobiz call detail still loading for ${vob.pending.length} day(s).`] : []), ...(sar?.agents || []).filter((a) => a.missingDays.length).map((a) => `Sarvam ${a.agent}: ${a.missingDays.length} day(s) not loaded.`), 'Hours are IST.'],
      data: { from: r.from, to: r.to, daily: total, weekdayAvg: desc.weekdayAvg, unusual: odd, sarvamByHour: connectRateByHour, vobizByHour: vobHours.byHour.map((h, i) => ({ ...h, costInr: vobCost.byHour[i].value })), vobizPeakByDay: (vob?.days || []).map((d) => ({ date: d.date, peakConcurrent: d.peakConcurrent, calls: d.calls })) },
    };
  });

  tool('forecast', {
    title: 'Forecast spend',
    description: 'Forecast spend for the next days and the month end, with a low-likely-high range: total, one client, one service, AWS total, one AWS service or one AWS product. Method is weekday-aware and stated in the reply.',
    inputSchema: {
      target: z.enum(['total', 'client', 'service', 'aws', 'aws_service', 'aws_product']).default('total'),
      name: z.string().optional().describe('Client, service, AWS service or product name (when target needs one)'),
      horizon_days: z.number().int().min(1).max(60).default(14),
    },
  }, async ({ target = 'total', name, horizon_days = 14 }) => {
    const today = istToday();
    const histTo = addDays(today, -1);
    const histFrom = addDays(histTo, -27);
    const month = today.slice(0, 7);
    let hist = [];
    let unit = '₹';
    let label = target;
    const gaps = [];
    if (target.startsWith('aws')) {
      unit = 'USD';
      if (target === 'aws_product') {
        const p = await awsProducts();
        const key = Object.keys((p.historicalDailyProductSpend || [])[0] || {}).find((k) => !['date', 'total'].includes(k) && k.toLowerCase() === String(name || '').toLowerCase());
        if (!key) return { answer: [`Name a product: ${Object.keys((p.historicalDailyProductSpend || [])[0] || {}).filter((k) => !['date', 'total'].includes(k)).join(', ')}.`] };
        label = `AWS ${key}`;
        hist = (p.historicalDailyProductSpend || []).map((d) => ({ date: d.date, value: Number(d[key] || 0) }));
      } else {
        const c = await awsCosts();
        const days = c.historicalDailySpend || c.dailySpend || [];
        if (target === 'aws_service') {
          const key = Object.keys(days.at(-2)?.services || {}).find((k) => k.toLowerCase().includes(String(name || '').toLowerCase()));
          if (!key) return { answer: ['Name an AWS service, e.g. Bedrock, EC2, RDS.'] };
          label = key;
          hist = days.map((d) => ({ date: d.date, value: Number(d.services?.[key] || 0) }));
        } else { label = 'AWS total'; hist = days.map((d) => ({ date: d.date, value: Number(d.total || 0) })); }
      }
      hist = hist.filter((p) => p.date < addDays(today, -1)); // AWS: drop the last, incomplete day
      gaps.push('AWS days are UTC; the latest day is left out because AWS posts it late.');
    } else {
      const s = await series(histFrom, histTo, 150_000);
      gaps.push(...pendingGap(s));
      if (target === 'client') {
        const first = s.days.find((d) => matchName(d.clients, name));
        if (!first) return { answer: [`No client matching "${name}".`], gaps };
        label = matchName(first.clients, name).name;
        hist = seriesFor(s, (d) => matchName(d.clients, name)?.spendInr || 0);
      } else if (target === 'service') {
        const key = Object.keys(totalsBy(s, 'service')).find((k) => k.toLowerCase().includes(String(name || '').toLowerCase()));
        if (!key) return { answer: [`Name a service: ${Object.keys(totalsBy(s, 'service')).join(', ')}.`], gaps };
        label = key;
        hist = seriesFor(s, (d) => d.services[key] || 0);
      } else { label = 'All spend'; hist = seriesFor(s, (d) => d.totalInr); }
    }
    const mtd = hist.filter((p) => p.date.startsWith(month)).reduce((t, p) => t + p.value, 0);
    const fc = forecastSeries(hist, { horizon: horizon_days, monthEnd: { month, actualToDate: mtd } });
    const fmt = (v) => (unit === 'USD' ? `${usd(v)} (${inr(v * usdInr)})` : inr(v));
    return {
      answer: [
        `${label}, next ${horizon_days} days: ${fmt(fc.next?.likely)} likely (range ${fmt(fc.next?.low)}-${fmt(fc.next?.high)}).`,
        fc.monthEnd ? `Month end (${fc.monthEnd.month}): ${fmt(fc.monthEnd.likely)} likely (${fmt(fc.monthEnd.low)}-${fmt(fc.monthEnd.high)}); ${fmt(fc.monthEnd.actualToDate)} spent so far.` : null,
        `Method: ${fc.method}, from ${fc.basedOnDays} days of history. Estimate, not a commitment.`,
      ],
      gaps,
      data: { target, name: label, unit, history: hist.slice(-28).map((p) => ({ date: p.date, value: r2(p.value) })), forecast: fc },
    };
  });

  tool('cost_optimizer', {
    title: 'Cost optimizer',
    description: 'Where we spend most and least, and what to cut: idle or non-production AWS running 24x7, unattached disks, stopped databases, AWS right-sizing and Savings Plans advice, Vobiz numbers with no calls, rented Vobiz channels never used, Sarvam minutes billed on 0-second connects and weakest agents. Ranked by ₹/month saving (estimates).',
    inputSchema: { days: z.number().int().min(7).max(31).default(14).describe('How many recent days of call data to check') },
  }, async ({ days = 14 }) => {
    const to = addDays(istToday(), -1);
    const from = addDays(to, -(days - 1));
    const [res, nums, calls, sar, burn, advice] = await Promise.all([
      self.get('/api/resources').catch(() => ({ resources: [] })),
      self.get('/api/vobiz/numbers').catch(() => null),
      self.get(`/api/vobiz/calls${qs({ from, to, budgetMs: 120_000 })}`).catch(() => null),
      self.get(`/api/sarvam/days${qs({ from, to })}`).catch(() => null),
      self.get('/api/clients').catch(() => null),
      self.get('/api/aws/advice').catch(() => null),
    ]);
    const spendByService = Object.fromEntries((burn?.serviceTotals || []).map((s) => [s.name, Number(s.grossInr || 0)]));
    const out = optimizerFindings({ usdInr, resources: res.resources || [], vobizNumbers: nums, vobizCallDays: calls?.days || [], sarvamAgents: (sar?.agents || []).map((a) => ({ ...a })), spendByService, awsAdvice: advice, windowDays: days });
    const top = out.findings.filter((f) => f.savingInrMonth > 0).slice(0, 6);
    return {
      answer: [
        `Possible saving about ${inr(out.potentialSavingInrMonth)}/month (estimate) from ${out.findings.filter((f) => f.savingInrMonth > 0).length} items.`,
        ...top.map((f) => `${f.area} · ${f.check}: ${f.item}. ${f.action}. ~${inr(f.savingInrMonth)}/month.`),
        out.biggestSpends ? `Biggest spends this month: ${out.biggestSpends}.` : null,
      ],
      gaps: [
        ...(advice?.notes || []),
        ...(calls?.pending?.length ? [`Vobiz call detail still loading for ${calls.pending.length} day(s): number and channel checks use ${calls.days?.length || 0} days.`] : []),
        'Savings are estimates from list prices and recent use. Releasing numbers or changing commitments: FOR FOUNDER REVIEW.',
      ],
      data: { window: { from, to, days }, findings: out.findings, sarvamAgents: (sar?.agents || []).map((a) => ({ agent: a.agent, days: a.days.length })) },
    };
  });

  tool('chart', {
    title: 'Chart',
    description: 'Returns a Vega-Lite chart spec (with the data inside) for: spend by day per client or per service, one client by service, AWS by day per service or product, hour-of-day calls, or a forecast. Draw it as a chart (e.g. an artifact).',
    inputSchema: {
      what: z.enum(['client_spend_by_day', 'service_spend_by_day', 'client_by_service', 'aws_by_service', 'aws_by_product', 'calls_by_hour', 'forecast_total']),
      from: DAY('Start').optional(), to: DAY('End, included').optional(),
      client: z.string().optional(),
      type: z.enum(['line', 'bar', 'stacked', 'area']).default('line'),
    },
  }, async ({ what, from, to, client, type = 'line' }) => {
    const r = resolveRange({ from, to, days: 14 });
    let rows = [];
    let title = '';
    let color = null;
    let yTitle = '₹';
    let x = 'date';
    let gaps = [];
    if (['client_spend_by_day', 'service_spend_by_day', 'client_by_service'].includes(what)) {
      const s = await series(r.from, r.to);
      gaps = pendingGap(s);
      for (const d of s.days) {
        if (what === 'client_spend_by_day') for (const c of d.clients) rows.push({ date: d.date, value: r0(c.spendInr), series: c.name });
        else if (what === 'service_spend_by_day') for (const [k, v] of Object.entries(d.services)) rows.push({ date: d.date, value: r0(v), series: k });
        else { const c = matchName(d.clients, client); if (c) for (const [k, v] of Object.entries(c.services)) rows.push({ date: d.date, value: r0(v), series: k }); }
      }
      color = 'series';
      title = what === 'client_by_service' ? `${client} by service` : what === 'client_spend_by_day' ? 'Spend per client per day' : 'Spend per service per day';
    } else if (what === 'aws_by_service' || what === 'aws_by_product') {
      yTitle = 'USD';
      color = 'series';
      if (what === 'aws_by_product') {
        const p = await awsProducts();
        for (const d of (p.historicalDailyProductSpend || []).filter((q) => q.date >= r.from && q.date <= r.to)) for (const [k, v] of Object.entries(d)) if (!['date', 'total'].includes(k) && typeof v === 'number') rows.push({ date: d.date, value: r2(v), series: k });
        title = 'AWS per product per day (USD)';
      } else {
        const c = await awsCosts();
        for (const d of awsDaily(c, r.from, r.to)) for (const [k, v] of Object.entries(d.services || {})) if (Number(v) > 0.05) rows.push({ date: d.date, value: r2(v), series: k });
        title = 'AWS per service per day (USD)';
      }
      gaps = ['AWS days are UTC.'];
    } else if (what === 'calls_by_hour') {
      const sar = await self.get(`/api/sarvam/days${qs(r)}`);
      const att = hourOfDay((sar.agents || []).flatMap((a) => a.days.map((d) => d.hours)), 'attempts');
      const con = hourOfDay((sar.agents || []).flatMap((a) => a.days.map((d) => d.hours)), 'connected');
      rows = att.byHour.flatMap((h, i) => [{ hour: h.hour, value: h.value, series: 'attempts' }, { hour: h.hour, value: con.byHour[i].value, series: 'connected' }]);
      x = 'hour'; color = 'series'; yTitle = 'calls'; title = 'Sarvam calls by hour of day (IST)';
      if (type === 'line') type = 'bar';
    } else {
      const s = await series(addDays(istToday(), -28), addDays(istToday(), -1), 150_000);
      gaps = pendingGap(s);
      const hist = seriesFor(s, (d) => d.totalInr);
      const fc = forecastSeries(hist, { horizon: 14 });
      rows = [...hist.map((p) => ({ date: p.date, value: r0(p.value), series: 'actual' })), ...fc.days.flatMap((d) => [{ date: d.date, value: r0(d.likely), series: 'forecast' }, { date: d.date, value: r0(d.low), series: 'low' }, { date: d.date, value: r0(d.high), series: 'high' }])];
      color = 'series'; title = 'All spend: last 28 days and 14-day forecast';
    }
    const spec = chartSpec({ title, rows, x, color, type, yTitle });
    return { answer: [`${title}: ${rows.length} points. Draw the Vega-Lite spec in DATA as a chart.`], gaps, data: spec };
  });

  // ---- services --------------------------------------------------------------------------------------------
  tool('services_spend', {
    title: 'Spend by service',
    description: 'Month-to-date spend for each company service (Sarvam, Vobiz, Voiz, ElevenLabs, Interakt, Supabase, Airtel...) with today / 7-day / month periods and balances. INR.',
    inputSchema: {},
  }, async () => {
    const d = await self.get('/api/vendors');
    const vendors = (d.vendors || []).map((v) => ({ id: v.id, name: v.name, status: v.status, spendInr: r0(v.spendInr), basis: v.spendBasis, periods: v.periods, balance: v.balance, error: v.error }));
    return {
      answer: [`Services this month: ${inr(d.totals?.spendInr)}.`, ...vendors.filter((v) => v.spendInr).sort((a, b) => b.spendInr - a.spendInr).map((v) => `${v.name} ${inr(v.spendInr)}.`)],
      gaps: vendors.filter((v) => v.status !== 'ok').map((v) => `${v.name}: ${v.status}${v.error ? ` (${String(v.error).slice(0, 80)})` : ''}.`),
      data: { vendors },
    };
  });

  tool('service_detail', {
    title: 'One service in detail',
    description: 'Detail for one service by id, e.g. "vobiz" (ledger, numbers, rentals) or "sarvam-voice" (agents, campaigns, 30-day timeline).',
    inputSchema: { id: z.string().regex(/^[a-z0-9-]+$/).describe('Service id, e.g. vobiz, sarvam-voice, elevenlabs') },
  }, async ({ id }) => {
    const d = await self.get(`/api/vendors/${encodeURIComponent(id)}/detail`);
    return { answer: [`${d.name || id} detail loaded.`], data: d };
  });

  tool('health', {
    title: 'CloudPulse status',
    description: 'Whether AWS works, live vs demo mode, storage, and which services and settings are missing.',
    inputSchema: {},
  }, async () => {
    const h = await self.get('/api/health');
    return {
      answer: [`Mode ${h.demoMode ? 'demo' : 'live'}. AWS ${h.credentials?.detected ? `connected (account …${String(h.credentials.accountId || '').slice(-4)})` : 'not connected'}. Storage ${h.setup?.storage}.`],
      gaps: h.setup?.missing || [],
      data: { configured: h.setup?.configured, regions: h.defaultRegions },
    };
  });
}

export { pct };

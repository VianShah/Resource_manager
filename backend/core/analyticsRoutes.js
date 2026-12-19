import { awsHourly, awsAdvice, awsDrill, explainAwsError } from './awsExtras.js';
import { vobizCallsDay, vobizNumbersList } from '../vendors/vobiz.js';
import { daysInRange, parseAgentLabels, agentLabel, billedUnits, ratePerMinute, istDay } from '../vendors/sarvamvoice.js';

/**
 * Read-only data routes behind the MCP analytics tools:
 *   GET /api/series?from&to          spend per IST day, per client and per service (from cached day views)
 *   GET /api/sarvam/days?from&to     Sarvam per agent per day (counts, billed minutes, hours) from stored roll-ups
 *   GET /api/vobiz/calls?from&to     Vobiz per day: hours, numbers (last 4 digits), peak simultaneous calls
 *   GET /api/vobiz/numbers           rented numbers, fees, rented channels
 *   GET /api/aws/hourly?from&to      AWS cost per hour (needs hourly granularity switched on in AWS)
 *   GET /api/aws/advice              AWS right-sizing, Savings Plans, Compute Optimizer
 * Slow sources run under a time budget and say which days are still pending, so a request never times out.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function range(req, { maxDays = 92, defaultDays = 7, today }) {
  const to = ISO.test(String(req.query.to || '')) ? String(req.query.to) : today;
  const from = ISO.test(String(req.query.from || '')) ? String(req.query.from) : addDays(to, -(defaultDays - 1));
  if (from > to) throw Object.assign(new Error('from is after to'), { statusCode: 400 });
  if (to > today) throw Object.assign(new Error('to is in the future'), { statusCode: 400 });
  const days = daysInRange(from, to);
  if (days.length > maxDays) throw Object.assign(new Error(`Pick at most ${maxDays} days`), { statusCode: 400 });
  return { from, to, days };
}

/** Run fn over items, `limit` at a time, until the time budget runs out. Returns results and the items not done. */
async function withBudget(items, limit, budgetMs, fn) {
  const started = Date.now();
  const done = new Map();
  const pending = [];
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const item = items[i++];
      if (Date.now() - started > budgetMs) {
        pending.push(item);
        continue;
      }
      try {
        done.set(item, await fn(item));
      } catch (err) {
        done.set(item, { error: String(err.message || err).slice(0, 200) });
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return { done, pending: pending.sort() };
}

/** A saved day view is final once it was made 2+ IST days after that day (late Sarvam calls and AWS's one-day lag are in). */
// Gaps that mean a source failed for a while (outage, expired sign-in, rate limit, day not loaded yet),
// as opposed to permanent ones (a client not mapped, a vendor not connected).
export const TEMPORARY_GAP = /Voiz platform:|could not be read|not connected, failed|not connected or failed|HTTP 5\d\d|sign-in has expired|rate limit|not fully loaded|is not loaded for|Redis is not connected/i;

/**
 * A saved day view is final once it was made 2+ IST days after that day (late Sarvam calls and AWS's
 * one-day lag are in) AND no source had a temporary failure. A view saved during an outage is rebuilt,
 * at most once an hour, and only for 14 days after the day (older data cannot be re-fetched anyway).
 */
export function isFinal(snap, day, nowMs = Date.now()) {
  if (!snap?.savedAt || istDay(new Date(snap.savedAt)) < addDays(day, 2)) return false;
  const failed = (snap.data?.gaps || []).some((g) => TEMPORARY_GAP.test(g));
  if (!failed) return true;
  const tooOld = istDay(new Date(nowMs)) > addDays(day, 14);
  const triedRecently = nowMs - Date.parse(snap.savedAt) < 3_600_000;
  return tooOld || triedRecently;
}

function dayRow(day, data, final) {
  const services = {};
  const clients = (data.buckets || []).map((b) => {
    const svc = {};
    for (const s of b.services || []) {
      const name = s.name || s.id;
      svc[name] = Math.round((s.grossInr || 0) * 100) / 100;
      services[name] = Math.round(((services[name] || 0) + (s.grossInr || 0)) * 100) / 100;
    }
    return { id: b.id, name: b.name, kind: b.kind, spendInr: Math.round((b.grossInr || 0) * 100) / 100, fixedInr: Math.round(b.fixedInr || 0), variableInr: Math.round(b.variableInr || 0), minutes: Math.round(b.minutes || 0), services: svc };
  });
  return { date: day, final, totalInr: Math.round((data.totals?.grossInr || 0) * 100) / 100, clients, services, gaps: data.gaps || [] };
}

export function mountAnalytics(app, { self, snapshotStore, vendorRegistry, now = () => new Date() }) {
  const today = () => istDay(now());
  const cache = new Map();
  const cached = async (key, ttlMs, fn) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    const data = await fn();
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  const budget = (req, def) => Math.min(270_000, Math.max(5_000, Number(req.query.budgetMs) || def));

  app.get('/api/series', async (req, res, next) => {
    try {
      const { from, to, days } = range(req, { today: today() });
      const { done, pending } = await withBudget(days, 3, budget(req, 180_000), async (day) => {
        const snap = await snapshotStore.read(`clients-day-${day}`);
        if (isFinal(snap, day)) return dayRow(day, snap.data, true);
        const data = await self.get(`/api/clients?date=${day}`); // computes and saves the day view
        return dayRow(day, data, day < addDays(today(), -1));
      });
      const rows = days.filter((d) => done.has(d)).map((d) => done.get(d));
      const gapCounts = {};
      for (const r of rows) for (const g of r.gaps || []) { const k = g.replace(/₹[\d,.]+/g, '₹…'); gapCounts[k] = (gapCounts[k] || 0) + 1; }
      res.json({
        from, to,
        days: rows.map(({ gaps, ...r }) => r),
        pending,
        gaps: Object.entries(gapCounts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([g, n]) => `${g} (${n} day${n === 1 ? '' : 's'})`),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/sarvam/days', async (req, res, next) => {
    try {
      const { from, to, days } = range(req, { today: today(), defaultDays: 30 });
      const env = vendorRegistry.env;
      const rate = ratePerMinute(env).inr;
      const labels = parseAgentLabels(env.SARVAM_AGENT_LABELS);
      const appIds = String(env.SARVAM_APP_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
      const agents = [];
      for (const appId of appIds) {
        const stored = await vendorRegistry.store.getDaily('sarvam-voice', appId);
        const rows = days.filter((d) => stored[d]).map((d) => {
          const a = stored[d];
          const units = billedUnits(a);
          return {
            date: d, attempts: a.attempts || 0, connected: a.connected || 0, answered: a.answered || 0,
            talkMin: Math.round((a.seconds || 0) / 60), billedMin: units, costInr: Math.round(units * rate * 100) / 100,
            zeroSecondConnects: Math.max(0, (a.connected || 0) - (a.answered || 0)),
            outsideWindow: a.outboundOutsideWindow || 0,
            hours: (a.hourly || []).map((h) => ({ hour: h.hour, attempts: h.attempts, connected: h.connected, billedMin: h.units ?? null })),
            campaigns: Object.keys(a.campaigns || {}).length,
          };
        });
        agents.push({ agent: agentLabel(appId, labels), days: rows, missingDays: days.filter((d) => !stored[d]) });
      }
      res.json({ from, to, rateInr: rate, agents });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/vobiz/calls', async (req, res, next) => {
    try {
      const { from, to, days } = range(req, { today: today(), defaultDays: 7, maxDays: 31 });
      const env = vendorRegistry.env;
      if (!env.VOBIZ_AUTH_ID) return res.json({ from, to, days: [], pending: [], note: 'Vobiz is not configured.' });
      const t = today();
      const { done, pending } = await withBudget(days, 2, budget(req, 150_000), (day) =>
        vobizCallsDay({ env, fetch: vendorRegistry.fetch, store: vendorRegistry.store, day, today: t })
      );
      res.json({ from, to, days: days.filter((d) => done.has(d)).map((d) => ({ date: d, ...done.get(d) })), pending });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/vobiz/numbers', async (_req, res, next) => {
    try {
      const env = vendorRegistry.env;
      if (!env.VOBIZ_AUTH_ID) return res.json({ numbers: [], note: 'Vobiz is not configured.' });
      res.json(await cached('vobiz-numbers', 30 * 60_000, () => vobizNumbersList({ env, fetch: vendorRegistry.fetch, today: today() })));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/aws/hourly', async (req, res, next) => {
    try {
      const { from, to } = range(req, { today: today(), defaultDays: 2, maxDays: 14 });
      try {
        const rows = await cached(`aws-hourly:${from}:${to}`, 30 * 60_000, () => awsHourly({ from, to }));
        res.json({ from, to, timezone: 'Hours are UTC in hourUtc; hourIst is the same hour in IST', hours: rows });
      } catch (err) {
        res.json({ from, to, hours: [], note: explainAwsError(err, 'AWS hourly cost') });
      }
    } catch (err) {
      next(err);
    }
  });

  // Consumption of one AWS service or one resource by day or hour: GET /api/aws/drill?service=bedrock[&resource=<id>&name=<name>][&granularity=HOURLY&from&to]
  app.get('/api/aws/drill', async (req, res, next) => {
    try {
      const gran = String(req.query.granularity || 'DAILY').toUpperCase() === 'HOURLY' ? 'HOURLY' : 'DAILY';
      const resource = req.query.resource || req.query.name ? { id: String(req.query.resource || ''), name: String(req.query.name || '') } : null;
      const { from, to } = range(req, { today: today(), defaultDays: gran === 'HOURLY' ? 2 : 14, maxDays: gran === 'HOURLY' || resource ? 14 : 92 });
      const service = String(req.query.service || '').slice(0, 60);
      const serviceName = req.query.serviceName ? String(req.query.serviceName).slice(0, 80) : null;
      if (!service && !serviceName) return res.status(400).json({ error: 'service is required' });
      const key = `aws-drill:${service}:${serviceName}:${resource?.id}:${gran}:${from}:${to}`;
      const out = await cached(key, 20 * 60_000, () => awsDrill({ service, serviceName, resource, from, to, granularity: gran }));
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/aws/advice', async (_req, res, next) => {
    try {
      res.json(await cached('aws-advice', 6 * 3600_000, () => awsAdvice({ region: (process.env.AWS_REGIONS || process.env.AWS_REGION || 'ap-south-1').split(',')[0].trim() })));
    } catch (err) {
      next(err);
    }
  });
}

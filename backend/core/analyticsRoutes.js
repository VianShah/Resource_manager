import { awsHourly, awsAdvice, awsDrill, explainAwsError } from './awsExtras.js';
import { AWS_SPLIT_RULE } from './clientBurn.js';
import { kollectConfigured, kollectQuery, kollectTenant } from './kollectCost.js';
import { costToCollect, readCapture, readKollect } from './costToCollect.js';
import { loadClientConfig } from './clientConfig.js';
import { vobizCallsDay, vobizNumbersList } from '../vendors/vobiz.js';
import { daysInRange, parseAgentLabels, agentLabel, billedUnits, SARVAM_COST_RULE, ratePerMinute, istDay } from '../vendors/sarvamvoice.js';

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

/**
 * True when a saved day view priced Sarvam, or split AWS between clients, under an older rule and can be rebuilt. Sarvam's daily figures are kept for
 * 30 days, so an older view is left alone: rebuilding it would lose Sarvam altogether.
 */
export function needsReprice(snap, day, nowMs = Date.now()) {
  return (usedOldSarvamRule(snap?.data) || usedOldAwsSplit(snap?.data)) && day > addDays(istDay(new Date(nowMs)), -30);
}
const usedOldAwsSplit = (data) =>
  data?.awsSplitRule !== AWS_SPLIT_RULE && (data?.buckets || []).some((b) => (b.services || []).some((s) => /^AWS/.test(s.name || '')));
const usedOldSarvamRule = (data) =>
  data?.costRule !== SARVAM_COST_RULE && (data?.buckets || []).some((b) => (b.services || []).some((s) => /^Sarvam Voice/.test(s.name || '')));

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
  return { date: day, final, totalInr: Math.round((data.totals?.grossInr || 0) * 100) / 100, clients, services, gaps: [...(data.gaps || []), ...(usedOldSarvamRule(data) ? ['Sarvam: this older day still counts connected calls with 0 seconds as 1 minute each, so it is higher than newer days.'] : [])] };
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
        if (isFinal(snap, day) && !needsReprice(snap, day)) return dayRow(day, snap.data, true);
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
            hours: (a.hourly || []).map((h) => ({ hour: h.hour, attempts: h.attempts, connected: h.connected, billedMin: h.units == null ? null : billedUnits(h) })),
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

  const voizMoney = (bucket) => {
    if (bucket.voizCostInr === null || bucket.voizCostInr === undefined) return null;
    const parts = {};
    for (const c of (bucket.campaigns || []).filter((x) => x.source === 'Voiz')) {
      for (const [k, v] of Object.entries(c.vendors || {})) if (v) parts[k] = Math.round(((parts[k] || 0) + v) * 100) / 100;
    }
    return { costInr: bucket.voizCostInr, billedInr: bucket.revenueInr, profitInr: bucket.marginInr, parts };
  };

  // Tenants: one page per client. GET /api/tenants -> the clients; GET /api/tenants/:id?from&to -> its campaigns and cost.
  // Voiz and Sarvam campaigns come from the client-burn view; Kollect campaigns (by channel) are read through Kollect's read-only API.
  // cfg.kollectClients maps a CloudPulse client id to the Kollect client_id (e.g. {"<client id>":"<kollect client id>"}).
  const tenantBurn = async (from, to) => {
    const key = `tenant-burn:${from}:${to}`;
    const burn = await cached(key, 5 * 60_000, () => self.get(`/api/clients?from=${from}&to=${to}`));
    // Days still loading make the totals too low: do not keep that answer, so the next look gets the full one.
    if ((burn.gaps || []).some((g) => /not fully loaded/.test(g))) cache.delete(key);
    return burn;
  };
  app.get('/api/tenants', async (req, res, next) => {
    try {
      const { from, to } = range(req, { today: today(), defaultDays: 30 });
      const cfg = loadClientConfig();
      const burn = await tenantBurn(from, to);
      res.json({
        from, to,
        tenants: (burn.buckets || []).filter((b) => b.kind === 'client').map((b) => ({
          id: b.id, name: b.name, grossInr: b.grossInr, campaigns: (b.campaigns || []).length,
          hasKollect: Boolean(cfg.kollectClients?.[b.id]),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/tenants/:id', async (req, res, next) => {
    try {
      const { from, to } = range(req, { today: today(), defaultDays: 30 });
      const cfg = loadClientConfig();
      const burn = await tenantBurn(from, to);
      const bucket = (burn.buckets || []).find((b) => b.id === req.params.id && b.kind === 'client');
      if (!bucket) return res.status(404).json({ error: 'Unknown client.' });
      const notes = [];
      let kollect = null;
      const kollectId = cfg.kollectClients?.[bucket.id];
      if (kollectId) {
        if (!kollectConfigured()) notes.push('Kollect is mapped for this client but KOLLECT_MCP_URL / KOLLECT_MCP_KEY are not set on the server, so Kollect campaigns are missing.');
        else {
          try {
            kollect = await cached(`tenant-kollect:${kollectId}:${from}:${to}`, 10 * 60_000, () => kollectTenant({ query: kollectQuery(), clientId: kollectId, from, to }));
          } catch (err) {
            notes.push(`Kollect could not be read: ${String(err.message).slice(0, 160)}`);
          }
        }
      }
      res.json({
        from, to,
        tenant: { id: bucket.id, name: bucket.name, grossInr: bucket.grossInr, netInr: bucket.netInr, services: bucket.services },
        // Voiz's own records: cost = what Predixion spent (infrastructure, phone, speech), billed = what the client is charged.
        voiz: voizMoney(bucket),
        // Voiz campaigns carry the cost Voiz gives directly, plus what the client was billed.
        voizCampaigns: (bucket.campaigns || []).filter((c) => c.source === 'Voiz'),
        sarvamCampaigns: (bucket.campaigns || []).filter((c) => c.source === 'Sarvam'),
        kollect,
        notes: [
          ...notes,
          ...(bucket.voizNotes || []),
          // Missing or still-loading data makes the total too low: say so on the page, never hide it.
          ...(burn.gaps || []),
          ...(kollect ? ['The Kollect section is a per-campaign estimate of what each communication cost, from Kollect\'s own records. It overlaps the Sarvam, Vobiz and Interakt lines in the client total, so do not add the two.'] : []),
        ],
      });
    } catch (err) {
      next(err);
    }
  });

  // Cost to collect per DPD bucket. Collections come from Kollect, so only clients mapped in kollectClients have it.
  app.get('/api/tenants/:id/cost-to-collect', async (req, res, next) => {
    try {
      const { from, to } = range(req, { today: today(), defaultDays: 30 });
      const cfg = loadClientConfig();
      const burn = await tenantBurn(from, to);
      const bucket = (burn.buckets || []).find((b) => b.id === req.params.id && b.kind === 'client');
      if (!bucket) return res.status(404).json({ error: 'Unknown client.' });
      const no = (reason) => res.json({ from, to, available: false, reason });
      const clientId = cfg.kollectClients?.[bucket.id];
      if (!clientId) return no('this client\'s collections are not in Kollect.');
      const kollect = kollectConfigured()
        ? await cached(`ctc:${clientId}:${from}:${to}`, 10 * 60_000, () => readKollect({ query: kollectQuery(), clientId, from, to }))
        : readCapture({ clientId, from, to });
      if (!kollect) return no('the Kollect key is not set on this server, and no saved copy covers these dates.');
      const result = costToCollect({ kollect, services: bucket.services, payoutPct: cfg.payoutPct?.[bucket.id], to });
      const gaps = (burn.gaps || []).filter((g) => /^AWS|not fully loaded/.test(g));
      res.json({
        from, to, available: true, ...result,
        notes: [...(kollect.asOf ? [`Collections are a saved copy of Kollect from ${kollect.asOf}, not live.`] : []), ...gaps, ...result.notes],
      });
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

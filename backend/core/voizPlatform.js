/**
 * Voiz Platform Cost API (read only), from "Voiz Platform Cost API – Review", 30-Nov-2026:
 *   GET {base}/api/platform/clients            every client: plan, billed minutes and spend, vendor cost
 *   GET {base}/api/platform/clients/:id        one client plus every campaign (activity, tokens, vendor cost)
 * Auth: Authorization: Bearer vzp_… (a Predixion platform key, created in Super Admin › Settings › Predixion API Keys).
 * from / to are ISO 8601 with offset (the "+" must be sent as %2B). Money is in PAISE.
 *
 * Field names VERIFIED against the live staging API on 01-Dec-2026: client = { id, name, plan, status, campaigns,
 * usage, cost }, cost = { activity { dials, answered, connectedSec, billedMinutes, runSec }, tokens, vendors { aws,
 * livekit, vobiz, speech } each { lines, paise }, vendorPaise, billedPaise, rates }. Client detail adds
 * campaigns[] (each with cost, agent, fromNumberId) and outsideCampaigns (a cost object). The reader still
 * accepts a few alternative spellings; anything it cannot read is reported, not guessed.
 *
 * Voiz vendor costs are its OWN cost model (per-minute averages from the audited sheet of 29-Oct-2026, Vobiz at an
 * estimated ₹0.40/min). They are allocations, not invoices, so they are shown per campaign for comparison and are
 * NOT added on top of the real AWS / Vobiz bills (that would count the same money twice).
 */

const pick = (obj, ...keys) => {
  for (const k of keys) {
    const v = k.split('.').reduce((o, part) => (o == null ? undefined : o[part]), obj);
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
};
const num = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const paiseToInr = (p) => (num(p) === null ? null : Math.round(num(p)) / 100);

/** Vendor cost object → { aws, livekit, vobiz, sarvam } in rupees (null = not reported). */
function vendorsOf(cost) {
  const by = pick(cost, 'vendors', 'vendorCost', 'vendor_cost', 'byVendor', 'by_vendor') || {};
  const out = {};
  // Voiz calls Sarvam's speech/LLM line "speech"; we keep the key "sarvam" for the rest of the app.
  for (const [name, aliases] of [['aws', ['aws']], ['livekit', ['livekit']], ['vobiz', ['vobiz']], ['sarvam', ['speech', 'sarvam']]]) {
    const v = pick(by, ...aliases, ...aliases.map((a) => a.toUpperCase()));
    const paise = typeof v === 'object' && v !== null ? pick(v, 'paise', 'totalPaise', 'total_paise', 'total', 'amountPaise') : v;
    out[name] = paiseToInr(paise);
  }
  return out;
}

/** One cost object (client or campaign) → normalised rupees and activity. */
export function readCost(cost) {
  if (!cost || typeof cost !== 'object') return null;
  const activity = pick(cost, 'activity') || cost;
  const totals = pick(cost, 'totals') || cost;
  const vendors = vendorsOf(cost);
  let vendorCostInr = paiseToInr(pick(totals, 'vendorPaise', 'vendorCostPaise', 'vendor_cost_paise', 'totalVendorCostPaise', 'predixionCostPaise', 'costPaise', 'vendorCost', 'totalCost'));
  if (vendorCostInr === null) {
    const parts = Object.values(vendors).filter((v) => v !== null);
    vendorCostInr = parts.length ? Math.round(parts.reduce((s, v) => s + v, 0) * 100) / 100 : null;
  }
  return {
    dials: num(pick(activity, 'dials', 'calls', 'totalCalls')),
    answered: num(pick(activity, 'answered', 'answeredCalls', 'answered_calls')),
    connectedMin: num(pick(activity, 'connectedSec', 'connectedSeconds', 'connected_seconds')) !== null ? Math.round(num(pick(activity, 'connectedSec', 'connectedSeconds', 'connected_seconds')) / 60) : null,
    billedMin: num(pick(activity, 'billedMinutes', 'billed_minutes')),
    firstCallAt: pick(activity, 'firstCallAt', 'first_call_at') ?? null,
    lastCallAt: pick(activity, 'lastCallAt', 'last_call_at') ?? null,
    vendors,
    vendorCostInr,
    billedInr: paiseToInr(pick(totals, 'billedPaise', 'billed_paise', 'clientBilledPaise', 'billed', 'spendPaise')),
  };
}

const listOf = (body, ...keys) => (Array.isArray(body) ? body : pick(body, ...keys) || []);

export function isVoizConfigured(env) {
  return Boolean(env.VOIZ_PLATFORM_BASE_URL && env.VOIZ_PLATFORM_KEY);
}

const dayAfter = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * VOIZ_CAMPAIGNS_ONLY: dates on which a client's Voiz figures show campaigns only, so calls made without a campaign
 * are left out. "<client id>:<from>:<to>", IST days, both included; several separated by commas.
 * Kept in the environment because client names must stay out of the public repo.
 */
export function campaignsOnlyDates(value) {
  const rules = [];
  const problems = [];
  for (const part of String(value || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = part.match(/^([^:\s]+):(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/);
    if (m && m[2] <= m[3]) rules.push({ client: m[1], from: m[2], to: m[3] });
    else problems.push('VOIZ_CAMPAIGNS_ONLY has an entry that cannot be read (expected client:YYYY-MM-DD:YYYY-MM-DD), so it was ignored.');
  }
  return { rules, problems };
}

/** What is left of a cost object after taking part of it away; null when no calls are left. */
function minusCost(all, part) {
  const less = (a, b) => (a === null || a === undefined ? null : Math.max(0, Math.round((a - (b || 0)) * 100) / 100));
  const dials = less(all.dials, part.dials);
  if (!dials) return null;
  return {
    dials,
    answered: less(all.answered, part.answered),
    connectedMin: less(all.connectedMin, part.connectedMin),
    billedMin: less(all.billedMin, part.billedMin),
    firstCallAt: null, // unknown: the first call may be one of those taken away
    lastCallAt: all.lastCallAt,
    vendors: Object.fromEntries(Object.entries(all.vendors).map(([k, v]) => [k, less(v, part.vendors?.[k])])),
    vendorCostInr: less(all.vendorCostInr, part.vendorCostInr),
    billedInr: less(all.billedInr, part.billedInr),
  };
}

/**
 * Every Voiz client with its campaigns for [from, to). Two requests per client at most (list + detail).
 * `clientOf(org)` gives our client id for a Voiz org; it is needed for VOIZ_CAMPAIGNS_ONLY, whose calls are moved from
 * outsideCampaigns to leftOut ({ from, to, cost }): not shown, but still there for splitting the real bills.
 * @returns {{ clients: Array<{ orgId, name, plan, status, cost, campaigns: Array<{ id, name, status, cost }>, outsideCampaigns, leftOut }>, problems: string[] }}
 */
export async function fetchVoizClients({ env, fetch, from, to, clientOf = () => null }) {
  const base = String(env.VOIZ_PLATFORM_BASE_URL).replace(/\/$/, '');
  const headers = { Authorization: `Bearer ${env.VOIZ_PLATFORM_KEY}`, Accept: 'application/json' };
  const range = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`; // encodes "+" as %2B
  const get = async (pathname) => {
    const resp = await fetch(`${base}${pathname}`, { headers });
    if (resp.status === 401) throw new Error('Voiz platform API: key refused (401). It may be wrong, revoked or expired.');
    if (!resp.ok) throw new Error(`Voiz platform API: HTTP ${resp.status}`);
    return resp.json();
  };
  const { rules, problems } = campaignsOnlyDates(env.VOIZ_CAMPAIGNS_ONLY);
  const readOutside = (detail) => readCost(pick(detail, 'outsideCampaigns.cost', 'outside_campaigns.cost', 'callsOutsideCampaigns.cost', 'outsideCampaigns', 'outside_campaigns'));
  const list = listOf(await get(`/api/platform/clients?${range}`), 'clients', 'data', 'items');
  const clients = [];
  for (const c of list) {
    const orgId = String(pick(c, 'id', 'orgId', 'org_id', 'organisationId', 'organizationId') ?? '');
    if (!orgId) continue;
    let detail = null;
    try {
      detail = await get(`/api/platform/clients/${encodeURIComponent(orgId)}?${range}`);
    } catch (err) {
      problems.push(`Voiz client ${pick(c, 'name') || orgId}: campaigns not loaded (${err.message}).`);
    }
    const d = pick(detail, 'client') || detail || c;
    const campaigns = listOf(detail, 'campaigns', 'client.campaigns').map((k) => ({
      id: String(pick(k, 'id', 'campaignId', 'campaign_id') ?? ''),
      name: String(pick(k, 'name', 'campaignName', 'title') ?? 'Unnamed campaign'),
      status: pick(k, 'status') ?? null,
      agentName: pick(k, 'agent.name') ?? null,
      cost: readCost(pick(k, 'cost')),
    }));
    let outside = readOutside(detail);
    const leftOut = [];
    const ourId = clientOf({ orgId, name: String(pick(c, 'name', 'orgName', 'organisationName') ?? orgId) });
    for (const rule of rules.filter((r) => r.client === ourId)) {
      const start = rule.from > from.slice(0, 10) ? rule.from : from.slice(0, 10);
      const end = dayAfter(rule.to) < to.slice(0, 10) ? dayAfter(rule.to) : to.slice(0, 10); // not included
      if (!outside?.dials || start >= end) continue;
      try {
        const whole = start === from.slice(0, 10) && end === to.slice(0, 10);
        const part = whole ? outside : readOutside(await get(`/api/platform/clients/${encodeURIComponent(orgId)}?from=${encodeURIComponent(`${start}T00:00:00+05:30`)}&to=${encodeURIComponent(`${end}T00:00:00+05:30`)}`));
        if (!part?.dials) continue;
        leftOut.push({ from: start, to: new Date(Date.parse(`${end}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10), cost: part });
        outside = minusCost(outside, part);
      } catch (err) {
        problems.push(`Voiz: calls without a campaign could not be left out for ${start} onwards (${err.message}), so they are still shown.`);
      }
    }
    const cost = readCost(pick(d, 'cost') || pick(c, 'cost'));
    // No cost object = no calls in the date range (e.g. a quiet day): not a problem, the org simply costs ₹0.
    clients.push({
      orgId,
      name: String(pick(c, 'name', 'orgName', 'organisationName') ?? orgId),
      plan: pick(c, 'plan', 'planName') ?? null,
      status: pick(c, 'status') ?? null,
      cost,
      campaigns,
      outsideCampaigns: outside,
      leftOut,
    });
  }
  return { clients, problems };
}

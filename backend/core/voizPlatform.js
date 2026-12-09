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

/**
 * Every Voiz client with its campaigns for [from, to). Two requests per client at most (list + detail).
 * @returns {{ clients: Array<{ orgId, name, plan, status, cost, campaigns: Array<{ id, name, status, cost }>, outsideCampaigns }>, problems: string[] }}
 */
export async function fetchVoizClients({ env, fetch, from, to }) {
  const base = String(env.VOIZ_PLATFORM_BASE_URL).replace(/\/$/, '');
  const headers = { Authorization: `Bearer ${env.VOIZ_PLATFORM_KEY}`, Accept: 'application/json' };
  const range = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`; // encodes "+" as %2B
  const get = async (pathname) => {
    const resp = await fetch(`${base}${pathname}`, { headers });
    if (resp.status === 401) throw new Error('Voiz platform API: key refused (401). It may be wrong, revoked or expired.');
    if (!resp.ok) throw new Error(`Voiz platform API: HTTP ${resp.status}`);
    return resp.json();
  };
  const problems = [];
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
    const outside = readCost(pick(detail, 'outsideCampaigns.cost', 'outside_campaigns.cost', 'callsOutsideCampaigns.cost', 'outsideCampaigns', 'outside_campaigns'));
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
    });
  }
  return { clients, problems };
}

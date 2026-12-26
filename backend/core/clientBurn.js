/**
 * Client burn: how much each client (and internal use) costs us, per service, this month.
 * Gross = before credits, credits = what credits paid, net = what is left to pay in cash.
 *
 * How each service is split (every split says whether it is MEASURED or ALLOCATED):
 *   Sarvam Voice Agents  measured per agent; config.sarvamAgents maps an agent (end of its id) to a client.
 *   Vobiz                split by carrier minutes (numbers are shared between clients): Voiz clients MEASURED from
 *                        Voiz's own minutes x Vobiz's real rupees per minute; the rest by Sarvam agent minutes.
 *                        Non-call charges (channel and number rental, streaming, recordings) are ALLOCATED pro rata.
 *   AWS                  Each AWS service's real bill is split between products by the resources of that service, and
 *                        Bedrock by model (awsSplit.js). Products go to clients by config.awsProducts: fixed shares, or
 *                        "voizMinutes" / "voizBilling" = each client's share of Voiz minutes or billing. A product with no
 *                        rule uses the rule of the product that uses it. Security tools are divided equally between clients.
 *                        A resource tagged or named for ONE client is charged only to that client, before any split.
 *                        A product takes no AWS cost for days before productStart (product-rules.json "startedOn").
 * Anything that cannot be tied to a client goes to "Unassigned" with the reason, never spread silently.
 * Reserved ids: "internal" (our own use) and "unassigned".
 */

import { SECURITY, splitAwsCost, usedBy as productUsedBy } from './awsSplit.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
/** A UTC timestamp as the IST calendar day (YYYY-MM-DD), or null. */
const istDate = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t + 330 * 60_000).toISOString().slice(0, 10) : null;
};

function matchSuffix(map, key) {
  if (!map || !key) return null;
  for (const [suffix, value] of Object.entries(map)) {
    if (key === suffix || String(key).endsWith(suffix)) return value;
  }
  return null;
}

/** Voiz org → our client: config.voizOrgs[orgId], else a client whose name shares its first word with the org name. */
export function voizClientId(cfg, org) {
  if (cfg.voizOrgs?.[org.orgId]) return cfg.voizOrgs[org.orgId];
  const first = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/)[0];
  const hit = (cfg.clients || []).find((c) => first(c.name) && first(c.name) === first(org.name));
  return hit ? hit.id : null;
}

/** Tags that say who or what a resource is for. Others do not: Schedule=acme-midnight is a timetable, not an owner. */
const OWNER_TAGS = new Set(['client', 'customer', 'tenant', 'lender', 'project', 'service', 'product', 'app', 'application', 'costcenter', 'businessunit']);

/**
 * The one client an AWS resource belongs to, or null when it is shared. A client's id (or an alias in
 * config.awsClientTags, { alias: clientId }) must appear as a whole word, first in the resource's owner tags, then in its
 * name: "acme-collections-db" is client acme's. Tags or a name that mention two clients mean shared, so null.
 */
export function clientOfResource(cfg, r) {
  const terms = new Map((cfg?.clients || []).map((c) => [String(c.id).toLowerCase(), c.id]));
  for (const [alias, id] of Object.entries(cfg?.awsClientTags || {})) terms.set(alias.toLowerCase(), id);
  const clientsIn = (text) => new Set(String(text || '').toLowerCase().split(/[^a-z0-9]+/).map((w) => terms.get(w)).filter(Boolean));
  const inTags = clientsIn(Object.entries(r?.tags || {}).filter(([k]) => OWNER_TAGS.has(k.toLowerCase().replace(/[^a-z]/g, ''))).map(([, v]) => v).join(' '));
  const found = inTags.size ? inTags : clientsIn(`${r?.name || ''} ${r?.tags?.Name || ''}`);
  return found.size === 1 ? [...found][0] : null;
}

/** Name of the current AWS split rule. Saved day views made under another rule are rebuilt (analyticsRoutes needsReprice). */
export const AWS_SPLIT_RULE = 'per-service';

/** The resource fields the client split needs, with the owning client worked out. Tags themselves are not passed on. */
export function awsResourcesForSplit(cfg, resources) {
  return (resources || []).map((r) => ({ id: r.id, name: r.name, product: r.product, service: r.service, serviceName: r.serviceName, type: r.type, status: r.status, metadata: r.metadata, estimatedMonthlyUsd: r.estimatedMonthlyUsd, client: clientOfResource(cfg, r) }));
}

/** Adds one { service: { usage type: usd } } map into another. */
export function addUsageMaps(into, more) {
  for (const [service, types] of Object.entries(more || {})) {
    const map = (into[service] ||= {});
    for (const [k, v] of Object.entries(types)) map[k] = (map[k] || 0) + Number(v || 0);
  }
  return into;
}

/** Daily AWS costs grouped so that every group has the same products running (a product takes no cost before its start). */
export function awsSegments(days, productStart = {}) {
  const groups = new Map();
  for (const d of days || []) {
    const key = Object.values(productStart).filter((s) => d.date >= s).sort().join('|');
    const g = groups.get(key) || { asOf: d.date, grossUsd: 0, svc: {}, usage: {} };
    g.grossUsd += Number(d.total || 0);
    for (const [k, v] of Object.entries(d.services || {})) g.svc[k] = (g.svc[k] || 0) + Number(v || 0);
    addUsageMaps(g.usage, d.usage);
    groups.set(key, g);
  }
  return [...groups.values()].map(({ asOf, grossUsd, svc, usage }) => ({ asOf, grossUsd, usage, services: Object.entries(svc).map(([service, cost]) => ({ service, cost })) }));
}

function matchVobizMapping(map, row) {
  if (!map || !row) return null;
  const last4 = String(row.last4 || '').trim();
  if (last4 && map[last4]) return map[last4];
  for (const [k, val] of Object.entries(map)) {
    const cleanKey = String(k).replace(/^\+/, '');
    if (last4 && (cleanKey.endsWith(last4) || last4.endsWith(cleanKey))) return val;
  }
  return null;
}

export function computeClientBurn({ config, usdInr = 88, sarvam = null, vobiz = null, vobizNumbers = null, aws = null, livekit = null, others = [], voiz = null, awsReason = null, period = 'month', productStart = {} }) {
  const cfg = config || {};
  const periodWord = period === 'day' ? 'this day' : period === 'range' ? 'in this date range' : 'this month';
  const gaps = [];
  const assumptions = [];
  const buckets = new Map();
  const bucket = (id) => {
    if (!buckets.has(id)) {
      const c = (cfg.clients || []).find((x) => x.id === id);
      const kind = id === 'internal' ? 'internal' : id === 'unassigned' ? 'unassigned' : 'client';
      const name = c?.name || (kind === 'internal' ? 'Internal testing & demos' : kind === 'unassigned' ? 'Unassigned' : id);
      buckets.set(id, { id, name, kind, services: new Map(), minutes: 0, reasons: [], campaigns: [], revenueInr: null, voizCostInr: null, voizNotes: [] });
    }
    return buckets.get(id);
  };
  for (const c of cfg.clients || []) bucket(c.id); // every client shows, even at ₹0
  const known = (id) => id === 'internal' || (cfg.clients || []).some((c) => c.id === id);
  const target = (id) => (id && known(id) ? id : 'unassigned');

  // fixedInr = the part of grossInr that runs whether or not calls are made (servers, rentals); the rest is variable.
  function add(id, service, { grossInr = 0, creditsInr = 0, minutes = 0, fixedInr = 0, numberInr = 0, basis, detail, resources }) {
    const b = bucket(target(id));
    const key = service.id;
    const line = b.services.get(key) || { id: service.id, name: service.name, grossInr: 0, creditsInr: 0, minutes: 0, fixedInr: 0, basis, details: [], resources: [] };
    line.grossInr += grossInr;
    line.fixedInr += fixedInr;
    if (numberInr) line.numberInr = (line.numberInr || 0) + numberInr; // Vobiz numbers: bought, swapped, rented
    line.creditsInr += creditsInr;
    line.minutes += minutes;
    if (detail) line.details.push(detail);
    for (const r of resources || []) {
      const hit = line.resources.find((x) => x.name === r.name && x.product === r.product);
      if (hit) hit.inr += r.inr;
      else line.resources.push({ ...r });
    }
    b.services.set(key, line);
    b.minutes += minutes;
  }
  const serviceTotals = [];

  // ---- Sarvam Voice Agents: measured per agent
  if (sarvam?.status === 'ok' && sarvam.allocation?.agents) {
    let total = 0;
    for (const a of sarvam.allocation.agents) {
      const client = matchSuffix(cfg.sarvamAgents, a.appId);
      if (!client) gaps.push(`Sarvam agent "${a.label}" is not mapped to a client.`);
      add(client, { id: 'sarvam-voice', name: 'Sarvam Voice Agents' }, {
        grossInr: a.costInr,
        minutes: a.billedMin,
        basis: 'measured per agent (cost estimated from billed minutes)',
        detail: `${a.label}: ${a.billedMin.toLocaleString('en-IN')} billed min`,
      });
      total += a.costInr;
    }
    serviceTotals.push({ id: 'sarvam-voice', name: 'Sarvam Voice Agents', grossInr: r2(total), creditsInr: 0, basis: 'estimated' });
    for (const c of sarvam.allocation.campaigns || []) {
      bucket(target(matchSuffix(cfg.sarvamAgents, c.appId))).campaigns.push({
        source: 'Sarvam',
        id: c.campaignId,
        name: c.campaignId === 'none' ? 'Calls outside a campaign' : cfg.campaignNames?.[c.campaignId] || c.campaignId,
        agent: c.agentLabel,
        dials: c.attempts,
        answered: c.answered,
        minutes: c.billedMin,
        costInr: c.costInr,
        costBasis: 'Sarvam billed minutes × rate (telephony on the Vobiz line)',
        billedInr: null,
        period: `${c.firstDay} to ${c.lastDay}`,
        firstActivity: c.firstDay,
        lastActivity: c.lastDay,
      });
    }
    for (const u of sarvam.allocation.unsplit || []) {
      bucket(target(matchSuffix(cfg.sarvamAgents, u.appId))).campaigns.push({
        source: 'Sarvam', id: `unsplit-${u.appId}`,
        name: `${sarvam.allocation.agents.find((a) => a.appId === u.appId)?.label || 'Agent'}: not split by campaign yet (re-loading)`,
        agent: null,
        dials: null, answered: null, minutes: null, costInr: u.costInr, costBasis: 'cached before the campaign split', billedInr: null,
      });
    }
    assumptions.push('Sarvam: no credits applied. Whether Sarvam credits were paid upfront or free is not confirmed, so gross = net for now.');
    gaps.push('Sarvam: only agents listed in SARVAM_APP_IDS are counted. Agents of clients not in that list are not counted yet.');
  } else {
    gaps.push(`Sarvam Voice Agents: no data ${periodWord} (not connected, failed or not loaded).`);
  }

  // ---- Vobiz: split by CARRIER MINUTES (numbers are shared between clients, so whole-number mapping is wrong:
  // checked 27-Nov-2026, one number carried 2,903 Vobiz calls of which only 1,798 were Sarvam's).
  //   Voiz clients     measured: Voiz reports each client's carrier minutes; cost = minutes x Vobiz's real rupees per
  //                    minute this month (call cost / billed minutes from Vobiz itself).
  //   Sarvam clients   what is left of the call cost, split by each agent's Sarvam billed minutes.
  //   Rentals, streaming, recordings (non-call charges) follow call cost pro rata.
  const voizMinutes = {}; // Voiz minutes per client, also used to split Voiz's AWS share
  const voizCarrierMin = {};
  for (const org of voiz?.clients || []) {
    const min = org.cost?.billedMin;
    if (min > 0) {
      const cid = target(voizClientId(cfg, org));
      voizCarrierMin[cid] = (voizCarrierMin[cid] || 0) + min;
    }
  }
  const voizConnected = Boolean(voiz?.clients);
  if (vobiz?.status === 'ok' && Number.isFinite(Number(vobiz.spendInr))) {
    const ledger = Number(vobiz.spendInr);
    const svc = { id: 'vobiz', name: 'Vobiz telephony' };
    const callTotal = vobizNumbers?.totalCallCostInr;
    const carrierMin = vobizNumbers?.totalBilledMin;
    const didRows = Array.isArray(vobizNumbers?.numbers) ? vobizNumbers.numbers : [];
    const hasConfiguredDidMatch =
      didRows.length > 0 &&
      Object.keys(cfg.vobizNumbers || {}).length > 0 &&
      didRows.some((row) => Boolean(matchVobizMapping(cfg.vobizNumbers, row)));

    if (hasConfiguredDidMatch && callTotal > 0) {
      // Number purchase, release (swap) and rental name the number, so they go straight to its owner (fixed cost).
      const charges = Array.isArray(vobizNumbers?.numberCharges) ? vobizNumbers.numberCharges : [];
      const TYPE_LABEL = { did_purchase: 'number bought', did_release: 'number released (swap)', did_rental: 'number rental' };
      let chargedInr = 0;
      for (const ch of charges) {
        const hit = matchVobizMapping(cfg.vobizNumbers, { last4: ch.last4 });
        if (!hit?.client) gaps.push(`Vobiz: …${ch.last4} (${TYPE_LABEL[ch.type] || ch.type}, ₹${Math.round(ch.inr).toLocaleString('en-IN')}) is not mapped to a client.`);
        chargedInr += ch.inr;
        add(hit?.client || null, svc, {
          grossInr: ch.inr,
          fixedInr: ch.inr,
          numberInr: ch.inr,
          basis: 'number charges go to the number\u2019s owner; calls measured per caller ID; channel rental, streaming and recordings pro rata',
          detail: `…${ch.last4}: ${TYPE_LABEL[ch.type] || ch.type} ₹${Math.round(ch.inr).toLocaleString('en-IN')}`,
        });
      }
      const nonCall = Math.max(0, ledger - callTotal - chargedInr);
      const fixedPool = Math.max(0, (vobiz.allocation?.ledger?.fixedInr || 0) - chargedInr);
      const parts = [];
      let mappedCallInr = 0;
      for (const row of didRows) {
        const hit = matchVobizMapping(cfg.vobizNumbers, row);
        const callInr = Number(row.callCostInr) || 0;
        const minutes = Number(row.billedMin) || 0;
        if (callInr <= 0 && minutes <= 0) continue;
        mappedCallInr += callInr;
        if (hit?.client) {
          parts.push({
            client: hit.client,
            callInr,
            minutes,
            detail: `Vobiz DID …${row.last4}: ${(row.calls || 0).toLocaleString('en-IN')} calls, ${Math.round(minutes).toLocaleString('en-IN')} billed min`,
          });
        } else {
          parts.push({
            client: null,
            callInr,
            minutes,
            detail: `Unmapped Vobiz DID …${row.last4}: ${(row.calls || 0).toLocaleString('en-IN')} calls`,
          });
          gaps.push(`Vobiz: caller ID …${row.last4} is not mapped to a client in vobizNumbers.`);
        }
      }
      if (mappedCallInr > callTotal + 0.01) {
        for (const p of parts) p.callInr *= callTotal / mappedCallInr;
      } else if (callTotal - mappedCallInr > 0.01) {
        const rem = callTotal - mappedCallInr;
        parts.push({ client: null, callInr: rem, minutes: 0, detail: 'Unattributed Vobiz call charges (DIDs outside sample)' });
        gaps.push(`Vobiz: ₹${Math.round(rem).toLocaleString('en-IN')} in call charges could not be tied to a sampled DID.`);
      }
      for (const p of parts) {
        add(p.client, svc, {
          grossInr: p.callInr + nonCall * (p.callInr / callTotal),
          fixedInr: fixedPool * (p.callInr / callTotal),
          minutes: p.minutes,
          basis: 'number charges go to the number\u2019s owner; calls measured per caller ID; channel rental, streaming and recordings pro rata',
          detail: p.detail,
        });
      }
      assumptions.push(`Vobiz: calls are measured per number (caller ID). Number purchases, releases and rentals (₹${Math.round(chargedInr).toLocaleString('en-IN')}) go to the number\u2019s owner. The rest of the non-call charges (shared channel rental, streaming, recordings: ₹${Math.round(nonCall).toLocaleString('en-IN')}) follow each client\u2019s call cost.`);
      if (!vobiz.allocation?.ledger) gaps.push('Vobiz: the ledger did not give rentals separately, so all Vobiz cost is shown as variable.');
    } else if (callTotal > 0 && carrierMin > 0) {
      const rate = callTotal / carrierMin;
      const nonCall = Math.max(0, ledger - callTotal);
      const parts = []; // { client, callInr, minutes, detail }
      let voizCall = 0;
      for (const [client, min] of Object.entries(voizCarrierMin)) {
        const callInr = min * rate;
        voizCall += callInr;
        parts.push({ client, callInr, minutes: min, detail: `Voiz traffic: ${Math.round(min).toLocaleString('en-IN')} carrier min x ₹${r2(rate)}/min` });
      }
      if (voizCall > callTotal) {
        for (const p of parts) p.callInr *= callTotal / voizCall; // Voiz cannot exceed what Vobiz billed
        gaps.push('Vobiz: Voiz reports more carrier minutes than Vobiz billed; Voiz’s share was scaled down to the Vobiz bill.');
        voizCall = callTotal;
      }
      const sarvamCall = callTotal - voizCall;
      const agents = sarvam?.status === 'ok' ? sarvam.allocation?.agents || [] : [];
      const weight = agents.reduce((sum, a) => sum + a.billedMin, 0);
      if (sarvamCall > 0 && weight > 0) {
        for (const a of agents) {
          const client = matchSuffix(cfg.sarvamAgents, a.appId);
          parts.push({ client, callInr: sarvamCall * (a.billedMin / weight), minutes: 0, detail: `Sarvam agent ${a.label}: ${Math.round((a.billedMin / weight) * 100)}% of the remaining carrier minutes` });
        }
      } else if (sarvamCall > 0) {
        parts.push({ client: null, callInr: sarvamCall, minutes: 0, detail: 'Remaining call cost (Sarvam data unavailable)' });
        gaps.push('Vobiz: Sarvam data unavailable, so the call cost not explained by Voiz is unassigned.');
      }
      for (const p of parts) {
        add(p.client, svc, {
          grossInr: p.callInr + nonCall * (p.callInr / callTotal),
          fixedInr: (vobiz.allocation?.ledger?.fixedInr || 0) * (p.callInr / callTotal),
          minutes: p.minutes,
          basis: 'split by carrier minutes: Voiz measured, Sarvam by agent minutes; rentals, streaming and recordings pro rata',
          detail: p.detail,
        });
      }
      assumptions.push(`Vobiz: call cost ₹${Math.round(callTotal).toLocaleString('en-IN')} over ${Math.round(carrierMin).toLocaleString('en-IN')} billed min (₹${r2(rate)}/min). Non-call charges (channel and number rental, streaming, recordings) of ₹${Math.round(nonCall).toLocaleString('en-IN')} follow call cost pro rata.`);
      if (!vobiz.allocation?.ledger) gaps.push('Vobiz: the ledger did not give rentals separately, so all Vobiz cost is shown as variable.');
      if (!voizConnected) gaps.push('Vobiz: the Voiz platform is not connected, so Voiz traffic is counted as Sarvam traffic and the tracked Sarvam clients are overstated.');
      gaps.push('Vobiz: Sarvam agents that are not in SARVAM_APP_IDS are not tracked, so their share of Vobiz currently lands on the tracked Sarvam clients.');
    } else {
      add('unassigned', svc, { grossInr: ledger, basis: 'not split', detail: 'Per-minute Vobiz data unavailable' });
      gaps.push('Vobiz: carrier minutes were unavailable, so the whole Vobiz bill is unassigned.');
    }
    serviceTotals.push({ id: 'vobiz', name: 'Vobiz telephony', grossInr: r2(ledger), creditsInr: 0, basis: 'billed' });
  } else {
    gaps.push(`Vobiz: no data ${periodWord} (not connected or failed).`);
  }

  // ---- Voiz platform: campaigns, what each client was billed, Voiz minutes & LiveKit share
  const voizBilledMin = {};
  const voizBilling = {};
  const voizLivekit = {};
  let voizSpeechTotal = 0;
  if (voiz?.clients) {
    for (const org of voiz.clients) {
      const id = target(voizClientId(cfg, org));
      if (id === 'unassigned' && org.cost?.dials > 0) gaps.push(`Voiz client "${org.name}" made calls but is not mapped to one of our clients (set voizOrgs in the client config).`);
      const b = bucket(id);
      const billed = org.cost?.billedInr;
      if (billed !== null && billed !== undefined) b.revenueInr = r2((b.revenueInr || 0) + billed);
      if (org.cost?.vendorCostInr !== null && org.cost?.vendorCostInr !== undefined) b.voizCostInr = r2((b.voizCostInr || 0) + org.cost.vendorCostInr);
      if (org.cost?.billedMin) voizBilledMin[id] = (voizBilledMin[id] || 0) + org.cost.billedMin;
      // Calls left out by VOIZ_CAMPAIGNS_ONLY: gone from Voiz's cost, billed and profit. The real AWS and Vobiz bills
      // are still split using them, because those calls did use them; otherwise other clients would pay for them.
      const leftOut = org.leftOut || [];
      for (const x of leftOut) {
        if (b.revenueInr !== null) b.revenueInr = r2(b.revenueInr - (x.cost.billedInr || 0));
        if (b.voizCostInr !== null) b.voizCostInr = r2(b.voizCostInr - (x.cost.vendorCostInr || 0));
        b.voizNotes.push(`Voiz figures for ${x.from} to ${x.to} show campaigns only: calls made without a campaign are left out. The client total still includes what those calls cost in the AWS, Vobiz and speech lines.`);
      }
      const rows = [...org.campaigns, ...leftOut.map((x) => ({ cost: x.cost, hidden: true })), ...(org.outsideCampaigns ? [{ id: 'outside', name: 'Calls outside campaigns', cost: org.outsideCampaigns }] : [])];
      let campaignBilledSum = 0;
      let hasCampaignBilled = false;
      let campaignLkSum = 0;
      let hasCampaignLk = false;
      for (const k of rows) {
        if (!k.cost) continue;
        if (k.cost.billedInr !== null && k.cost.billedInr !== undefined) {
          campaignBilledSum += Number(k.cost.billedInr) || 0;
          hasCampaignBilled = true;
        }
        if (k.cost.vendors?.livekit !== null && k.cost.vendors?.livekit !== undefined) {
          campaignLkSum += Number(k.cost.vendors.livekit) || 0;
          hasCampaignLk = true;
        }
        if (k.hidden) continue;
        b.campaigns.push({
          source: 'Voiz',
          id: k.id,
          // Internal orgs are our own test and demo accounts: name the account so it reads as testing.
          name: id === 'internal' ? `${org.name} · ${k.name}` : k.name,
          agent: k.agentName || null,
          firstActivity: istDate(k.cost.firstCallAt),
          lastActivity: istDate(k.cost.lastCallAt),
          dials: k.cost.dials,
          answered: k.cost.answered,
          minutes: k.cost.billedMin,
          costInr: k.cost.vendorCostInr,
          costBasis: 'Voiz cost model (audited per-minute averages + real tokens); an allocation, not an invoice',
          vendors: k.cost.vendors,
          billedInr: k.cost.billedInr,
        });
      }
      const clientBilled = hasCampaignBilled ? campaignBilledSum : (Number(billed) || 0);
      if (clientBilled > 0 && id !== 'unassigned') voizBilling[id] = (voizBilling[id] || 0) + clientBilled;
      // Voiz line: the Sarvam speech Voiz uses (speech-to-text minutes, bulbul voice characters, Sarvam LLM tokens).
      // No real bill is read for it, so Voiz's own figure is used, marked as an estimate. Done for every Voiz org:
      // mapped clients, internal test orgs and unmapped orgs (Unassigned) alike, so the total matches Voiz.
      const speechInr = org.cost?.vendors?.sarvam != null
        ? Number(org.cost.vendors.sarvam) || 0
        : rows.reduce((sum, k) => sum + (Number(k.cost?.vendors?.sarvam) || 0), 0);
      if (speechInr > 0) {
        voizSpeechTotal += speechInr;
        add(id, { id: 'voiz-speech', name: 'Voiz · Sarvam speech (est.)' }, {
          grossInr: speechInr,
          basis: 'Voiz cost model: Sarvam speech-to-text minutes, bulbul voice characters and Sarvam LLM tokens used by Voiz calls (an estimate; no Sarvam API bill is read)',
          detail: `${org.name}: ${org.campaigns.length} campaign${org.campaigns.length === 1 ? '' : 's'}`,
        });
      }
      const clientLk = org.cost?.vendors?.livekit != null ? Number(org.cost.vendors.livekit) || 0 : (hasCampaignLk ? campaignLkSum : 0);
      if (clientLk > 0 && id !== 'unassigned') voizLivekit[id] = (voizLivekit[id] || 0) + clientLk;
    }
    for (const prob of voiz.problems || []) gaps.push(prob);
    if (voizSpeechTotal > 0) {
      serviceTotals.push({ id: 'voiz-speech', name: 'Voiz · Sarvam speech (est.)', grossInr: r2(voizSpeechTotal), creditsInr: 0, basis: 'estimated' });
      assumptions.push('Voiz · Sarvam speech is Voiz\u2019s own estimate (speech-to-text ₹0.49/min, bulbul:v3 ₹3.00 per 1,000 characters, Sarvam LLM tokens). It is separate from Sarvam Voice Agents; if both are paid from one Sarvam credit wallet, that wallet covers both. FOR FOUNDER REVIEW.');
    }
    assumptions.push('Voiz campaign costs are Voiz’s own cost model (per-minute averages from the audited sheet, Vobiz at an estimated ₹0.40/min). They are shown for comparing campaigns and are NOT added to the real AWS and Vobiz bills above.');
  } else if (voiz?.error) {
    gaps.push(`Voiz platform: ${voiz.error}`);
  } else {
    gaps.push('Voiz platform: not connected (needs VOIZ_PLATFORM_BASE_URL and a vzp_ platform key), so Voiz campaigns and client billing are missing.');
  }
  // Voiz minutes measured by Voiz itself beat minutes inferred from Vobiz numbers.
  if (Object.keys(voizBilledMin).length > 0) {
    for (const k of Object.keys(voizMinutes)) delete voizMinutes[k];
    for (const [k, v] of Object.entries(voizBilledMin)) if (k !== 'unassigned') voizMinutes[k] = v;
  }

  // ---- AWS: Bedrock (usage) and fixed infrastructure, by product, then to clients
  if (aws && Number.isFinite(Number(aws.grossUsd)) && Number(aws.grossUsd) === 0) {
    gaps.push('AWS: Cost Explorer has posted no cost for this month yet (AWS posts a day or more late), so AWS shows ₹0 for now.');
  }
  if (aws && Number.isFinite(Number(aws.grossUsd))) {
    const grossInr = Number(aws.grossUsd) * usdInr;
    const netInr = Math.max(0, Number(aws.netUsd ?? aws.grossUsd)) * usdInr;
    const creditRate = grossInr > 0 ? Math.max(0, grossInr - netInr) / grossInr : 0;
    const gapOnce = (g) => { if (!gaps.includes(g)) gaps.push(g); };
    // One row per AWS service and resource (awsSplit.js), put together by product.
    const clientIds = (cfg.clients || []).map((c) => c.id);
    const rows = (aws.segments?.length ? aws.segments : [aws]).flatMap((seg) => {
      const services = {};
      for (const x of seg.services || []) services[x.service] = (services[x.service] || 0) + Number(x.cost || 0);
      const out = splitAwsCost({ services, usage: seg.usage, resources: aws.resources, productStart, asOf: seg.asOf, bedrockClients: cfg.bedrockClients });
      // The services are rounded and can miss a cent or two of the total, or be absent. The total is the bill.
      const listed = out.reduce((sum, r) => sum + r.usd, 0);
      const rest = Number(seg.grossUsd) - listed;
      if (Math.abs(rest) > 0.000001) {
        if (listed > 0 && Math.abs(rest) < listed * 0.02) for (const r of out) r.usd *= Number(seg.grossUsd) / listed;
        else out.push({ service: 'Other', label: 'Other', kind: 'fixed', product: 'Extras', client: null, usd: rest, name: 'AWS cost without a service name', type: '' });
      }
      return out;
    });
    const security = {};
    for (const r of rows) if (r.product === SECURITY) security[r.label] = (security[r.label] || 0) + r.usd;
    const securityNames = Object.keys(security);
    const securityUsd = Object.values(security).reduce((sum, v) => sum + v, 0);
    if (securityUsd > 0) {
      const share = clientIds.length ? clientIds : ['internal'];
      for (const c of share) {
        add(c, { id: 'aws-security', name: 'AWS Shared security' }, {
          grossInr: (securityUsd * usdInr) / share.length,
          fixedInr: (securityUsd * usdInr) / share.length,
          creditsInr: ((securityUsd * usdInr) / share.length) * creditRate,
          basis: 'security and audit tools, divided equally between the clients',
          detail: `1 of ${share.length} equal shares`,
          resources: Object.entries(security).map(([name, usd]) => { const inr = (usd * usdInr) / share.length; return { name, service: 'security', product: SECURITY, inr, usedBy: share.map((x) => ({ client: x, inr })) }; }),
        });
      }
      assumptions.push(`AWS security and audit tools (${securityNames.join(', ')}) protect the whole account, so they are divided equally between the ${share.length} clients.`);
    }
    const parts = [['bedrock', 'Bedrock (usage)'], ['fixed', 'Fixed servers and services']].map(([kind, name]) => {
      const mine = rows.filter((r) => r.kind === kind && r.product !== SECURITY);
      const own = mine.filter((r) => r.client && known(r.client));
      const products = {};
      for (const r of mine) if (!own.includes(r)) (products[r.product || 'Extras'] ||= []).push(r);
      return { kind: name, own, products };
    });
    const ownNames = new Map();
    const voizTotal = Object.values(voizMinutes).reduce((s, v) => s + v, 0);
    const voizBillingTotal = Object.values(voizBilling).reduce((s, v) => s + v, 0);
    for (const part of parts) {
      for (const r of part.own) {
        const inr = r.usd * usdInr;
        if (inr <= 0) continue;
        const name = r.name || 'resource';
        ownNames.set(name, buckets.get(r.client).name);
        add(r.client, { id: part.kind === 'Bedrock (usage)' ? 'aws-bedrock' : 'aws-fixed', name: `AWS ${part.kind}` }, {
          grossInr: inr,
          fixedInr: part.kind === 'Fixed servers and services' ? inr : 0,
          creditsInr: inr * creditRate,
          basis: 'resources tagged or named for this client, plus its share of shared products',
          detail: `${name} (own)`,
          resources: [{ name, service: r.type || '', product: r.product || 'Extras', note: r.kind === 'bedrock' ? 'Model calls made with this client\u2019s own key.' : 'Tagged or named for this client, so charged only to them.', inr, usedBy: [{ client: r.client, inr }] }],
        });
      }
      for (const [product, items] of Object.entries(part.products)) {
        const inr = items.reduce((sum, x) => sum + x.usd, 0) * usdInr;
        if (inr <= 0) continue;
        const rule = cfg.awsProducts?.[product] ?? cfg.awsProducts?.[productUsedBy(product)];
        let splits;
        let splitBasis;
        if (rule === 'voizBilling' || rule?.by === 'voizBilling') {
          if (voizBillingTotal > 0) {
            splits = Object.entries(voizBilling).map(([c, bAmt]) => [c, bAmt / voizBillingTotal]);
            splitBasis = 'split by AWS service, then Voiz campaign billing';
          } else if (voizTotal > 0) {
            splits = Object.entries(voizMinutes).map(([c, m]) => [c, m / voizTotal]);
            splitBasis = 'split by AWS service, then Voiz call minutes (no campaign billing yet)';
            assumptions.push(`AWS ${product}: configured to split by Voiz campaign billing, falling back to Voiz call minutes until invoices are posted.`);
          } else {
            splits = [['unassigned', 1]];
            splitBasis = 'unassigned (no Voiz billing or minutes)';
            gapOnce(`AWS ${product}: split by Voiz campaign billing, but no Voiz billing or minutes are known yet, so it is unassigned.`);
          }
        } else if (rule === 'voizMinutes' || rule?.by === 'voizMinutes') {
          splits = voizTotal > 0 ? Object.entries(voizMinutes).map(([c, m]) => [c, m / voizTotal]) : [['unassigned', 1]];
          splitBasis = 'split by AWS service, then Voiz call minutes';
          if (voizTotal === 0) gapOnce(`AWS ${product}: split by Voiz call minutes, but no Voiz minutes are known yet (Voiz platform not connected and no Vobiz number marked voiz), so it is unassigned.`);
        } else if (rule && typeof rule === 'object') {
          splits = Object.entries(rule).map(([c, f]) => [c, Number(f) || 0]);
          const rest = 1 - splits.reduce((s, [, f]) => s + f, 0);
          if (rest > 0.0001) splits.push(['unassigned', rest]);
          splitBasis = 'split by AWS service, then fixed client shares';
        } else {
          splits = [['unassigned', 1]];
          splitBasis = 'unassigned';
          gapOnce(`AWS product ${product} is not mapped to a client.`);
        }
        // What this product's share is made of: each resource, each Bedrock model, or a service we hold no resources for.
        const byName = new Map();
        for (const x of items) {
          const key = `${x.label}|${x.name}`;
          const hit = byName.get(key) || { name: x.name, service: x.type || x.label, w: 0, note: x.kind === 'bedrock' ? 'Real cost of this model. Shared between products by who called it, measured from the account\u2019s Bedrock call log.' : undefined };
          hit.w += x.usd;
          byName.set(key, hit);
        }
        const productRes = [...byName.values()].filter((x) => x.w > 0);
        const resTotal = productRes.reduce((sum, r) => sum + r.w, 0);
        const usedBy = (r) => splits.filter(([, f]) => f > 0).map(([c, f]) => ({ client: target(c), inr: inr * (r.w / resTotal) * f }));
        for (const [client, f] of splits) {
          if (f <= 0) continue;
          const g = inr * f;
          const resources = resTotal > 0
            ? productRes.map((r) => ({ name: r.name, service: r.service, product, note: r.note, inr: g * (r.w / resTotal), usedBy: usedBy(r) }))
            : [];
          add(client, { id: part.kind === 'Bedrock (usage)' ? 'aws-bedrock' : 'aws-fixed', name: `AWS ${part.kind}` }, {
            grossInr: g,
            fixedInr: part.kind === 'Fixed servers and services' ? g : 0,
            creditsInr: g * creditRate,
            basis: splitBasis,
            detail: `${product} ${Math.round(f * 100)}%`,
            resources,
          });
        }
      }
    }
    if (ownNames.size) assumptions.push(`AWS charged only to one client, by tag or name: ${[...ownNames].map(([n, c]) => `${n} (${c})`).join(', ')}.`);
    for (const [product, start] of Object.entries(productStart)) {
      if ((aws.segments || [aws]).some((seg) => seg.asOf && seg.asOf < start)) assumptions.push(`AWS: ${product} started on ${start}, so it takes no AWS cost before that day.`);
    }
    serviceTotals.push({ id: 'aws', name: 'AWS', grossInr: r2(grossInr), creditsInr: r2(grossInr - netInr), basis: 'billed' });
    assumptions.push('AWS: each service\u2019s real bill is split only among the resources of that service, by size and running hours. Services without a resource list use shares measured on 26-Dec-2026. Credits are applied in proportion.');
    assumptions.push('Fixed = costs that run whether or not calls are made (AWS servers and services, Vobiz channel and number rentals). Variable = costs that grow with calls (Sarvam minutes, AWS Bedrock tokens, Vobiz calls, streaming and recordings).');
  } else {
    gaps.push(awsReason ? `AWS: ${awsReason}` : 'AWS: cost data unavailable (sign-in expired or Cost Explorer failed), so AWS is missing from every client.');
  }

  // ---- LiveKit: voice rooms & media infrastructure (variable)
  if (livekit?.status === 'ok' && Number.isFinite(Number(livekit.spendInr)) && Number(livekit.spendInr) > 0) {
    const lkSpend = Number(livekit.spendInr);
    const voizLkTotal = Object.values(voizLivekit).reduce((s, v) => s + v, 0);
    const voizBillingTotal = Object.values(voizBilling).reduce((s, v) => s + v, 0);
    const voizMinTotal = Object.values(voizMinutes).reduce((s, v) => s + v, 0);
    let lkSplits;
    let lkBasis;
    if (voizLkTotal > 0) {
      lkSplits = Object.entries(voizLivekit).map(([c, v]) => [c, v / voizLkTotal]);
      lkBasis = 'allocated by Voiz LiveKit usage share';
    } else if (voizBillingTotal > 0) {
      lkSplits = Object.entries(voizBilling).map(([c, bAmt]) => [c, bAmt / voizBillingTotal]);
      lkBasis = 'allocated by Voiz campaign billing';
    } else if (voizMinTotal > 0) {
      lkSplits = Object.entries(voizMinutes).map(([c, m]) => [c, m / voizMinTotal]);
      lkBasis = 'allocated by Voiz call minutes';
    } else if (cfg.otherServices?.livekit) {
      lkSplits = [[cfg.otherServices.livekit, 1]];
      lkBasis = 'assigned directly via config';
    } else {
      lkSplits = [['unassigned', 1]];
      lkBasis = 'unassigned';
      gaps.push('LiveKit: spend reported, but no Voiz client billing/usage is available to split it across clients.');
    }
    for (const [client, f] of lkSplits) {
      if (f <= 0) continue;
      add(client, { id: 'livekit', name: 'LiveKit' }, {
        grossInr: lkSpend * f,
        fixedInr: 0,
        basis: lkBasis,
        detail: `${Math.round(f * 100)}% of LiveKit (${livekit.spendBasis || 'manual'})`,
      });
    }
    serviceTotals.push({ id: 'livekit', name: 'LiveKit', grossInr: r2(lkSpend), creditsInr: 0, basis: livekit.spendBasis || 'manual' });
  }
  // LiveKit with no spend figure is left out on purpose (excluded from client cost for now).

  for (const o of others) {
    if (o.status !== 'ok') gaps.push(`${o.name}: not connected${o.usedBy ? ` (used by ${o.usedBy})` : ''}, so it is missing from client totals.`);
  }

  const finish = (b) => {
    const services = Array.from(b.services.values())
      .map((s) => ({ ...s, grossInr: r2(s.grossInr), creditsInr: r2(s.creditsInr), netInr: r2(s.grossInr - s.creditsInr), fixedInr: r2(s.fixedInr), variableInr: r2(s.grossInr - s.fixedInr), minutes: Math.round(s.minutes), resources: (s.resources || []).map((x) => ({ ...x, inr: r2(x.inr), usedBy: (x.usedBy || []).map((u) => ({ clientId: u.client, client: bucket(u.client).name, inr: r2(u.inr) })).sort((p, q) => q.inr - p.inr) })).filter((x) => x.inr > 0).sort((a, b) => b.inr - a.inr) }))
      .filter((s) => s.grossInr > 0 || s.minutes > 0)
      .sort((a, z) => z.grossInr - a.grossInr);
    const grossInr = r2(services.reduce((s, x) => s + x.grossInr, 0));
    const creditsInr = r2(services.reduce((s, x) => s + x.creditsInr, 0));
    const fixedInr = r2(services.reduce((s, x) => s + x.fixedInr, 0));
    const minutes = Math.round(b.minutes);
    const campaigns = b.campaigns
      .map((c) => {
        const margin = c.billedInr !== null && c.billedInr !== undefined && c.costInr !== null ? r2(c.billedInr - c.costInr) : null;
        return {
          ...c,
          marginInr: margin,
          roiPct: margin !== null && c.costInr > 0 ? Math.round((margin / c.costInr) * 1000) / 10 : null,
          costPerMinInr: c.minutes > 0 && c.costInr !== null ? r2(c.costInr / c.minutes) : null,
        };
      })
      .sort((a, z) => (z.costInr || 0) - (a.costInr || 0));
    const revenueInr = b.revenueInr;
    const voizCostInr = b.voizCostInr;
    return {
      campaigns,
      // ROI is on the Voiz platform only: what Voiz billed the client against Voiz's own cost model for the same calls.
      // Sarvam, Interakt and other services are not billed through Voiz, so they are NOT in this figure.
      revenueInr,
      voizCostInr,
      voizNotes: b.voizNotes,
      marginInr: revenueInr !== null && voizCostInr !== null ? r2(revenueInr - voizCostInr) : null,
      roiPct: revenueInr !== null && voizCostInr > 0 ? Math.round(((revenueInr - voizCostInr) / voizCostInr) * 1000) / 10 : null,

      id: b.id,
      name: b.name,
      kind: b.kind,
      grossInr,
      creditsInr,
      netInr: r2(grossInr - creditsInr),
      fixedInr,
      variableInr: r2(grossInr - fixedInr),
      minutes,
      grossPerMinInr: minutes > 0 ? r2(grossInr / minutes) : null,
      netPerMinInr: minutes > 0 ? r2((grossInr - creditsInr) / minutes) : null,
      services,
    };
  };
  const all = Array.from(buckets.values()).map(finish);
  const order = { client: 0, internal: 1, unassigned: 2 };
  all.sort((a, z) => order[a.kind] - order[z.kind] || z.grossInr - a.grossInr);
  // Reconciliation: for each service, what the service itself shows (its card) against the sum of what we put on
  // clients. They must match; a difference is shown, never hidden.
  const svcKey = (id) => (String(id).startsWith('aws') ? 'aws' : id);
  const reconciliation = serviceTotals.map((st) => {
    const perClient = all
      .map((b) => ({ id: b.id, name: b.name, kind: b.kind, grossInr: r2(b.services.filter((x) => svcKey(x.id) === st.id).reduce((sum, x) => sum + x.grossInr, 0)) }))
      .filter((x) => x.grossInr > 0);
    const allocatedInr = r2(perClient.reduce((sum, x) => sum + x.grossInr, 0));
    return { id: st.id, name: st.name, shownInr: st.grossInr, perClient, allocatedInr, diffInr: r2(st.grossInr - allocatedInr), matches: Math.abs(st.grossInr - allocatedInr) < 1 };
  });
  const totalGross = r2(serviceTotals.reduce((s, x) => s + x.grossInr, 0));
  const totalCredits = r2(serviceTotals.reduce((s, x) => s + x.creditsInr, 0));
  return {
    period,
    buckets: all.filter((b) => b.kind !== 'unassigned' || b.grossInr > 0 || b.campaigns.length > 0),
    totals: { grossInr: totalGross, creditsInr: totalCredits, netInr: r2(totalGross - totalCredits) },
    serviceTotals,
    reconciliation,
    gaps: Array.from(new Set(gaps)),
    assumptions,
  };
}

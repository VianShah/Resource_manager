import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { computeClientBurn, clientOfResource, awsResourcesForSplit, awsSegments } from '../core/clientBurn.js';

const config = {
  clients: [
    { id: 'a', name: 'Client A' },
    { id: 'b', name: 'Client B' },
    { id: 'c', name: 'Client C' },
  ],
  sarvamAgents: { 'bad-0055': 'b' },
  vobizNumbers: { '1111': { client: 'b', via: 'sarvam' }, '2222': { client: 'a', via: 'voiz' } },
  awsProducts: { Voiz: 'voizMinutes', Kollect: { b: 1 }, Extras: { internal: 1 } },
};
const sarvam = {
  status: 'ok',
  allocation: { agents: [
    { appId: 'X-bad-0055', label: 'Dev', billedMin: 1000, costInr: 3150 },
    { appId: 'X-zzz-9999', label: 'Unknown agent', billedMin: 100, costInr: 315 },
  ] },
};
const vobiz = { status: 'ok', spendInr: 3000 };
const vobizNumbers = {
  totalCallCostInr: 1000,
  unexplainedCallCostInr: 100,
  numbers: [
    { last4: '1111', calls: 500, billedMin: 900, callCostInr: 600 },
    { last4: '2222', calls: 200, billedMin: 300, callCostInr: 300 },
  ],
};
const aws = {
  grossUsd: 100,
  netUsd: 0,
  services: [{ service: 'Amazon Bedrock', cost: 40 }, { service: 'Amazon Elastic Load Balancing', cost: 40 }, { service: 'Amazon RDS', cost: 20 }],
  resources: [
    { product: 'Voiz', service: 'bedrock', estimatedMonthlyUsd: 10 },
    { product: 'Voiz', service: 'elb', estimatedMonthlyUsd: 30 },
    { product: 'Kollect', service: 'elb', estimatedMonthlyUsd: 10 },
    { product: 'Extras', service: 'rds', estimatedMonthlyUsd: 20 },
  ],
};
const byId = (r) => Object.fromEntries(r.buckets.map((b) => [b.id, b]));

test('every rupee lands in exactly one bucket: allocated total = sum of service totals', () => {
  const r = computeClientBurn({ config, usdInr: 100, sarvam, vobiz, vobizNumbers, aws });
  const allocated = r.buckets.reduce((s, b) => s + b.grossInr, 0);
  assert.ok(Math.abs(allocated - r.totals.grossInr) < 0.05, `${allocated} vs ${r.totals.grossInr}`);
  assert.equal(r.totals.grossInr, 3465 + 3000 + 10000);
  assert.equal(r.totals.creditsInr, 10000, 'AWS credits cover all of AWS');
});

test('Sarvam per agent, Vobiz by carrier minutes (Voiz measured, rest by Sarvam agents), AWS Voiz by Voiz minutes', () => {
  // Vobiz: call cost 1,000 over 2,000 billed min = ₹0.50/min; ledger 3,000 so 2,000 is non-call. Voiz client A reports 400 min.
  const vobizN = { totalCallCostInr: 1000, totalBilledMin: 2000, numbers: [] };
  const voiz = { clients: [{ orgId: 'org-a', name: 'Voiz A', cost: { billedMin: 400, billedInr: 500, vendorCostInr: 100 }, campaigns: [], outsideCampaigns: null }], problems: [] };
  const cfg = { ...config, voizOrgs: { 'org-a': 'a' } };
  const r = computeClientBurn({ config: cfg, usdInr: 100, sarvam, vobiz, vobizNumbers: vobizN, aws, voiz });
  const b = byId(r);
  assert.equal(b.b.services.find((s) => s.id === 'sarvam-voice').grossInr, 3150);
  assert.equal(b.unassigned.services.find((s) => s.id === 'sarvam-voice').grossInr, 315);
  // Voiz A: 400 min x 0.50 = 200 call cost; plus non-call pro rata (2000 x 200/1000 = 400) = 600.
  assert.equal(b.a.services.find((s) => s.id === 'vobiz').grossInr, 600);
  assert.equal(b.a.services.find((s) => s.id === 'vobiz').minutes, 400);
  // Remaining 800 call cost goes to the Sarvam agents by billed minutes: Dev 1000 vs Unknown 100 => 727.27 / 72.73, plus non-call pro rata.
  assert.equal(Math.round(b.b.services.find((s) => s.id === 'vobiz').grossInr), Math.round((800 * (1000 / 1100)) * 3));
  assert.equal(Math.round(b.unassigned.services.find((s) => s.id === 'vobiz').grossInr), Math.round((800 * (100 / 1100)) * 3));
  // The Vobiz parts add back up to the ledger.
  const vobizSum = r.buckets.reduce((sum, x) => sum + (x.services.find((s) => s.id === 'vobiz')?.grossInr || 0), 0);
  assert.ok(Math.abs(vobizSum - 3000) < 0.05);
  // AWS Voiz share (Bedrock 40 USD, fixed 30 USD of Voiz) goes to the only client with Voiz minutes: A.
  assert.equal(b.a.services.find((s) => s.id === 'aws-bedrock').grossInr, 4000);
  assert.equal(b.a.services.find((s) => s.id === 'aws-fixed').grossInr, 3000);
  assert.equal(b.b.services.find((s) => s.id === 'aws-fixed').grossInr, 1000);
  assert.equal(b.internal.services.find((s) => s.id === 'aws-fixed').grossInr, 2000);
  assert.equal(b.a.services.find((s) => s.id === 'aws-fixed').netInr, 0, 'credits cover it');
  assert.equal(b.c.grossInr, 0);
  assert.ok(r.gaps.some((g) => g.includes('Unknown agent')));
});

test('missing data is a named gap, not a zero: no AWS, no per-number Vobiz', () => {
  const r = computeClientBurn({ config, usdInr: 100, sarvam, vobiz, vobizNumbers: null, aws: null, others: [{ name: 'Interakt', status: 'not_configured', usedBy: 'Client B' }] });
  assert.equal(byId(r).unassigned.services.find((s) => s.id === 'vobiz').grossInr, 3000);
  assert.ok(r.gaps.some((g) => /carrier minutes were unavailable/.test(g)));
  assert.ok(r.gaps.some((g) => /AWS: cost data unavailable/.test(g)));
  assert.ok(r.gaps.some((g) => /Interakt: not connected \(used by Client B\)/.test(g)));
  assert.equal(r.serviceTotals.find((s) => s.id === 'aws'), undefined);
});

test('Voiz reader: paise to rupees, vendor lines, campaigns, and the "+" in from/to sent as %2B', async () => {
  const { fetchVoizClients, readCost } = await import('../core/voizPlatform.js');
  // Real staging shape (verified 01-Dec-2026): vendorPaise / billedPaise on the cost object, vendors.speech, connectedSec.
  const cost = (billed, vendor) => ({
    activity: { dials: 100, answered: 40, connectedSec: 1800, billedMinutes: 45 },
    vendors: { aws: { lines: [], paise: vendor * 60 }, livekit: { lines: [], paise: vendor * 30 }, vobiz: { lines: [], paise: vendor * 10 }, speech: { lines: [], paise: 0 } },
    vendorPaise: vendor * 100,
    billedPaise: billed,
  });
  assert.deepEqual(readCost(cost(50000, 100)), { dials: 100, answered: 40, connectedMin: 30, billedMin: 45, firstCallAt: null, lastCallAt: null, vendors: { aws: 60, livekit: 30, vobiz: 10, sarvam: 0 }, vendorCostInr: 100, billedInr: 500 });
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push({ url: String(url), auth: opts.headers.Authorization });
    const u = new URL(String(url));
    const body = u.pathname.endsWith('/clients')
      ? { clients: [{ id: 'org1', name: 'Gamma Tractors Ltd', cost: cost(90000, 300) }] }
      : { client: { id: 'org1', cost: cost(90000, 300) }, campaigns: [{ id: 'c1', name: 'Tractor leads Nov', cost: cost(60000, 200) }, { id: 'c2', name: 'Service reminders', cost: cost(30000, 100) }] };
    return { ok: true, status: 200, json: async () => body };
  };
  const r = await fetchVoizClients({ env: { VOIZ_PLATFORM_BASE_URL: 'https://voiz.test/', VOIZ_PLATFORM_KEY: 'vzp_test' }, fetch: fetchImpl, from: '2026-11-01T00:00:00+05:30', to: '2026-12-01T00:00:00+05:30' });
  assert.ok(seen[0].url.includes('from=2026-11-01T00%3A00%3A00%2B05%3A30'));
  assert.equal(seen[0].auth, 'Bearer vzp_test');
  assert.equal(r.clients.length, 1);
  assert.equal(r.clients[0].campaigns.length, 2);
  assert.equal(r.clients[0].campaigns[0].cost.billedInr, 600);
  assert.deepEqual(r.problems, []);
});

test('campaign view: Voiz campaigns with billing and ROI, Sarvam campaigns per agent, Voiz minutes split AWS Voiz', () => {
  const voiz = {
    clients: [{
      orgId: 'org1', name: 'Gamma Tractors Ltd', cost: { dials: 150, billedInr: 900, billedMin: 300, vendorCostInr: 300 },
      campaigns: [
        { id: 'c1', name: 'Tractor leads', cost: { dials: 100, answered: 40, billedMin: 200, vendorCostInr: 200, billedInr: 600, vendors: {} } },
        { id: 'c2', name: 'Service reminders', cost: { dials: 50, answered: 10, billedMin: 100, vendorCostInr: 100, billedInr: 300, vendors: {} } },
      ],
      outsideCampaigns: null,
    }],
    problems: [],
  };
  const sarvamWithCampaigns = {
    ...sarvam,
    allocation: { ...sarvam.allocation, campaigns: [{ appId: 'X-bad-0055', agentLabel: 'Dev', campaignId: 'K-1', attempts: 10, connected: 5, answered: 4, talkMin: 3, billedMin: 1000, costInr: 3150, firstDay: '2026-11-01', lastDay: '2026-11-02' }], unsplit: [] },
  };
  const cfg = { ...config, clients: [...config.clients, { id: 'gamma', name: 'TG (Gamma Tractors)' }], vobizNumbers: { '1111': { client: 'b', via: 'sarvam' } } };
  const r = computeClientBurn({ config: cfg, usdInr: 100, sarvam: sarvamWithCampaigns, vobiz, vobizNumbers, aws, voiz });
  const b = Object.fromEntries(r.buckets.map((x) => [x.id, x]));
  // "Gamma Tractors Ltd" matched to "TG (Gamma Tractors)"? No: first words differ (gamma vs tg), so it needs voizOrgs.
  assert.ok(r.gaps.some((g) => g.includes('Gamma Tractors Ltd') && g.includes('voizOrgs')));
  const r2 = computeClientBurn({ config: { ...cfg, voizOrgs: { org1: 'gamma' } }, usdInr: 100, sarvam: sarvamWithCampaigns, vobiz, vobizNumbers, aws, voiz });
  const e = r2.buckets.find((x) => x.id === 'gamma');
  assert.equal(e.revenueInr, 900);
  const c1 = e.campaigns.find((c) => c.id === 'c1');
  assert.equal(c1.marginInr, 400);
  assert.equal(c1.roiPct, 200);
  assert.equal(c1.costPerMinInr, 1);
  // All AWS Voiz goes to Gamma: the only client with Voiz minutes (Bedrock 40 USD + Voiz's fixed 30 USD).
  assert.equal(e.services.find((s) => s.id === 'aws-bedrock').grossInr, 4000);
  assert.equal(e.services.find((s) => s.id === 'aws-fixed').grossInr, 3000);
  // Client ROI = Voiz billed 900 vs Voiz's own cost 300 (not vs total burn, which includes services Voiz does not bill).
  assert.equal(e.voizCostInr, 300);
  assert.equal(e.marginInr, 600);
  assert.equal(e.roiPct, 200);
  // Sarvam campaign lands on the agent's client.
  assert.equal(b.b.campaigns.find((c) => c.id === 'K-1').costInr, 3150);
  // Voiz model costs are NOT added to totals (no double counting).
  assert.equal(r2.totals.grossInr, 3465 + 3000 + 10000);
});

test('reconciliation: each service total equals the sum placed on clients (Vobiz included), campaigns carry IST dates', () => {
  const voiz = {
    clients: [{
      orgId: 'org-a', name: 'Voiz A', cost: { dials: 10, billedMin: 400, billedInr: 500, vendorCostInr: 100 },
      campaigns: [{ id: 'k1', name: 'Newer', cost: { dials: 5, answered: 2, billedMin: 100, vendorCostInr: 50, billedInr: 70, vendors: {}, firstCallAt: '2026-11-29T20:00:00.000Z', lastCallAt: '2026-11-30T20:00:00.000Z' } }],
      outsideCampaigns: null,
    }],
    problems: [],
  };
  const r = computeClientBurn({ config: { ...config, voizOrgs: { 'org-a': 'a' } }, usdInr: 100, sarvam, vobiz, vobizNumbers: { totalCallCostInr: 1000, totalBilledMin: 2000, numbers: [] }, aws, voiz });
  const rec = Object.fromEntries(r.reconciliation.map((x) => [x.id, x]));
  assert.equal(rec.vobiz.shownInr, 3000);
  assert.equal(rec.vobiz.matches, true, `off by ${rec.vobiz.diffInr}`);
  assert.equal(rec['sarvam-voice'].matches, true);
  assert.equal(rec.aws.matches, true);
  // 20:00 UTC on 30 Nov is 01:30 IST on 1 Dec: the campaign's last call is dated by the IST day.
  const camp = r.buckets.find((b) => b.id === 'a').campaigns.find((c) => c.id === 'k1');
  assert.equal(camp.lastActivity, '2026-12-01');
  assert.equal(camp.firstActivity, '2026-11-30');
});

test('AWS month query: one whole UTC month by service, gross (without credits) and net (with credits)', async () => {
  const { CostService } = await import('../core/costService.js');
  const calls = [];
  const fakeClient = {
    send: async (cmd) => {
      const input = cmd.input;
      calls.push(input);
      const withoutCredits = Boolean(input.Filter); // the "Not Credit/Refund" filter = gross
      return { ResultsByTime: [{ Groups: [
        { Keys: ['Amazon Bedrock'], Metrics: { UnblendedCost: { Amount: withoutCredits ? '40.004' : '0' } } },
        { Keys: ['Amazon RDS'], Metrics: { UnblendedCost: { Amount: withoutCredits ? '60' : '0' } } },
        { Keys: ['Tiny'], Metrics: { UnblendedCost: { Amount: '0.0004' } } },
      ] }] };
    },
  };
  const svc = new CostService({ ceClientFactory: () => fakeClient, cacheFilePath: '/nonexistent/none.json' });
  const m = await svc.getMonthCosts({ month: '2026-11', accountId: 'acct' });
  assert.deepEqual(calls.map((c) => [c.TimePeriod.Start, c.TimePeriod.End, c.Granularity]), [['2026-11-01', '2026-12-01', 'MONTHLY'], ['2026-11-01', '2026-12-01', 'MONTHLY']]);
  assert.equal(m.grossUsd, 100);
  assert.equal(m.netUsd, 0);
  assert.deepEqual(m.services, [{ service: 'Amazon RDS', cost: 60 }, { service: 'Amazon Bedrock', cost: 40 }]);
  await svc.getMonthCosts({ month: '2026-11', accountId: 'acct' });
  assert.equal(calls.length, 2, 'second request is served from cache');
  await assert.rejects(() => svc.getMonthCosts({ month: '2026-13' }), /YYYY-MM/);
});

test('fixed vs variable per client: AWS servers and Vobiz rentals are fixed; Sarvam, Bedrock, Vobiz calls are variable', () => {
  // Vobiz ledger 3,000 = call cost 1,000 + 2,000 non-call, of which 1,500 are rentals (fixed).
  const vobizFV = { status: 'ok', spendInr: 3000, allocation: { ledger: { fixedInr: 1500, variableInr: 1500 } } };
  const voiz = { clients: [{ orgId: 'org-a', name: 'Voiz A', cost: { dials: 10, billedMin: 400, billedInr: 500, vendorCostInr: 100 }, campaigns: [], outsideCampaigns: null }], problems: [] };
  const r = computeClientBurn({ config: { ...config, voizOrgs: { 'org-a': 'a' } }, usdInr: 100, sarvam, vobiz: vobizFV, vobizNumbers: { totalCallCostInr: 1000, totalBilledMin: 2000, numbers: [] }, aws, voiz });
  const b = byId(r);
  // Client A Vobiz: call 200 of 1,000 => 20% of the rentals = 300 fixed; the rest of its 600 is variable.
  const vobA = b.a.services.find((s) => s.id === 'vobiz');
  assert.equal(vobA.grossInr, 600);
  assert.equal(vobA.fixedInr, 300);
  assert.equal(vobA.variableInr, 300);
  // Bedrock is variable, AWS servers and services are fixed; Sarvam is all variable.
  assert.equal(b.a.services.find((s) => s.id === 'aws-bedrock').fixedInr, 0);
  assert.equal(b.a.services.find((s) => s.id === 'aws-fixed').variableInr, 0);
  assert.equal(b.b.services.find((s) => s.id === 'sarvam-voice').fixedInr, 0);
  // Per client: fixed + variable = gross, and fixed over all buckets = AWS fixed (60 USD x 100) + Vobiz rentals 1,500.
  for (const x of r.buckets) assert.ok(Math.abs(x.fixedInr + x.variableInr - x.grossInr) < 0.02, x.id);
  const fixedAll = r.buckets.reduce((s, x) => s + x.fixedInr, 0);
  assert.ok(Math.abs(fixedAll - (6000 + 1500)) < 0.05, `fixed ${fixedAll}`);
  // Without the ledger breakdown, Vobiz is shown as variable and the gap says so.
  const r2 = computeClientBurn({ config: { ...config, voizOrgs: { 'org-a': 'a' } }, usdInr: 100, sarvam, vobiz: { status: 'ok', spendInr: 3000 }, vobizNumbers: { totalCallCostInr: 1000, totalBilledMin: 2000, numbers: [] }, aws, voiz });
  assert.equal(byId(r2).a.services.find((s) => s.id === 'vobiz').fixedInr, 0);
  assert.ok(r2.gaps.some((g) => /rentals separately/.test(g)));
});

test('product figures for a finished month: last day counts as complete, 7 days end on the last day, no month-end projection', async () => {
  const { productPeriods } = await import('../../frontend/src/utils/periods.js');
  const daily = Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, total: 10, Voiz: 4 }));
  const live = productPeriods([...daily.slice(0, 29), { date: '2026-11-30', total: 0, Voiz: 0 }], 'Voiz', 120);
  assert.equal(live.latestDate, '2026-11-29', 'a still-running month with nothing posted today leads with yesterday');
  const done = productPeriods(daily, 'Voiz', 120, { final: true });
  assert.deepEqual(done, { monthEndUsd: null, latestDate: '2026-11-30', latestUsd: 4, latestIsToday: false, last7Usd: 28, monthUsd: 120 });
});

test('per-DID Vobiz mapping (Alpha/Beta/Gamma), Voiz campaign billing split for AWS, and LiveKit allocation', () => {
  const didCfg = {
    clients: [
      { id: 'alpha', name: 'Alpha' },
      { id: 'beta', name: 'Beta' },
      { id: 'gamma', name: 'TG (Gamma Tractors)' },
    ],
    vobizNumbers: {
      '8081': { client: 'alpha', number: '+910000008081' },
      '4611': { client: 'alpha', number: '+910000004611' },
      '5149': { client: 'alpha', number: '+910000005149' },
      '4202': { client: 'beta', number: '+910000004202' },
      '4709': { client: 'gamma', number: '+910000004709' },
    },
    awsProducts: { Voiz: 'voizBilling', Kollect: { alpha: 1 }, Extras: { internal: 1 } },
    voizOrgs: { 'org-alpha': 'alpha', 'org-gamma': 'gamma' },
  };
  const vobizLedger = { status: 'ok', spendInr: 2000, allocation: { ledger: { fixedInr: 500, variableInr: 1500 } } };
  const didNumbers = {
    totalCallCostInr: 1000,
    totalBilledMin: 1500,
    numbers: [
      { last4: '8081', calls: 200, billedMin: 400, callCostInr: 300 },
      { last4: '4611', calls: 100, billedMin: 200, callCostInr: 200 },
      { last4: '4202', calls: 150, billedMin: 300, callCostInr: 250 },
      { last4: '4709', calls: 150, billedMin: 300, callCostInr: 250 },
    ],
  };
  const voizData = {
    clients: [
      {
        orgId: 'org-alpha',
        name: 'Alpha',
        cost: { billedMin: 100, billedInr: 3000, vendorCostInr: 600, vendors: { livekit: 150 } },
        campaigns: [{ id: 'c1', name: 'Alpha EMI', cost: { billedMin: 100, billedInr: 3000, vendorCostInr: 600, vendors: { livekit: 150 } } }],
        outsideCampaigns: null,
      },
      {
        orgId: 'org-gamma',
        name: 'Gamma',
        cost: { billedMin: 300, billedInr: 1000, vendorCostInr: 200, vendors: { livekit: 50 } },
        campaigns: [{ id: 'c2', name: 'Tractor', cost: { billedMin: 300, billedInr: 1000, vendorCostInr: 200, vendors: { livekit: 50 } } }],
        outsideCampaigns: null,
      },
    ],
    problems: [],
  };
  const livekit = { status: 'ok', spendInr: 800, spendBasis: 'manual' };
  const awsVoizOnly = {
    grossUsd: 40,
    netUsd: 40,
    services: [{ service: 'Amazon Bedrock', cost: 20 }, { service: 'Amazon ECS', cost: 20 }],
    resources: [
      { product: 'Voiz', service: 'bedrock', estimatedMonthlyUsd: 20 },
      { product: 'Voiz', service: 'ecs', estimatedMonthlyUsd: 20 },
    ],
  };
  const r = computeClientBurn({ config: didCfg, usdInr: 100, vobiz: vobizLedger, vobizNumbers: didNumbers, aws: awsVoizOnly, livekit, voiz: voizData });
  const b = byId(r);
  // Vobiz DIDs: Alpha gets 500/1000 of call cost -> 1000 total; Beta gets 250/1000 -> 500; Gamma gets 250/1000 -> 500.
  assert.equal(b.alpha.services.find((s) => s.id === 'vobiz').grossInr, 1000);
  assert.equal(b.alpha.services.find((s) => s.id === 'vobiz').minutes, 600);
  assert.equal(b.beta.services.find((s) => s.id === 'vobiz').grossInr, 500);
  assert.equal(b.gamma.services.find((s) => s.id === 'vobiz').grossInr, 500);
  // AWS Voiz split by campaign billing (3000 vs 1000 => 75% Alpha, 25% Gamma), NOT minutes (25% vs 75%).
  assert.equal(b.alpha.services.find((s) => s.id === 'aws-bedrock').grossInr, 1500);
  assert.equal(b.gamma.services.find((s) => s.id === 'aws-bedrock').grossInr, 500);
  assert.equal(b.alpha.services.find((s) => s.id === 'aws-fixed').grossInr, 1500);
  assert.equal(b.gamma.services.find((s) => s.id === 'aws-fixed').grossInr, 500);
  // LiveKit split by Voiz LiveKit usage share (150 vs 50 => 75% Alpha, 25% Gamma).
  assert.equal(b.alpha.services.find((s) => s.id === 'livekit').grossInr, 600);
  assert.equal(b.gamma.services.find((s) => s.id === 'livekit').grossInr, 200);
  // Reconciliation passes for all services including LiveKit & Vobiz.
  assert.equal(r.reconciliation.every((x) => x.matches), true);
  assert.equal(r.totals.grossInr, 2000 + 4000 + 800);
});

test('Voiz speech line: added for every Voiz org (client, internal, unmapped) and reconciles to the Voiz total', () => {
  const org = (orgId, name, speech, campaignsSpeech = []) => ({
    orgId, name,
    cost: { dials: 10, billedMin: 10, billedInr: 50, vendorCostInr: 30, vendors: { aws: 5, livekit: 4, vobiz: 2, sarvam: speech } },
    campaigns: campaignsSpeech.map((sp, i) => ({ id: `c${i}`, name: `C${i}`, cost: { dials: 1, billedMin: 1, vendorCostInr: 1, billedInr: 2, vendors: { sarvam: sp } } })),
    outsideCampaigns: null,
  });
  const voiz = { clients: [org('o-a', 'Voiz A', 120), org('o-dev', 'Predixion Dev', 8), org('o-x', 'Unknown Org', 5), { ...org('o-b', 'Client B org', null, [3, 4]), cost: { dials: 2, billedMin: 2, billedInr: 4, vendorCostInr: 2, vendors: {} } }], problems: [] };
  const cfg = { ...config, voizOrgs: { 'o-a': 'a', 'o-dev': 'internal', 'o-b': 'b' } };
  const r = computeClientBurn({ config: cfg, usdInr: 100, voiz });
  const line = (id) => r.buckets.find((b) => b.id === id)?.services.find((s) => s.id === 'voiz-speech');
  assert.equal(line('a').grossInr, 120);
  assert.equal(line('internal').grossInr, 8);
  assert.equal(line('unassigned').grossInr, 5);
  assert.equal(line('b').grossInr, 7, 'falls back to the sum of campaign speech when the org total is missing');
  assert.equal(line('a').fixedInr, 0, 'speech is variable');
  const rec = r.reconciliation.find((x) => x.id === 'voiz-speech');
  assert.equal(rec.shownInr, 140);
  assert.equal(rec.matches, true);
  assert.ok(!r.gaps.some((g) => /LiveKit/.test(g)), 'LiveKit is excluded without a gap');
});

test('one day: Sarvam from stored roll-ups per agent and campaign; agents without that day are listed as missing', async () => {
  const { sarvamDayAllocation } = await import('../vendors/sarvamvoice.js');
  const { VendorStore } = await import('../core/vendorStore.js');
  const os = await import('node:os');
  const p = await import('node:path');
  const store = new VendorStore({ file: p.join(os.tmpdir(), `day-${Date.now()}.json`) });
  await store.setDaily('sarvam-voice', 'App-71416bad-0055', '2026-11-29', { v: 4, attempts: 100, connected: 30, answered: 20, seconds: 900, billableMin: 25, billedUnits: 35, campaigns: { 'K-1': { attempts: 60, connected: 20, answered: 15, seconds: 600, billedUnits: 25 }, none: { attempts: 40, connected: 10, answered: 5, seconds: 300, billedUnits: 10 } } });
  const r = await sarvamDayAllocation({ env: { SARVAM_APP_IDS: 'App-71416bad-0055,App-942dce58-6fdd', SARVAM_VOICE_RATE_INR_PER_MIN: '3.15', SARVAM_AGENT_LABELS: '71416bad-0055=Dev;942dce58-6fdd=Main' }, store, day: '2026-11-29' });
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.missing, ['Main']);
  assert.equal(r.allocation.agents[0].costInr, 78.75); // 25 talk units x 3.15; the 10 zero-second connects are free
  assert.deepEqual(r.allocation.campaigns.map((c) => [c.campaignId, c.costInr]), [['K-1', 63], ['none', 15.75]]);
  const none = await sarvamDayAllocation({ env: { SARVAM_APP_IDS: 'App-x', SARVAM_VOICE_RATE_INR_PER_MIN: '3.15' }, store, day: '2026-11-29' });
  assert.equal(none.status, 'missing');
});

test('one day: Vobiz ledger with rentals as fixed, and call cost per caller ID', async () => {
  const { vobizDay } = await import('../vendors/vobiz.js');
  const seen = [];
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    seen.push(u.pathname + u.search);
    let body;
    if (u.pathname.endsWith('/transactions')) body = { summary: { total_debit: 1000, by_reference_type: [{ reference_type: 'cdr', total_debit: 400 }, { reference_type: 'channel_rental', total_debit: 500 }, { reference_type: 'recording', total_debit: 100 }] } };
    else if (u.searchParams.get('from_number') === '919990008081') body = { summary: { totalCalls: 30, answeredCalls: 10, total_billable_seconds: 1200, total_cost: 300 } };
    else if (u.searchParams.get('from_number')) body = { summary: { totalCalls: 0 } };
    else body = { data: [{ caller_id_number: '919990008081', call_direction: 'outbound' }], summary: { totalCalls: 40, total_billable_seconds: 1800, total_cost: 400 } };
    return { ok: true, status: 200, json: async () => body };
  };
  const r = await vobizDay({ env: { VOBIZ_AUTH_ID: 'MA_T', VOBIZ_AUTH_TOKEN: 'tok' }, fetch: fetchImpl, store: null, day: '2026-11-29' });
  assert.deepEqual(r.vendor, { status: 'ok', spendInr: 1000, allocation: { ledger: { fixedInr: 500, variableInr: 500 } } });
  assert.deepEqual(r.numbers.numbers, [{ last4: '8081', calls: 30, answered: 10, billedMin: 20, callCostInr: 300 }]);
  assert.equal(r.numbers.unexplainedCallCostInr, 100);
  assert.ok(seen.some((s) => s.includes('start_date=2026-11-29&end_date=2026-11-30')));
  assert.ok(seen.some((s) => s.includes('from_date=2026-11-29T00%3A00%3A00%2B05%3A30')));
});

test('an AWS resource belongs to a client only when its tags or name mention that one client', () => {
  const cfg = { clients: [{ id: 'alpha' }, { id: 'beta' }], awsClientTags: { 'alphacorp': 'alpha' } };
  assert.equal(clientOfResource(cfg, { name: 'alpha-collections-db' }), 'alpha');
  assert.equal(clientOfResource(cfg, { name: 'db-1', tags: { Service: 'kollect - Beta collection db' } }), 'beta');
  assert.equal(clientOfResource(cfg, { name: 'alpha-db', tags: { Client: 'beta' } }), 'beta', 'a tag beats the name');
  assert.equal(clientOfResource(cfg, { name: 'x', tags: { 'Cost-Center': 'AlphaCorp' } }), 'alpha', 'alias');
  assert.equal(clientOfResource(cfg, { name: 'vpn', tags: { Schedule: 'alpha-midnight', Project: 'shared' } }), null, 'a timetable tag is not an owner');
  assert.equal(clientOfResource(cfg, { name: 'x', tags: { Client: 'alpha,beta' } }), null, 'two clients = shared');
  assert.equal(clientOfResource(cfg, { name: 'alphabet-db' }), null, 'whole words only');
  assert.equal(clientOfResource(cfg, { name: 'kollect-v1-db-a', tags: { Product: 'Kollect' } }), null);
});

test('AWS: a client\'s own resource is charged only to them; the rest of the product is split as before', () => {
  const resources = awsResourcesForSplit(config, [
    { name: 'c-collections-db', product: 'Kollect', service: 'rds', estimatedMonthlyUsd: 20, tags: { Secret: 'x' } },
    { name: 'kollect-db', product: 'Kollect', service: 'rds', estimatedMonthlyUsd: 30 },
    { name: 'shared', product: 'Extras', service: 'ec2', estimatedMonthlyUsd: 50 },
  ]);
  assert.equal(resources[0].tags, undefined);
  const r = computeClientBurn({ config, usdInr: 100, aws: { grossUsd: 200, netUsd: 200, services: [{ service: 'Amazon RDS', cost: 100 }, { service: 'Amazon EC2', cost: 100 }], resources } });
  const fixed = (id) => byId(r)[id].services.find((s) => s.id === 'aws-fixed')?.grossInr || 0;
  assert.equal(fixed('c'), 4000);
  assert.equal(fixed('b'), 6000);
  assert.equal(fixed('internal'), 10000);
  assert.ok(Math.abs(r.buckets.reduce((s, b) => s + b.grossInr, 0) - 20000) < 0.05, 'nothing lost or counted twice');
  assert.ok(r.assumptions.some((a) => a.includes('c-collections-db')));
});

test('AWS: a product takes no cost for days before it started, and a range across the start is split by day', () => {
  const productStart = { Kollect: '2026-11-01' };
  const days = [
    { date: '2026-10-31', total: 100, services: { 'Amazon RDS': 50, 'Amazon EC2': 50 } },
    { date: '2026-11-01', total: 100, services: { 'Amazon RDS': 50, 'Amazon EC2': 50 } },
  ];
  const segments = awsSegments(days, productStart);
  assert.equal(segments.length, 2);
  const resources = awsResourcesForSplit(config, [
    { name: 'kollect-db', product: 'Kollect', service: 'rds', estimatedMonthlyUsd: 50 },
    { name: 'shared', product: 'Extras', service: 'ec2', estimatedMonthlyUsd: 50 },
  ]);
  const base = { config, usdInr: 100, productStart };
  const fixed = (r, id) => byId(r)[id].services.find((s) => s.id === 'aws-fixed')?.grossInr || 0;
  const range = computeClientBurn({ ...base, aws: { grossUsd: 200, netUsd: 200, services: [], segments, resources } });
  assert.equal(fixed(range, 'b'), 5000);
  assert.equal(fixed(range, 'internal'), 15000);
  const october = computeClientBurn({ ...base, aws: { grossUsd: 100, netUsd: 100, services: [{ service: 'Amazon RDS', cost: 100 }], asOf: '2026-10-31', resources } });
  assert.equal(fixed(october, 'b'), 0);
  assert.equal(fixed(october, 'internal'), 10000);
});

test('product view: earlier days give nothing to a product that had not started', async () => {
  const { ProductClassifier } = await import('../core/productClassifier.js');
  const s = new ProductClassifier().summarizeByProduct({
    resources: [{ product: 'Kollect', service: 'rds', estimatedMonthlyUsd: 50 }, { product: 'Voiz', service: 'ecs', estimatedMonthlyUsd: 50 }],
    costData: { mtdTotal: 100, historicalDailySpend: [{ date: '2026-10-31', total: 10 }, { date: '2026-11-01', total: 10 }], monthlyHistory: [{ month: '2026-10', total: 10 }, { month: '2026-11', total: 10 }] },
  });
  assert.deepEqual(s.historicalDailyProductSpend.map((d) => [d.Kollect, d.Voiz]), [[0, 10], [5, 5]]);
  assert.deepEqual(s.monthlyProductHistory.map((d) => [d.Kollect, d.Voiz]), [[0, 10], [5, 5]]);
});

test('VOIZ_CAMPAIGNS_ONLY: calls without a campaign leave Voiz cost, billed and profit; real bills do not move', async () => {
  const { fetchVoizClients, campaignsOnlyDates } = await import('../core/voizPlatform.js');
  const { voizClientId } = await import('../core/clientBurn.js');
  assert.equal(campaignsOnlyDates('a:2026-12-01').problems.length, 1);
  assert.equal(campaignsOnlyDates('').rules.length, 0);
  const cost = (dials, billed, vendor) => ({
    activity: { dials, answered: dials, connectedSec: 60 * dials, billedMinutes: dials },
    vendors: { aws: { paise: vendor * 50 }, vobiz: { paise: vendor * 20 }, speech: { paise: vendor * 30 }, livekit: { paise: 0 } },
    vendorPaise: vendor * 100, billedPaise: billed * 100,
  });
  // 5 calls a day without a campaign (cost 20, billed 10), plus one campaign of 100 calls (cost 200, billed 300).
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    const days = (Date.parse(u.searchParams.get('to')) - Date.parse(u.searchParams.get('from'))) / 86_400_000;
    const all = cost(100 + 5 * days, 300 + 10 * days, 200 + 20 * days);
    const body = u.pathname.endsWith('/clients')
      ? { clients: [{ id: 'org-a', name: 'Voiz A', cost: all }] }
      : { client: { id: 'org-a', cost: all }, campaigns: [{ id: 'c1', name: 'Leads', cost: cost(100, 300, 200) }], outsideCampaigns: cost(5 * days, 10 * days, 20 * days) };
    return { ok: true, status: 200, json: async () => body };
  };
  const cfg = { ...config, voizOrgs: { 'org-a': 'a' } };
  const run = async (from, to, rule) => {
    const voiz = await fetchVoizClients({ env: { VOIZ_PLATFORM_BASE_URL: 'https://voiz.test', VOIZ_PLATFORM_KEY: 'vzp_test', VOIZ_CAMPAIGNS_ONLY: rule }, fetch: fetchImpl, from: `${from}T00:00:00+05:30`, to: `${to}T00:00:00+05:30`, clientOf: (org) => voizClientId(cfg, org) });
    const r = computeClientBurn({ config: cfg, usdInr: 100, sarvam, vobiz, vobizNumbers, aws, voiz });
    return { r, a: r.buckets.find((x) => x.id === 'a') };
  };
  const outside = (a) => a.campaigns.find((c) => c.id === 'outside');
  const rule = 'a:2026-12-01:2026-12-25';

  // Whole range inside the dates: campaigns only.
  const plain = await run('2026-12-01', '2026-12-26', '');
  const hidden = await run('2026-12-01', '2026-12-26', rule);
  assert.equal(plain.a.voizCostInr, 700);
  assert.equal(outside(plain.a).dials, 125);
  assert.equal(outside(hidden.a), undefined);
  assert.deepEqual([hidden.a.voizCostInr, hidden.a.revenueInr, hidden.a.marginInr], [200, 300, 100]);
  assert.equal(hidden.a.voizNotes.length, 1);
  // Every client's real total is the same with and without the setting.
  const totals = (r) => r.buckets.map((x) => [x.id, x.grossInr]);
  assert.deepEqual(totals(hidden.r), totals(plain.r));

  // The month view runs past the end date: only 26 to 31 Dec are shown.
  const month = await run('2026-12-01', '2027-01-01', rule);
  assert.deepEqual([outside(month.a).dials, outside(month.a).costInr, outside(month.a).billedInr], [30, 120, 60]);
  assert.deepEqual([month.a.voizCostInr, month.a.revenueInr], [320, 360]);

  // Before, after, and other clients: untouched.
  assert.equal(outside((await run('2026-11-20', '2026-12-01', rule)).a).dials, 55);
  assert.equal(outside((await run('2026-12-26', '2026-12-28', rule)).a).dials, 10);
  assert.equal(outside((await run('2026-12-01', '2026-12-26', 'b:2026-12-01:2026-12-25')).a).dials, 125);
});

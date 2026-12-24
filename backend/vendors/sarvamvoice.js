import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RATES = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../config/sarvam-voice-rates.json'), 'utf8'));

/**
 * Sarvam VOICE AGENTS (separate from the Sarvam API platform). Reads every dial attempt from the
 * analytics API and rolls it up per day; nothing personal is stored (only counts, minutes, hours).
 *   GET https://apps.sarvam.ai/api/analytics/v1/{org}/{workspace}/{app}/attempts  (header X-API-Key)
 * Docs: https://docs.sarvam.ai/voice-agents/api/analytics/overview.md
 * There is NO cost field in the API. Cost is ESTIMATED = ceil(seconds/60) x per-minute rate for
 * connected calls (unanswered/failed are free per the pricing page). Telephony is extra and is
 * shown on the Vobiz card, so it is NOT added here (no double counting).
 * The response envelope and paging behaviour are inferred from the docs (UNVERIFIED), so several
 * shapes are accepted. Finished days are cached; only today is re-fetched, and at most
 * BACKFILL_PER_RUN missing past days are loaded per refresh so a refresh stays quick.
 */
const PAGE = 1000;
const MAX_PAGES_PER_DAY = 60;
const BACKFILL_PER_RUN = 3;
const IST_MS = 330 * 60_000;
const TODAY_REFRESH_MS = 5 * 60_000; // Sarvam documents no rate limit for this API, so be gentle
// Sarvam DID answer 429 (28-Nov-2026) when we asked too fast, so: space requests out, honour Retry-After, and keep
// showing what is already loaded instead of failing the whole card.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let pausedUntil = 0;
export function resetSarvamPause() { pausedUntil = 0; } // for tests

export const istDay = (date) => new Date(date.getTime() + IST_MS).toISOString().slice(0, 10);
/** Sarvam documents start_datetime as UTC but real responses can omit the zone marker; treat bare timestamps as UTC. */
export const parseTs = (value) => {
  let s = String(value ?? '');
  if (s && !/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) s += 'Z';
  return new Date(s).getTime();
};
const istHour = (iso) => {
  const t = parseTs(iso);
  return Number.isFinite(t) ? new Date(t + IST_MS).getUTCHours() : null;
};
const AGG_VERSION = 4; // bump when the roll-up logic changes so cached days are recomputed (3: added "answered"; 4: per-campaign split)

export function ratePerMinute(env, rates = RATES) {
  const override = Number(env.SARVAM_VOICE_RATE_INR_PER_MIN);
  if (Number.isFinite(override) && override > 0) return { inr: override, basis: 'your configured rate' };
  const plan = String(env.SARVAM_VOICE_PLAN || 'payg').toLowerCase();
  const inr = rates.plans[plan];
  if (!inr) throw new Error(`Unknown SARVAM_VOICE_PLAN "${plan}". Use one of: ${Object.keys(rates.plans).join(', ')}`);
  return { inr, basis: `${plan} plan list price` };
}

/** Roll one day's attempts into counts, billable minutes and an IST hour histogram. Pure function. */
export function aggregateAttempts(rows, rateInr) {
  const agg = {
    v: AGG_VERSION,
    rate: rateInr, // cached days priced at another rate are recomputed
    // connected = Sarvam's connection status; answered = connected AND someone actually talked (duration > 0).
    // Cross-checked against Kollect on 28-Nov-2026: "connected" runs up to ~2-3x the calls with real talk time.
    attempts: 0, connected: 0, answered: 0, seconds: 0, billableMin: 0, costInr: 0,
    outboundOutsideWindow: 0, status: {}, hourly: Array.from({ length: 24 }, (_, h) => ({ hour: h, attempts: 0, connected: 0 })),
    campaigns: {}, // campaign_id -> { attempts, connected, answered, seconds, billedUnits }; "none" = calls outside a campaign
  };
  for (const r of rows) {
    agg.attempts += 1;
    const cid = String(r.campaign_id || 'none');
    const camp = (agg.campaigns[cid] ||= { attempts: 0, connected: 0, answered: 0, seconds: 0, billedUnits: 0 });
    camp.attempts += 1;
    const connected = String(r.connectivity_status || 'connected').toLowerCase() === 'connected';
    const hour = istHour(r.start_datetime || r.attempted_at);
    if (hour !== null) {
      agg.hourly[hour].attempts += 1;
      if (connected) agg.hourly[hour].connected += 1;
      const outbound = String(r.channel_direction || 'outbound').toLowerCase() === 'outbound';
      if (outbound && (hour < 8 || hour >= 19)) agg.outboundOutsideWindow += 1;
    }
    if (connected) {
      agg.connected += 1;
      const secs = Math.max(0, Number(r.duration_in_seconds ?? r.duration) || 0);
      agg.seconds += secs;
      if (secs > 0) agg.answered += 1;
      const talkUnits = Math.ceil(secs / RATES.billingUnitSeconds); // what we cost: 0 for a zero-second call
      agg.billableMin += talkUnits;
      const units = Math.max(1, Math.ceil(secs / RATES.billingUnitSeconds)); // stored with one unit per zero-second call; billedUnits() takes those off
      agg.billedUnits = (agg.billedUnits || 0) + units;
      camp.connected += 1; camp.seconds += secs; camp.billedUnits += units; if (secs > 0) camp.answered += 1;
      if (hour !== null) { const hb = agg.hourly[hour]; hb.units = (hb.units || 0) + units; if (secs > 0) hb.answered = (hb.answered || 0) + 1; }
      agg.costInr += talkUnits * rateInr;
    }
    const st = String(r.goal_overall_status || r.completion_status || (connected ? 'connected' : r.connectivity_status || 'unknown'));
    agg.status[st] = (agg.status[st] || 0) + 1;
  }
  agg.costInr = Math.round(agg.costInr * 100) / 100;
  return agg;
}

/** Name of the costing rule below. Saved day views carry it, so views made under an older rule can be told apart. */
export const SARVAM_COST_RULE = 'talk-time';

/** Connected calls in which nobody talked (0 seconds). */
const zeroSecond = (a) => Math.max(0, (a?.connected || 0) - (a?.answered || 0));

/**
 * Billed 60-second units for a stored day, campaign or hour: only calls with talk time, each rounded up to a minute.
 * Connected calls with 0 seconds cost nothing (decided 24-Dec-2026; VERIFY against a Sarvam invoice).
 * The stored `billedUnits` / hourly `units` still hold one unit per zero-second call, so those are taken off here.
 * That way days already stored follow the rule without a re-fetch.
 */
export const billedUnits = (a) =>
  Number.isFinite(a?.billableMin) ? a.billableMin : Math.max(0, (a?.billedUnits ?? a?.units ?? 0) - zeroSecond(a));

export const TIMELINE_DAYS = 30;

const rowsOf = (body) =>
  Array.isArray(body) ? body : body?.attempts || body?.interactions || body?.data || body?.items || body?.results || [];

/** SARVAM_AGENT_LABELS="71416bad-0055=Dev (Main book);942dce58-6fdd=Main agent" (matched on the end of the agent id). */
export function parseAgentLabels(raw) {
  return String(raw || '')
    .split(';')
    .map((pair) => pair.split('='))
    .filter(([k, v]) => k && v)
    .map(([k, v]) => [k.trim(), v.trim()]);
}
export function agentLabel(appId, labels) {
  const hit = labels.find(([k]) => appId === k || appId.endsWith(k));
  return hit ? hit[1] : `Agent …${appId.slice(-4)}`;
}

export default {
  id: 'sarvam-voice',
  name: 'Sarvam Voice Agents',
  category: 'Voice AI',
  mode: 'api',
  envKeys: ['SARVAM_APPS_API_KEY', 'SARVAM_ORG_ID', 'SARVAM_WORKSPACE_ID'],
  setup:
    'In Sarvam Voice Agents create an API key (sent as X-API-Key), then set SARVAM_APPS_API_KEY, SARVAM_ORG_ID, SARVAM_WORKSPACE_ID and SARVAM_APP_IDS (comma-separated agent IDs; "Copy agent ID" in the dashboard) in .env. Optional: SARVAM_VOICE_PLAN (payg|pro|growth|business) or SARVAM_VOICE_RATE_INR_PER_MIN.',

  async collect({ env, fetch, now, store, manual }) {
    const headers = { 'X-API-Key': env.SARVAM_APPS_API_KEY, Accept: 'application/json' };
    const org = encodeURIComponent(env.SARVAM_ORG_ID);
    const ws = encodeURIComponent(env.SARVAM_WORKSPACE_ID);
    const rate = ratePerMinute(env);
    const warnings = [];
    const notes = [];

    let appIds = String(env.SARVAM_APP_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (appIds.length === 0) {
      const resp = await fetch(`https://apps.sarvam.ai/api/app-authoring/v1/orgs/${org}/workspaces/${ws}/deployments?limit=100`, { headers });
      if (!resp.ok) throw new Error(`Sarvam deployments list HTTP ${resp.status}. Set SARVAM_APP_IDS to the agent IDs instead.`);
      const body = await resp.json();
      const deployments = Array.isArray(body) ? body : body.deployments || body.data || body.items || [];
      appIds = Array.from(new Set(deployments.map((d) => d.app_id).filter(Boolean)));
      if (appIds.length === 0) throw new Error('No agents found. Set SARVAM_APP_IDS in .env.');
    }

    const gapMs = Number(env.SARVAM_REQUEST_GAP_MS ?? process.env.SARVAM_REQUEST_GAP_MS ?? 600);
    let lastRequestAt = 0;
    async function pace() {
      const wait = lastRequestAt + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastRequestAt = Date.now();
    }

    async function fetchDay(appId, day) {
      const rows = [];
      let capped = false;
      for (let page = 0; page < MAX_PAGES_PER_DAY; page += 1) {
        await pace();
        const q = new URLSearchParams({
          start_datetime: `${day}T00:00:00+05:30`,
          end_datetime: `${istDay(new Date(new Date(`${day}T00:00:00Z`).getTime() + 86_400_000))}T00:00:00+05:30`,
          limit: String(PAGE),
          offset: String(page * PAGE),
        });
        const resp = await fetch(`https://apps.sarvam.ai/api/analytics/v1/${org}/${ws}/${encodeURIComponent(appId)}/attempts?${q}`, { headers });
        if (resp.status === 401 || resp.status === 403) throw new Error(`Sarvam analytics: credentials rejected (HTTP ${resp.status})`);
        if (resp.status === 429) {
          const retryAfter = Number(resp.headers?.get?.('retry-after'));
          pausedUntil = Date.now() + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 60_000);
          const err = new Error('Sarvam analytics: rate limit hit (429)');
          err.rateLimited = true;
          throw err;
        }
        if (!resp.ok) throw new Error(`Sarvam analytics: HTTP ${resp.status}`);
        const batch = rowsOf(await resp.json());
        rows.push(...batch);
        if (batch.length < PAGE) return { rows, capped };
      }
      capped = true;
      return { rows, capped };
    }

    const today = istDay(now);
    const monthStart = `${today.slice(0, 7)}-01`;
    const plusDays = (iso, n) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
    // Load this month AND the last 30 days (the timeline; it also covers the 7 complete days before today).
    const windowStart = plusDays(today, -(TIMELINE_DAYS - 1));
    const firstDay = windowStart < monthStart ? windowStart : monthStart;
    const days = [];
    for (let d = firstDay; d <= today; d = plusDays(d, 1)) days.push(d);

    const perAgent = [];
    let missingDays = 0;
    let throttled = Date.now() < pausedUntil; // Sarvam told us to wait: show what we have and try again later
    for (const appId of appIds) {
      const cached = await store.getDaily('sarvam-voice', appId);
      // A day needs (re)fetching if it is missing, was computed by older logic, or was saved WHILE it was still in
      // progress (a partial day stays short forever otherwise: this undercounted 27-Nov by ~17%). Stale days are
      // KEPT on screen until the fresh copy arrives, so a rate limit never blanks the card.
      const isStale = (day) => cached[day].v !== AGG_VERSION || istDay(new Date(cached[day].fetchedAt || 0)) <= day;
      const needs = days.filter((d) => d !== today && (!cached[d] || isStale(d))).sort().reverse();
      const todayAge = cached[today]?.fetchedAt ? now.getTime() - new Date(cached[today].fetchedAt).getTime() : Infinity;
      const fetchNow = throttled ? [] : [...(todayAge > TODAY_REFRESH_MS ? [today] : []), ...needs.slice(0, BACKFILL_PER_RUN)];
      const fetched = new Set();
      for (const day of fetchNow) {
        let result;
        try {
          result = await fetchDay(appId, day);
        } catch (err) {
          if (err.rateLimited) { throttled = true; break; }
          throw err;
        }
        const agg = aggregateAttempts(result.rows, rate.inr);
        if (result.capped) agg.capped = true;
        agg.fetchedAt = now.toISOString();
        cached[day] = agg;
        fetched.add(day);
        await store.setDaily('sarvam-voice', appId, day, agg);
      }
      missingDays += needs.filter((d) => !fetched.has(d)).length;
      perAgent.push({ appId, daily: cached });
    }
    // Cost is always recomputed from billable units at the CURRENT rate, so a rate change never leaves old prices behind.
    const costOf = (a) => billedUnits(a) * rate.inr;

    // Roll up: this month, today, the 7 complete days before today, per agent, and today's hour chart.
    // "Talk time" = the sum of each connected call's duration (what was actually spoken).
    // "Billable minutes" = each call with talk time rounded UP to whole minutes.
    const blank = () => ({ attempts: 0, connected: 0, answered: 0, seconds: 0, billableMin: 0, costInr: 0 });
    const add = (t, a) => {
      t.attempts += a.attempts || 0; t.connected += a.connected || 0; t.answered += a.answered || 0;
      t.seconds += a.seconds || 0; t.billableMin += billedUnits(a); t.costInr += costOf(a);
    };
    const round2 = (n) => Math.round(n * 100) / 100;
    const mins = (s) => Math.round((s || 0) / 60);
    const sum = { ...blank(), outside: 0 };
    const todaySum = blank();
    const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, attempts: 0, connected: 0 }));
    const byDayAll = new Map(); // every loaded day, including the end of last month
    const monthByDay = new Map();
    const labels = parseAgentLabels(env.SARVAM_AGENT_LABELS);
    const agents = [];
    const campaignMap = new Map(); // `${appId}|${campaignId}` -> month totals
    const unsplit = new Map(); // appId -> month cost from days cached before the campaign split existed
    for (const { appId, daily } of perAgent) {
      const ag = { appId, label: agentLabel(appId, labels), month: blank(), today: blank() };
      agents.push(ag);
      for (const [day, a] of Object.entries(daily)) {
        if (day > today) continue; // viewing a past month: later days are not part of it
        byDayAll.set(day, (byDayAll.get(day) || 0) + costOf(a));
        if (day < monthStart) continue;
        if (a.campaigns) {
          for (const [cid, c] of Object.entries(a.campaigns)) {
            const key = `${appId}|${cid}`;
            const t = campaignMap.get(key) || { appId, campaignId: cid, attempts: 0, connected: 0, answered: 0, seconds: 0, billedUnits: 0, firstDay: day, lastDay: day };
            t.attempts += c.attempts; t.connected += c.connected; t.answered += c.answered; t.seconds += c.seconds; t.billedUnits += billedUnits(c);
            if (day < t.firstDay) t.firstDay = day;
            if (day > t.lastDay) t.lastDay = day;
            campaignMap.set(key, t);
          }
        } else {
          unsplit.set(appId, (unsplit.get(appId) || 0) + costOf(a));
        }
        if (a.capped) notes.push(`A day for ${ag.label} had more than ${PAGE * MAX_PAGES_PER_DAY} attempts; counts are capped.`);
        add(sum, a); sum.outside += a.outboundOutsideWindow || 0;
        add(ag.month, a);
        monthByDay.set(day, (monthByDay.get(day) || 0) + costOf(a));
        if (day === today) {
          add(todaySum, a); add(ag.today, a);
          a.hourly.forEach((h, i) => { hourly[i].attempts += h.attempts; hourly[i].connected += h.connected; });
        }
      }
    }

    // Last 7 days = the 7 complete days before today. Only shown once every agent has all 7 days loaded.
    const weekDates = [1, 2, 3, 4, 5, 6, 7].map((n) => plusDays(today, -n));
    const weekLoaded = weekDates.every((d) => perAgent.every((p) => p.daily[d]));
    // Timeline: the last 30 days, a day only counts once EVERY agent has it (otherwise null = still loading).
    const timeline = [];
    for (let d = windowStart; d <= today; d = plusDays(d, 1)) {
      const loaded = perAgent.every((p) => p.daily[d]);
      timeline.push({ day: d, inr: loaded ? round2(byDayAll.get(d) || 0) : null });
    }
    const last7Inr = weekLoaded ? round2(weekDates.reduce((s, d) => s + (byDayAll.get(d) || 0), 0)) : null;
    if (!weekLoaded) notes.push('Last 7 days is still loading, so it is left blank for now.');

    if (sum.outside > 0) {
      warnings.push(`${sum.outside.toLocaleString('en-IN')} outbound attempts this month were placed outside 8am to 7pm IST. RBI Fair Practices Code: review the campaign schedule.`);
    }
    // Runway: credits left (typed in) over the average of the last 7 COMPLETE loaded days.
    const recentDays = Array.from(byDayAll).filter(([d]) => d < today).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7);
    let runwayDays = null;
    if (manual?.balanceInr > 0 && recentDays.length >= 3) {
      const avg = recentDays.reduce((s, [, v]) => s + v, 0) / recentDays.length;
      if (avg > 0) {
        runwayDays = Math.round((manual.balanceInr / avg) * 10) / 10;
        if (runwayDays < 7) warnings.push(`Sarvam credits (₹${manual.balanceInr.toLocaleString('en-IN')}) cover about ${runwayDays} days at the recent pace of ₹${Math.round(avg).toLocaleString('en-IN')} a day. Top up soon.`);
      }
    }
    if (missingDays > 0) notes.push(`Still loading or refreshing earlier days (${missingDays} to go); totals can still change on each refresh.`);
    if (throttled) notes.push('Sarvam is slowing us down (too many requests), so loading is paused for a short while. Figures shown are what is already loaded.');

    const byAgentCost = Object.fromEntries(agents.map((a) => [a.label, round2(a.month.costInr)]));
    return {
      spendInr: round2(sum.costInr),
      spendBasis: 'estimated',
      periods: { todayInr: round2(todaySum.costInr), last7Inr, monthInr: round2(sum.costInr) },
      byProduct: byAgentCost,
      timeline,
      // For the client view: this month per agent (the agent decides which client a call belongs to).
      allocation: {
        period: 'month',
        rateInr: rate.inr,
        // Per campaign (Sarvam campaign_id). Days cached before the split existed are reported per agent as
        // unsplitCostInr until they are re-fetched, so the campaign rows plus unsplit always add up to the agent.
        campaigns: Array.from(campaignMap.values()).map((c) => ({
          appId: c.appId,
          agentLabel: agentLabel(c.appId, labels),
          campaignId: c.campaignId,
          attempts: c.attempts,
          connected: c.connected,
          answered: c.answered,
          talkMin: mins(c.seconds),
          billedMin: c.billedUnits,
          costInr: round2(c.billedUnits * rate.inr),
          firstDay: c.firstDay,
          lastDay: c.lastDay,
        })),
        unsplit: Array.from(unsplit, ([appId, inr]) => ({ appId, costInr: round2(inr) })).filter((u) => u.costInr > 0),
        agents: agents.map((a) => ({
          appId: a.appId,
          label: a.label,
          attempts: a.month.attempts,
          connected: a.month.connected,
          answered: a.month.answered,
          talkMin: mins(a.month.seconds),
          billedMin: a.month.billableMin,
          costInr: round2(a.month.costInr),
        })),
      },
      series: Array.from(monthByDay, ([day, inr]) => ({ day, inr: round2(inr) })).sort((a, b) => a.day.localeCompare(b.day)),
      hourly,
      warnings,
      usage: [
        { label: 'Calls dialled this month', value: sum.attempts, unit: '' },
        { label: 'Connected (Sarvam status)', value: sum.connected, unit: '' },
        { label: 'Answered (talk time > 0)', value: sum.answered, unit: '' },
        { label: 'Answer rate', value: sum.attempts ? Math.round((sum.answered / sum.attempts) * 1000) / 10 : 0, unit: '%' },
        { label: 'Talk time this month', value: mins(sum.seconds), unit: 'min' },
        { label: 'Billed minutes (calls with talk time, rounded up)', value: sum.billableMin, unit: 'min' },
        { label: 'Rate per 60s unit', value: rate.inr, unit: '₹' },
        { label: 'Est. cost per answered call', value: sum.answered ? round2(sum.costInr / sum.answered) : null, unit: '₹' },
        { label: 'Calls dialled today', value: todaySum.attempts, unit: '' },
        { label: 'Connected today', value: todaySum.connected, unit: '' },
        { label: 'Answered today', value: todaySum.answered, unit: '' },
        { label: 'Minutes spoken today', value: mins(todaySum.seconds), unit: 'min' },
        { label: 'Est. spend today', value: round2(todaySum.costInr), unit: '₹' },
        ...(runwayDays !== null ? [{ label: 'Credits runway at recent pace', value: runwayDays, unit: 'days' }] : []),
      ],
      tables: [
        {
          title: 'Talk time by agent',
          columns: ['Agent', 'Today (min)', 'This month (min)', 'Calls this month', 'Answered', 'Est. ₹ this month'],
          rows: agents
            .slice()
            .sort((a, b) => b.month.seconds - a.month.seconds)
            .map((a) => [a.label, mins(a.today.seconds), mins(a.month.seconds), a.month.attempts, a.month.answered, Math.round(a.month.costInr)]),
        },
      ],
      notes,
      unverified: [
        `Cost is an ESTIMATE: billed minutes x ₹${rate.inr} per 60s unit (${rate.basis}), excluding GST. Only calls with talk time are counted, each rounded up to the next 60s; connected calls with 0 seconds are costed at ₹0. VERIFY that against a Sarvam invoice. The API has no cost field. FOR FOUNDER REVIEW; compare with Credits Left.`,
        'Only the agents listed in SARVAM_APP_IDS are counted. Agents not listed there (other campaigns in the workspace) are missing from these figures.',
        'Telephony is extra and not included here (see the Vobiz card for the real figure).',
        'Response envelope, paging and the meaning of connectivity_status are inferred from the docs; confirm with real data.',
        'Hours are shown in IST from each attempt’s start time.',
      ],
      freshness: 'API attempts, refreshed every minute at most; earlier days cached',
    };
  },
};

/**
 * One IST day for the client view, from the daily roll-ups already stored (no API calls). Only days the card has
 * loaded are available (this month and the last 30 days). Agents without that day are listed in `missing`.
 */
/** IST days from `from` to `to`, both included (YYYY-MM-DD). */
export function daysInRange(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`) && out.length < 400; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** One IST day, or a range of days (`to` included), from the stored daily roll-ups. No calls to Sarvam. */
export async function sarvamDayAllocation({ env, store, day, to = null }) {
  const rate = ratePerMinute(env);
  const labels = parseAgentLabels(env.SARVAM_AGENT_LABELS);
  const appIds = String(env.SARVAM_APP_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
  const r2 = (n) => Math.round(n * 100) / 100;
  const days = daysInRange(day, to || day);
  const agents = [];
  const campaignsById = new Map();
  const unsplit = [];
  const missing = [];
  for (const appId of appIds) {
    const label = agentLabel(appId, labels);
    const stored = await store.getDaily('sarvam-voice', appId);
    const have = days.filter((d) => stored[d]);
    const gaps = days.filter((d) => !stored[d]);
    if (!have.length) { missing.push(label); continue; }
    if (gaps.length) missing.push(`${label} (${gaps.length} of ${days.length} days)`);
    const sum = { attempts: 0, connected: 0, answered: 0, seconds: 0, units: 0 };
    let splitUnits = 0;
    for (const d of have) {
      const a = stored[d];
      const units = billedUnits(a);
      sum.attempts += a.attempts || 0; sum.connected += a.connected || 0; sum.answered += a.answered || 0; sum.seconds += a.seconds || 0; sum.units += units;
      if (!a.campaigns) continue;
      for (const [cid, c] of Object.entries(a.campaigns)) {
        const key = `${appId}|${cid}`;
        const prev = campaignsById.get(key) || { appId, agentLabel: label, campaignId: cid, attempts: 0, connected: 0, answered: 0, seconds: 0, billedMin: 0, firstDay: d, lastDay: d };
        prev.attempts += c.attempts || 0; prev.connected += c.connected || 0; prev.answered += c.answered || 0; prev.seconds += c.seconds || 0; prev.billedMin += billedUnits(c);
        if (d < prev.firstDay) prev.firstDay = d;
        if (d > prev.lastDay) prev.lastDay = d;
        campaignsById.set(key, prev);
        splitUnits += billedUnits(c);
      }
    }
    agents.push({ appId, label, attempts: sum.attempts, connected: sum.connected, answered: sum.answered, talkMin: Math.round(sum.seconds / 60), billedMin: sum.units, costInr: r2(sum.units * rate.inr) });
    if (sum.units - splitUnits > 0) unsplit.push({ appId, costInr: r2((sum.units - splitUnits) * rate.inr) });
  }
  const campaigns = [...campaignsById.values()].map(({ seconds, ...c }) => ({ ...c, talkMin: Math.round(seconds / 60), costInr: r2(c.billedMin * rate.inr) }));
  return { status: agents.length ? 'ok' : 'missing', missing, allocation: { period: days.length > 1 ? 'range' : 'day', rateInr: rate.inr, agents, campaigns, unsplit } };
}

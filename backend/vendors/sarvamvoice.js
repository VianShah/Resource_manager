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
const AGG_VERSION = 2; // bump when the roll-up logic changes so cached days are recomputed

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
    attempts: 0, connected: 0, seconds: 0, billableMin: 0, costInr: 0,
    outboundOutsideWindow: 0, status: {}, hourly: Array.from({ length: 24 }, (_, h) => ({ hour: h, attempts: 0, connected: 0 })),
  };
  for (const r of rows) {
    agg.attempts += 1;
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
      const units = Math.ceil(secs / RATES.billingUnitSeconds);
      agg.billableMin += units;
      agg.costInr += units * rateInr;
    }
    const st = String(r.goal_overall_status || r.completion_status || (connected ? 'connected' : r.connectivity_status || 'unknown'));
    agg.status[st] = (agg.status[st] || 0) + 1;
  }
  agg.costInr = Math.round(agg.costInr * 100) / 100;
  return agg;
}

const rowsOf = (body) =>
  Array.isArray(body) ? body : body?.attempts || body?.interactions || body?.data || body?.items || body?.results || [];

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

    async function fetchDay(appId, day) {
      const rows = [];
      let capped = false;
      for (let page = 0; page < MAX_PAGES_PER_DAY; page += 1) {
        const q = new URLSearchParams({
          start_datetime: `${day}T00:00:00+05:30`,
          end_datetime: `${istDay(new Date(new Date(`${day}T00:00:00Z`).getTime() + 86_400_000))}T00:00:00+05:30`,
          limit: String(PAGE),
          offset: String(page * PAGE),
        });
        const resp = await fetch(`https://apps.sarvam.ai/api/analytics/v1/${org}/${ws}/${encodeURIComponent(appId)}/attempts?${q}`, { headers });
        if (resp.status === 401 || resp.status === 403) throw new Error(`Sarvam analytics: credentials rejected (HTTP ${resp.status})`);
        if (resp.status === 429) throw new Error('Sarvam analytics: rate limit hit (429); will retry on next refresh');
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
    const days = [];
    for (let d = monthStart; d <= today; d = istDay(new Date(new Date(`${d}T00:00:00Z`).getTime() + 86_400_000 + 3600_000))) days.push(d);

    const perAgent = [];
    let missingDays = 0;
    for (const appId of appIds) {
      const cached = await store.getDaily('sarvam-voice', appId);
      for (const day of Object.keys(cached)) {
        if (cached[day].v !== AGG_VERSION || cached[day].rate !== rate.inr) delete cached[day]; // stale logic or old rate
      }
      const pastTodo = days.filter((d) => d !== today && !cached[d]).sort().reverse();
      const todayAge = cached[today]?.fetchedAt ? now.getTime() - new Date(cached[today].fetchedAt).getTime() : Infinity;
      const fetchNow = [...(todayAge > TODAY_REFRESH_MS ? [today] : []), ...pastTodo.slice(0, BACKFILL_PER_RUN)];
      for (const day of fetchNow) {
        const { rows, capped } = await fetchDay(appId, day);
        const agg = aggregateAttempts(rows, rate.inr);
        if (capped) agg.capped = true;
        agg.fetchedAt = now.toISOString();
        cached[day] = agg;
        await store.setDaily('sarvam-voice', appId, day, agg);
      }
      missingDays += pastTodo.length - Math.min(pastTodo.length, BACKFILL_PER_RUN);
      perAgent.push({ appId, daily: cached });
    }

    // Roll up the month, today, and the hour histogram for today.
    const sum = { attempts: 0, connected: 0, seconds: 0, billableMin: 0, costInr: 0, outside: 0 };
    const todaySum = { attempts: 0, connected: 0, costInr: 0 };
    const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, attempts: 0, connected: 0 }));
    const byDay = new Map();
    const byAgent = {};
    for (const { appId, daily } of perAgent) {
      for (const [day, a] of Object.entries(daily)) {
        if (day < monthStart) continue;
        sum.attempts += a.attempts; sum.connected += a.connected; sum.seconds += a.seconds;
        sum.billableMin += a.billableMin; sum.costInr += a.costInr; sum.outside += a.outboundOutsideWindow;
        byDay.set(day, (byDay.get(day) || 0) + a.costInr);
        byAgent[`…${appId.slice(-4)}`] = (byAgent[`…${appId.slice(-4)}`] || 0) + a.costInr;
        if (a.capped) notes.push(`A day for agent …${appId.slice(-4)} had more than ${PAGE * MAX_PAGES_PER_DAY} attempts; counts are capped.`);
        if (day === today) {
          todaySum.attempts += a.attempts; todaySum.connected += a.connected; todaySum.costInr += a.costInr;
          a.hourly.forEach((h, i) => { hourly[i].attempts += h.attempts; hourly[i].connected += h.connected; });
        }
      }
    }

    if (sum.outside > 0) {
      warnings.push(`${sum.outside.toLocaleString('en-IN')} outbound attempts this month were placed outside 8am to 7pm IST. RBI Fair Practices Code: review the campaign schedule.`);
    }
    // Runway: credits left (typed in) over the average of the last 7 COMPLETE loaded days.
    const recentDays = Array.from(byDay).filter(([d]) => d < today).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7);
    let runwayDays = null;
    if (manual?.balanceInr > 0 && recentDays.length >= 3) {
      const avg = recentDays.reduce((s, [, v]) => s + v, 0) / recentDays.length;
      if (avg > 0) {
        runwayDays = Math.round((manual.balanceInr / avg) * 10) / 10;
        if (runwayDays < 7) warnings.push(`Sarvam credits (₹${manual.balanceInr.toLocaleString('en-IN')}) cover about ${runwayDays} days at the recent pace of ₹${Math.round(avg).toLocaleString('en-IN')} a day. Top up soon.`);
      }
    }
    if (missingDays > 0) notes.push(`Still loading earlier days of the month (${missingDays} to go); the month total will grow on each refresh.`);

    return {
      spendInr: Math.round(sum.costInr * 100) / 100,
      spendBasis: 'estimated',
      byProduct: byAgent,
      series: Array.from(byDay, ([day, inr]) => ({ day, inr: Math.round(inr * 100) / 100 })).sort((a, b) => a.day.localeCompare(b.day)),
      hourly,
      warnings,
      usage: [
        { label: 'Agents tracked', value: appIds.length, unit: '' },
        { label: 'Dial attempts this month', value: sum.attempts, unit: '' },
        { label: 'Connected calls', value: sum.connected, unit: '' },
        { label: 'Connect rate', value: sum.attempts ? Math.round((sum.connected / sum.attempts) * 1000) / 10 : 0, unit: '%' },
        { label: 'Billable minutes', value: sum.billableMin, unit: 'min' },
        { label: 'Est. cost per connected call', value: sum.connected ? Math.round((sum.costInr / sum.connected) * 100) / 100 : null, unit: '₹' },
        { label: 'Attempts today', value: todaySum.attempts, unit: '' },
        { label: 'Est. spend today', value: Math.round(todaySum.costInr * 100) / 100, unit: '₹' },
        ...(runwayDays !== null ? [{ label: 'Credits runway at recent pace', value: runwayDays, unit: 'days' }] : []),
      ],
      notes,
      unverified: [
        `Cost is an ESTIMATE: connected calls rounded up to 60s x ₹${rate.inr}/min (${rate.basis}), excluding GST. The API has no cost field. FOR FOUNDER REVIEW; compare with Credits Left.`,
        'Telephony is extra and not included here (see the Vobiz card for the real figure).',
        'Response envelope, paging and the meaning of connectivity_status are inferred from the docs; confirm with real data.',
        'Hours are shown in IST from each attempt’s start time.',
      ],
      freshness: 'API attempts, refreshed every minute at most; earlier days cached',
    };
  },
};

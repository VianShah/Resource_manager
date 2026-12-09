/**
 * Vobiz: month-to-date and today's call spend (CDR summary), balance, postpaid credit and live
 * concurrency. Docs: https://www.vobiz.ai/docs/cdr.md, /account/balance.md, /account/concurrency.md
 * Auth headers X-Auth-ID and X-Auth-Token (https://www.vobiz.ai/docs/api-reference/authentication.md).
 *
 * To stay cheap we ask the CDR endpoint for ONE row (per_page=1) and read its `summary` block,
 * instead of paging through every call. The location of `summary` in the response is inferred
 * from the docs example (UNVERIFIED), so both top-level and nested shapes are accepted.
 * Phone numbers are never read or stored here.
 */
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/** Calendar day in India (IST). Vobiz's ledger works in IST and so does the business, so "today" is the IST day. */
const istDay = (date) => new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
/** Add whole days to an ISO date string (DST-free, so plain 24h steps are safe). */
const addDays = (iso, n) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const LEDGER_GROUPS = {
  cdr: 'calls',
  stream_cdr: 'usage',
  recording: 'usage',
  channel_rental: 'rentals',
  did_rental: 'rentals',
  did_purchase: 'rentals',
  did_release: 'rentals',
};

export const TIMELINE_DAYS = 30;
const TIMELINE_FETCH_PER_RUN = 10; // missing past days loaded per refresh, so a refresh stays quick
const TIMELINE_PARALLEL = 5;

/**
 * Debited per IST day for the last TIMELINE_DAYS days, from the ledger. Finished days are cached in the store and
 * re-fetched only if they were saved while still in progress. Today comes from `todayInr` (already fetched).
 * Returns { timeline: [{day, inr|null}], missing } where null = not loaded yet (never shown as zero).
 */
export async function vobizTimeline({ store, today, todayInr, ledgerRange, now }) {
  const days = [];
  for (let d = addDays(today, -(TIMELINE_DAYS - 1)); d <= today; d = addDays(d, 1)) days.push(d);
  const cached = store ? await store.getDaily('vobiz', 'ledger') : {};
  const stale = (d) => !cached[d] || istDay(new Date(cached[d].fetchedAt || 0)) <= d;
  const needs = days.filter((d) => d !== today && stale(d)).sort().reverse().slice(0, TIMELINE_FETCH_PER_RUN);
  for (let i = 0; i < needs.length; i += TIMELINE_PARALLEL) {
    const batch = needs.slice(i, i + TIMELINE_PARALLEL);
    const bodies = await Promise.all(batch.map((d) => ledgerRange(d, addDays(d, 1))));
    for (let j = 0; j < batch.length; j += 1) {
      const total = bodies[j]?.summary ? num(bodies[j].summary.total_debit) : null;
      if (total === null) continue; // ledger did not answer: leave the day missing, try again next refresh
      const entry = { totalInr: Math.round(total * 100) / 100, fetchedAt: now.toISOString() };
      cached[batch[j]] = entry;
      if (store) await store.setDaily('vobiz', 'ledger', batch[j], entry);
    }
  }
  const timeline = days.map((d) => ({
    day: d,
    inr: d === today ? (todayInr ?? null) : cached[d] ? cached[d].totalInr : null,
  }));
  return { timeline, missing: timeline.filter((t) => t.inr === null).length };
}

/**
 * This month's call cost per OUR caller ID (the number a call went out from). That is what ties a Vobiz call to a
 * client. Used by the client view only (about one request per number), not on every card refresh.
 * Numbers are found by sampling call records (8 pages spread over the month plus the last 3 days) and remembered
 * in the store, so a number used once early in the month is still found later. Whatever the found numbers do not
 * explain is reported as `unexplainedCallCostInr` (never silently dropped).
 * Phone numbers are OUR numbers (not borrowers'); outputs only carry the last 4 digits.
 */
/**
 * Number charges that name a number: purchase, release (swap) and monthly rental. Each ledger line carries the number
 * in its reference ("inventory:+91…", "release_fee:+91…") or description, so the charge goes to that number's owner.
 * Returns [{ last4, type, inr }]; a type that fails to load is skipped (its money then stays in the pro-rata pool).
 */
export async function vobizNumberCharges({ env, fetch, from, to }) {
  const base = (env.VOBIZ_BASE_URL || 'https://api.vobiz.ai').replace(/\/$/, '');
  const id = env.VOBIZ_AUTH_ID;
  const headers = { 'X-Auth-ID': id, 'X-Auth-Token': env.VOBIZ_AUTH_TOKEN, Accept: 'application/json' };
  const out = [];
  for (const type of ['did_purchase', 'did_release', 'did_rental']) {
    for (let page = 1; page <= 5; page += 1) {
      const q = new URLSearchParams({ from_date: `${from}T00:00:00+05:30`, to_date: `${to}T00:00:00+05:30`, currency: env.VOBIZ_CURRENCY || 'INR', per_page: '200', page: String(page), reference_type: type });
      let body = null;
      try {
        const resp = await fetch(`${base}/api/v1/Account/${encodeURIComponent(id)}/transactions?${q}`, { headers });
        if (!resp.ok) break;
        body = await resp.json();
      } catch {
        break;
      }
      const rows = body?.data || body?.transactions || body?.items || [];
      for (const r of rows) {
        if (r.reference_type && r.reference_type !== type) continue;
        if (String(r.type || 'debit').toLowerCase() !== 'debit') continue;
        const text = `${r.reference || ''} ${r.description || ''}`;
        const m = text.match(/\+?\d{10,13}/);
        const inr = num(r.amount);
        if (!m || !inr) continue;
        out.push({ last4: m[0].slice(-4), type, inr: Math.round(inr * 100) / 100 });
      }
      if (rows.length < 200) break;
    }
  }
  return out;
}

export async function vobizByNumber({ env, fetch, now, store, extraNumbers = [] }) {
  const base = (env.VOBIZ_BASE_URL || 'https://api.vobiz.ai').replace(/\/$/, '');
  const id = env.VOBIZ_AUTH_ID;
  const headers = { 'X-Auth-ID': id, 'X-Auth-Token': env.VOBIZ_AUTH_TOKEN, Accept: 'application/json' };
  const get = async (pathname) => {
    const resp = await fetch(`${base}${pathname}`, { headers });
    if (resp.status === 401 || resp.status === 403) throw new Error(`Vobiz CDR: credentials rejected (HTTP ${resp.status})`);
    if (!resp.ok) throw new Error(`Vobiz CDR: HTTP ${resp.status}`);
    return resp.json();
  };
  const today = istDay(now);
  const tomorrow = addDays(today, 1);
  const monthStart = `${today.slice(0, 7)}-01`;
  const cdr = (from, to, extra = '') => get(`/api/v1/Account/${encodeURIComponent(id)}/cdr?start_date=${from}&end_date=${to}${extra}`);

  // 1. Find our caller IDs: remembered ones + a sample of this month's records.
  const known = store ? await store.getDaily('vobiz', 'callerid') : {};
  const first = await cdr(monthStart, tomorrow, '&per_page=1000&page=1');
  const pages = Number(first?.pagination?.pages) || 1;
  const samples = [first];
  // 8 pages spread evenly across the month, plus the first page of each of the last 3 days.
  const spread = Array.from(new Set(Array.from({ length: 8 }, (_, i) => Math.max(1, Math.round(((i + 1) * pages) / 8))))).filter((p) => p > 1);
  for (const page of spread) samples.push(await cdr(monthStart, tomorrow, `&per_page=1000&page=${page}`).catch(() => null));
  for (let back = 0; back < 3; back += 1) {
    const d = addDays(today, -back);
    samples.push(await cdr(d, addDays(d, 1), '&per_page=1000&page=1').catch(() => null));
  }
  for (const body of samples) {
    for (const row of body?.data || []) {
      const n = String(row.caller_id_number || '').replace(/\s/g, '');
      if (n.length >= 6 && String(row.call_direction || 'outbound').toLowerCase() === 'outbound' && !known[n]) {
        known[n] = { firstSeen: today };
        if (store) await store.setDaily('vobiz', 'callerid', n, known[n]);
      }
    }
  }

  // Ensure explicitly configured DIDs are queried even if low call volume missed the sampled pages.
  for (const raw of extraNumbers || []) {
    const clean = String(raw || '').replace(/[^\d+]/g, '');
    const digits = clean.replace(/^\+/, '');
    if (digits.length < 6) continue;
    const last4 = digits.slice(-4);
    if (!Object.keys(known).some((k) => k.endsWith(last4))) {
      known[digits] = { firstSeen: today };
    }
  }

  // 2. Month summary per number (the API filters on from_number and returns the summary for that number only).
  const monthSummary = first?.summary || {};
  const numbers = [];
  for (const n of Object.keys(known)) {
    const body = await cdr(monthStart, tomorrow, `&per_page=1&page=1&from_number=${encodeURIComponent(n)}`).catch(() => null);
    const sm = body?.summary;
    if (!sm) continue;
    const calls = num(sm.totalCalls) || 0;
    if (calls === 0) continue;
    numbers.push({
      last4: n.slice(-4),
      calls,
      answered: num(sm.answeredCalls) || 0,
      billedMin: Math.round((num(sm.total_billable_seconds) || 0) / 60),
      callCostInr: Math.round((num(sm.total_cost) || 0) * 100) / 100,
    });
  }
  numbers.sort((a, b) => b.callCostInr - a.callCostInr);
  const numberCharges = await vobizNumberCharges({ env, fetch, from: monthStart, to: tomorrow }).catch(() => []);
  const totalCallCost = num(monthSummary.total_cost) || 0;
  const explained = numbers.reduce((s, x) => s + x.callCostInr, 0);
  return {
    period: 'month',
    from: monthStart,
    to: today,
    totalCalls: num(monthSummary.totalCalls),
    totalCallCostInr: Math.round(totalCallCost * 100) / 100,
    totalBilledMin: Math.round((num(monthSummary.total_billable_seconds) || 0) / 60),
    numbers,
    numberCharges,
    unexplainedCallCostInr: Math.round(Math.max(0, totalCallCost - explained) * 100) / 100,
  };
}

/**
 * One IST day for the client view: everything debited that day (ledger, with rentals split out as fixed) and the
 * call cost per OUR caller ID (CDR summary filtered by from_number). About 2 + one request per number.
 */
export async function vobizDay({ env, fetch, store, day, to = null, extraNumbers = [] }) {
  const base = (env.VOBIZ_BASE_URL || 'https://api.vobiz.ai').replace(/\/$/, '');
  const id = env.VOBIZ_AUTH_ID;
  const headers = { 'X-Auth-ID': id, 'X-Auth-Token': env.VOBIZ_AUTH_TOKEN, Accept: 'application/json' };
  const currency = env.VOBIZ_CURRENCY || 'INR';
  const get = async (pathname) => {
    const resp = await fetch(`${base}${pathname}`, { headers });
    if (resp.status === 401 || resp.status === 403) throw new Error(`Vobiz: credentials rejected (HTTP ${resp.status})`);
    if (!resp.ok) throw new Error(`Vobiz: HTTP ${resp.status}`);
    return resp.json();
  };
  const next = addDays(to || day, 1); // end is exclusive: the day after the last day asked for
  const r2 = (n) => Math.round(n * 100) / 100;
  const cdr = (extra = '') => get(`/api/v1/Account/${encodeURIComponent(id)}/cdr?start_date=${day}&end_date=${next}${extra}`);
  const q = new URLSearchParams({ from_date: `${day}T00:00:00+05:30`, to_date: `${next}T00:00:00+05:30`, currency, per_page: '1', page: '1' });
  const ledgerBody = await get(`/api/v1/Account/${encodeURIComponent(id)}/transactions?${q}`).catch(() => null);
  const ledger = ledgerBody?.summary && num(ledgerBody.summary.total_debit) !== null ? ledgerBody.summary : null;
  const FIXED_TYPES = new Set(['channel_rental', 'did_rental', 'did_purchase', 'did_release']);
  const fixed = ledger ? (ledger.by_reference_type || []).filter((r) => FIXED_TYPES.has(r.reference_type)).reduce((sum, r) => sum + (num(r.total_debit) || 0), 0) : 0;

  const first = await cdr('&per_page=1000&page=1');
  const known = store ? await store.getDaily('vobiz', 'callerid') : {};
  for (const row of first?.data || []) {
    const n = String(row.caller_id_number || '').replace(/\s/g, '');
    if (n.length >= 6 && String(row.call_direction || 'outbound').toLowerCase() === 'outbound' && !known[n]) {
      known[n] = { firstSeen: day };
      if (store) await store.setDaily('vobiz', 'callerid', n, known[n]);
    }
  }
  for (const raw of extraNumbers || []) {
    const digits = String(raw || '').replace(/[^\d]/g, '');
    if (digits.length >= 6 && !Object.keys(known).some((k) => k.endsWith(digits.slice(-4)))) known[digits] = { firstSeen: day };
  }
  const numbers = [];
  for (const n of Object.keys(known)) {
    const sm = (await cdr(`&per_page=1&page=1&from_number=${encodeURIComponent(n)}`).catch(() => null))?.summary;
    const calls = num(sm?.totalCalls) || 0;
    if (!sm || calls === 0) continue;
    numbers.push({ last4: n.slice(-4), calls, answered: num(sm.answeredCalls) || 0, billedMin: Math.round((num(sm.total_billable_seconds) || 0) / 60), callCostInr: r2(num(sm.total_cost) || 0) });
  }
  numbers.sort((a, b) => b.callCostInr - a.callCostInr);
  const sm = first?.summary || {};
  const totalCallCost = num(sm.total_cost) || 0;
  const explained = numbers.reduce((t, x) => t + x.callCostInr, 0);
  const total = ledger ? num(ledger.total_debit) : null;
  return {
    vendor: ledger ? { status: 'ok', spendInr: r2(total), allocation: { ledger: { fixedInr: r2(fixed), variableInr: r2(total - fixed) } } } : { status: 'error', spendInr: null },
    numbers: {
      period: to && to !== day ? 'range' : 'day', from: day, to: to || day,
      totalCalls: num(sm.totalCalls),
      totalCallCostInr: r2(totalCallCost),
      totalBilledMin: Math.round((num(sm.total_billable_seconds) || 0) / 60),
      numbers,
      numberCharges: await vobizNumberCharges({ env, fetch, from: day, to: next }).catch(() => []),
      unexplainedCallCostInr: r2(Math.max(0, totalCallCost - explained)),
    },
  };
}

export default {
  id: 'vobiz',
  name: 'Vobiz',
  category: 'Telephony',
  mode: 'api',
  envKeys: ['VOBIZ_AUTH_ID', 'VOBIZ_AUTH_TOKEN'],
  setup: 'Set VOBIZ_AUTH_ID (MA_...) and VOBIZ_AUTH_TOKEN in .env.',

  /**
   * Today and each of the last 7 days: calls, answered, call charges and the total debited from the account.
   * Loaded when the card is clicked (about 16 small requests), not on every refresh.
   * Calls come from the call-record summary; money from the ledger, both by IST calendar day.
   */
  async detail({ env, fetch, now }) {
    const base = (env.VOBIZ_BASE_URL || 'https://api.vobiz.ai').replace(/\/$/, '');
    const id = env.VOBIZ_AUTH_ID;
    const headers = { 'X-Auth-ID': id, 'X-Auth-Token': env.VOBIZ_AUTH_TOKEN, Accept: 'application/json' };
    const currency = env.VOBIZ_CURRENCY || 'INR';
    async function get(pathname, label) {
      const resp = await fetch(`${base}${pathname}`, { headers });
      if (resp.status === 401 || resp.status === 403) throw new Error(`Vobiz ${label}: credentials rejected (HTTP ${resp.status})`);
      if (resp.status === 429) throw new Error(`Vobiz ${label}: rate limit hit (429); try again in a minute`);
      if (!resp.ok) throw new Error(`Vobiz ${label}: HTTP ${resp.status}`);
      return resp.json();
    }

    const today = istDay(now);
    const rows = [];
    for (let back = 0; back <= 7; back += 1) {
      const date = addDays(today, -back);
      const next = addDays(date, 1);
      const q = new URLSearchParams({ from_date: `${date}T00:00:00+05:30`, to_date: `${next}T00:00:00+05:30`, currency, per_page: '1', page: '1' });
      const [cdrBody, ledgerBody] = await Promise.all([
        get(`/api/v1/Account/${encodeURIComponent(id)}/cdr?start_date=${date}&end_date=${next}&per_page=1&page=1`, 'CDR'),
        get(`/api/v1/Account/${encodeURIComponent(id)}/transactions?${q}`, 'ledger').catch(() => null),
      ]);
      const s = cdrBody?.summary || cdrBody?.data?.summary || {};
      const lines = ledgerBody?.summary?.by_reference_type || [];
      const groups = { calls: 0, usage: 0, rentals: 0, other: 0 };
      const byType = {};
      for (const l of lines) {
        const amt = num(l.total_debit) || 0;
        byType[l.reference_type] = Math.round(amt * 100) / 100;
        groups[LEDGER_GROUPS[l.reference_type] || 'other'] += amt;
      }
      const ledgerOk = ledgerBody?.summary && num(ledgerBody.summary.total_debit) !== null;
      rows.push({
        date,
        isToday: back === 0,
        calls: num(s.totalCalls),
        answered: num(s.answeredCalls),
        callChargesInr: num(s.total_cost),
        totalDebitedInr: ledgerOk ? Math.round(num(ledgerBody.summary.total_debit) * 100) / 100 : null,
        streamingAndRecordingsInr: ledgerOk ? Math.round(groups.usage * 100) / 100 : null,
        rentalsAndNumbersInr: ledgerOk ? Math.round(groups.rentals * 100) / 100 : null,
        byType,
      });
    }

    const week = rows.filter((r) => !r.isToday); // the 7 complete days before today
    const sum = (key) => week.reduce((s, r) => s + (r[key] || 0), 0);
    const round2 = (n) => Math.round(n * 100) / 100;
    return {
      currency,
      generatedAt: now.toISOString(),
      days: rows,
      last7Days: {
        from: week[week.length - 1].date,
        to: week[0].date,
        calls: sum('calls'),
        answered: sum('answered'),
        callChargesInr: round2(sum('callChargesInr')),
        totalDebitedInr: week.every((r) => r.totalDebitedInr === null) ? null : round2(sum('totalDebitedInr')),
      },
      notes: [
        'Today is still in progress. Total debited includes one-off charges such as channel rental and phone numbers, so a single day can look much higher than usual.',
        rows.some((r) => r.totalDebitedInr === null) ? 'The Vobiz ledger did not answer for some days, so their total debited is blank, not zero.' : null,
      ].filter(Boolean),
      unverified: ['Days are IST calendar days. Whether Vobiz call records use IST or UTC days is not documented; month totals for calls and the ledger matched to the paisa.'],
    };
  },

  async collect({ env, fetch, now, store }) {
    const base = (env.VOBIZ_BASE_URL || 'https://api.vobiz.ai').replace(/\/$/, '');
    const id = env.VOBIZ_AUTH_ID;
    const headers = { 'X-Auth-ID': id, 'X-Auth-Token': env.VOBIZ_AUTH_TOKEN, Accept: 'application/json' };
    const currency = env.VOBIZ_CURRENCY || 'INR';

    async function get(pathname, label) {
      const resp = await fetch(`${base}${pathname}`, { headers });
      if (resp.status === 401 || resp.status === 403) throw new Error(`Vobiz ${label}: credentials rejected (HTTP ${resp.status})`);
      if (resp.status === 429) throw new Error(`Vobiz ${label}: rate limit hit (429); will retry on next refresh`);
      if (!resp.ok) throw new Error(`Vobiz ${label}: HTTP ${resp.status}`);
      return resp.json();
    }

    const today = istDay(now);
    // end_date is EXCLUSIVE (start=end=today returns 0 calls, confirmed against the live API on 26-Nov-2026),
    // so to include today we ask up to tomorrow.
    const tomorrow = addDays(today, 1);
    const monthStart = `${today.slice(0, 7)}-01`;
    const cdr = (from, to) =>
      get(`/api/v1/Account/${encodeURIComponent(id)}/cdr?start_date=${from}&end_date=${to}&per_page=1&page=1`, 'CDR');
    const summaryOf = (body) => body?.summary || body?.data?.summary || null;

    // The LEDGER is the truth for money actually debited. Call minutes are only ~30% of it: channel rental, number
    // rental/purchase, streaming and recordings are separate ledger lines (verified 28-Nov-2026: ledger Nov total
    // 34,219.60 against call charges 10,243.17, which matched the call-record summary to the paisa).
    // Ledger dates are IST with the offset URL-encoded (a raw "+" makes Vobiz return 500).
    const ledgerQuery = new URLSearchParams({
      from_date: `${monthStart}T00:00:00+05:30`,
      to_date: `${tomorrow}T00:00:00+05:30`,
      currency,
      per_page: '1',
      page: '1',
    });

    // Ledger totals for the period table: today (so far) and the 7 complete days before today.
    const ledgerRange = (from, to) =>
      get(
        `/api/v1/Account/${encodeURIComponent(id)}/transactions?${new URLSearchParams({ from_date: `${from}T00:00:00+05:30`, to_date: `${to}T00:00:00+05:30`, currency, per_page: '1', page: '1' })}`,
        'ledger'
      ).catch(() => null);

    const [mtdBody, todayBody, balBody, concBody, ledgerBody, ledgerTodayBody, ledgerWeekBody] = await Promise.all([
      cdr(monthStart, tomorrow),
      cdr(today, tomorrow),
      get(`/api/v1/Account/${encodeURIComponent(id)}/balance/${encodeURIComponent(currency)}`, 'balance'),
      get(`/api/v1/Account/${encodeURIComponent(id)}/concurrency`, 'concurrency').catch(() => null),
      get(`/api/v1/Account/${encodeURIComponent(id)}/transactions?${ledgerQuery}`, 'ledger').catch(() => null),
      ledgerRange(today, tomorrow),
      ledgerRange(addDays(today, -7), today),
    ]);
    const ledgerTotal = (body) => (body?.summary && num(body.summary.total_debit) !== null ? Math.round(num(body.summary.total_debit) * 100) / 100 : null);
    const ledger = ledgerBody?.summary && num(ledgerBody.summary.total_debit) !== null ? ledgerBody.summary : null;
    const LEDGER_LABELS = {
      cdr: 'Call charges', stream_cdr: 'Streaming', recording: 'Recordings', channel_rental: 'Channel rental',
      did_rental: 'Number rental', did_purchase: 'Number purchase', did_release: 'Number release',
    };

    const mtd = summaryOf(mtdBody);
    const day = summaryOf(todayBody);
    const unverified = [
      'Whether the CDR summary is for the whole date range or only the returned page is inferred from the docs example; check against the Vobiz console once.',
      'Cost may or may not include GST (not stated in the docs).',
      'Balance and cost are assumed to be in rupees, not paise (docs say VERIFY).',
    ];
    const notes = [];
    if (!mtd) notes.push('CDR response had no summary block; spend not shown.');

    const available = num(balBody?.available_balance ?? balBody?.balance);
    const limit = num(balBody?.credit_limit);
    const postpaid = Boolean(balBody?.is_postpaid);
    const usage = [];
    if (mtd) {
      usage.push({ label: 'Calls this month', value: num(mtd.totalCalls), unit: 'calls' });
      usage.push({ label: 'Answered', value: num(mtd.answeredCalls), unit: 'calls' });
      usage.push({ label: 'Answer rate', value: num(mtd.answerRate), unit: '%' });
      usage.push({ label: 'Billable talk time', value: Math.round((num(mtd.total_billable_seconds) || 0) / 60), unit: 'min' });
      const answered = num(mtd.answeredCalls);
      if (answered > 0 && num(mtd.total_cost) !== null) {
        usage.push({ label: 'Cost per answered call', value: Math.round((mtd.total_cost / answered) * 100) / 100, unit: '₹' });
      }
    }
    if (day) usage.push({ label: 'Call charges today', value: num(day.total_cost), unit: '₹' });
    if (concBody) {
      usage.push({ label: 'Concurrent calls now', value: num(concBody.concurrent_calls), unit: '' });
      usage.push({ label: 'Channel use', value: num(concBody.utilization_pct), unit: '%' });
    }

    let balance = null;
    if (available !== null) {
      if (postpaid && limit) {
        const owed = available < 0 ? -available : 0;
        balance = { amountInr: available, label: `Postpaid: ₹${owed.toLocaleString('en-IN')} owed of ₹${limit.toLocaleString('en-IN')} limit (${(Math.round((owed / limit) * 1000) / 10)}% used)` };
        usage.push({ label: 'Credit limit used', value: Math.round((owed / limit) * 1000) / 10, unit: '%' });
        if (balBody.credit_limit_type) notes.push(`Credit limit type: ${balBody.credit_limit_type}. How a soft limit behaves when exceeded is not documented.`);
      } else {
        balance = { amountInr: available, label: 'Prepaid balance' };
      }
    }

    // Total spend = everything debited from the account this month (ledger); call charges alone only if the ledger is unavailable.
    const callCharges = mtd ? num(mtd.total_cost) : null;
    let spendInr = callCharges;
    if (ledger) {
      spendInr = num(ledger.total_debit);
      const lines = (ledger.by_reference_type || [])
        .filter((r) => num(r.total_debit))
        .sort((a, b) => b.total_debit - a.total_debit);
      for (const r of lines) {
        usage.unshift({ label: `Spend: ${LEDGER_LABELS[r.reference_type] || r.reference_type}`, value: Math.round(r.total_debit * 100) / 100, unit: '₹' });
      }
      notes.push(`Spend is the total debited from the Vobiz account this month (calls, streaming, recordings, channel and number charges). Call charges alone are ₹${Math.round((callCharges ?? 0) * 100) / 100}.`);
      unverified.push('Ledger months use IST dates, call records use UTC dates, so the two can differ by a few hours of calls.');
    } else {
      notes.push('The Vobiz ledger was unavailable, so this shows call charges only. Streaming, recordings, channel and number charges are NOT included.');
    }

    const todayInr = ledgerTotal(ledgerTodayBody) ?? (day ? num(day.total_cost) : null);
    let timeline = [];
    try {
      const t = await vobizTimeline({ store, today, todayInr: ledgerTotal(ledgerTodayBody), ledgerRange, now });
      timeline = t.timeline;
      if (t.missing > 0) notes.push(`Daily timeline: ${t.missing} of ${TIMELINE_DAYS} days still loading; they fill in over the next few refreshes.`);
    } catch (err) {
      notes.push(`Daily timeline could not load (${String(err.message || err).slice(0, 80)}).`);
    }

    // Fixed = rentals that run whether or not calls are made; variable = everything that grows with calls.
    const FIXED_TYPES = new Set(['channel_rental', 'did_rental', 'did_purchase', 'did_release']);
    let ledgerSplit = null;
    if (ledger) {
      const fixed = (ledger.by_reference_type || []).filter((r) => FIXED_TYPES.has(r.reference_type)).reduce((sum, r) => sum + (num(r.total_debit) || 0), 0);
      ledgerSplit = { fixedInr: Math.round(fixed * 100) / 100, variableInr: Math.round((num(ledger.total_debit) - fixed) * 100) / 100 };
    }

    return {
      spendInr,
      spendBasis: spendInr !== null ? 'billed' : null,
      allocation: ledgerSplit ? { ledger: ledgerSplit } : null,
      timeline,
      // Ledger totals (everything debited). If the ledger did not answer, today falls back to call charges only.
      periods: {
        todayInr,
        last7Inr: ledgerTotal(ledgerWeekBody),
        monthInr: spendInr,
      },
      balance,
      usage,
      notes,
      unverified,
      freshness: 'API, refreshed every minute at most',
    };
  },
};

/** Peak number of calls running at the same time, from [startMs, endMs] pairs. Pure. */
export function peakConcurrency(intervals) {
  const ev = [];
  for (const [s, e] of intervals) {
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    ev.push([s, 1], [e, -1]);
  }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); // an end before a start at the same instant
  let cur = 0;
  let peak = 0;
  for (const [, d] of ev) {
    cur += d;
    if (cur > peak) peak = cur;
  }
  return peak;
}

/** Roll one IST day of call records into hours and per-number use. Only last 4 digits are kept. Pure. */
export function aggregateCallRows(rows) {
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, calls: 0, answered: 0, billMin: 0, costInr: 0 }));
  const byNumber = {};
  const spans = {};
  const allSpans = [];
  for (const r of rows) {
    const startMs = Date.parse(r.start_time || r.created_at || '');
    const durSec = Math.max(0, Number(r.duration) || 0);
    const endMs = Date.parse(r.end_time || '') || (Number.isFinite(startMs) ? startMs + durSec * 1000 : NaN);
    const h = Number.isFinite(startMs) ? new Date(startMs + 330 * 60_000).getUTCHours() : null;
    const answered = Boolean(r.answer_time) || Number(r.billsec) > 0;
    const cost = Number(r.total_cost ?? r.cost) || 0;
    const billMin = (Number(r.billsec) || 0) / 60;
    if (h !== null) {
      const b = hours[h];
      b.calls += 1;
      if (answered) b.answered += 1;
      b.billMin += billMin;
      b.costInr += cost;
    }
    const outbound = String(r.call_direction || 'outbound').toLowerCase() === 'outbound';
    const ours = String(outbound ? r.caller_id_number : r.destination_number || '').replace(/[^\d]/g, '');
    if (ours.length >= 6) {
      const k = ours.slice(-4);
      const n = (byNumber[k] ||= { last4: k, calls: 0, outbound: 0, inbound: 0, answered: 0, billMin: 0, costInr: 0, peakConcurrent: 0 });
      n.calls += 1;
      n[outbound ? 'outbound' : 'inbound'] += 1;
      if (answered) n.answered += 1;
      n.billMin += billMin;
      n.costInr += cost;
      if (durSec > 0 && Number.isFinite(startMs)) (spans[k] ||= []).push([startMs, endMs]);
    }
    if (durSec > 0 && Number.isFinite(startMs)) allSpans.push([startMs, endMs]);
  }
  for (const [k, list] of Object.entries(spans)) byNumber[k].peakConcurrent = peakConcurrency(list);
  const round = (o) => { o.billMin = Math.round(o.billMin); o.costInr = Math.round(o.costInr * 100) / 100; return o; };
  hours.forEach(round);
  Object.values(byNumber).forEach(round);
  return { v: 1, calls: rows.length, peakConcurrent: peakConcurrency(allSpans), hours, numbers: Object.values(byNumber) };
}

/**
 * One IST day of Vobiz call records, rolled up (hours, numbers, peak simultaneous calls).
 * Finished days are kept in the store, so each day is paged from Vobiz once.
 */
export async function vobizCallsDay({ env, fetch, store, day, today }) {
  if (store && day < today) {
    const cached = (await store.getDaily('vobiz', 'calls'))[day];
    if (cached?.v === 1 && cached.final) return cached;
  }
  const base = (env.VOBIZ_BASE_URL || 'https://api.vobiz.ai').replace(/\/$/, '');
  const id = env.VOBIZ_AUTH_ID;
  const headers = { 'X-Auth-ID': id, 'X-Auth-Token': env.VOBIZ_AUTH_TOKEN, Accept: 'application/json' };
  const rows = [];
  let capped = false;
  for (let page = 1; page <= 30; page += 1) {
    const resp = await fetch(`${base}/api/v1/Account/${encodeURIComponent(id)}/cdr?start_date=${day}&end_date=${addDays(day, 1)}&per_page=1000&page=${page}`, { headers });
    if (resp.status === 401 || resp.status === 403) throw new Error(`Vobiz: credentials rejected (HTTP ${resp.status})`);
    if (!resp.ok) throw new Error(`Vobiz: HTTP ${resp.status}`);
    const body = await resp.json();
    const batch = body?.data || [];
    rows.push(...batch);
    if (batch.length < 1000) break;
    if (page === 30) capped = true;
  }
  const agg = { ...aggregateCallRows(rows), day, capped, final: day < today };
  if (store && day < today) await store.setDaily('vobiz', 'calls', day, agg);
  return agg;
}

/** Rented numbers (last 4 digits only), monthly fee, rented channels, tags, plus this month's channel rental. */
export async function vobizNumbersList({ env, fetch, today }) {
  const base = (env.VOBIZ_BASE_URL || 'https://api.vobiz.ai').replace(/\/$/, '');
  const id = env.VOBIZ_AUTH_ID;
  const headers = { 'X-Auth-ID': id, 'X-Auth-Token': env.VOBIZ_AUTH_TOKEN, Accept: 'application/json' };
  const resp = await fetch(`${base}/api/v1/Account/${encodeURIComponent(id)}/numbers?per_page=200`, { headers });
  if (!resp.ok) throw new Error(`Vobiz numbers: HTTP ${resp.status}`);
  const body = await resp.json();
  const numbers = (body.items || []).map((n) => ({
    last4: String(n.e164 || '').slice(-4),
    status: n.status,
    monthlyFeeInr: num(n.monthly_fee),
    channels: n.special ? num(n.special_concurrency) || 0 : 0,
    tags: n.tags || [],
    purchasedAt: n.purchased_at || null,
    nextBillingDate: n.next_billing_date ? String(n.next_billing_date).slice(0, 10) : null,
  }));
  let channelRentalInr = null;
  try {
    const monthStart = `${today.slice(0, 7)}-01`;
    const q = new URLSearchParams({ from_date: `${addDays(monthStart, -31)}T00:00:00+05:30`, to_date: `${addDays(today, 1)}T00:00:00+05:30`, currency: env.VOBIZ_CURRENCY || 'INR', per_page: '1', page: '1' });
    const led = await (await fetch(`${base}/api/v1/Account/${encodeURIComponent(id)}/transactions?${q}`, { headers })).json();
    const row = (led?.summary?.by_reference_type || []).find((r) => r.reference_type === 'channel_rental');
    if (row) channelRentalInr = num(row.total_debit);
  } catch {
    /* rental unknown: reported as null */
  }
  return { numbers, channelRentalInr, channelRentalWindow: 'last 31 days + this month' };
}

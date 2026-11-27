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

function dayString(date) {
  return date.toISOString().slice(0, 10);
}

export default {
  id: 'vobiz',
  name: 'Vobiz',
  category: 'Telephony',
  mode: 'api',
  envKeys: ['VOBIZ_AUTH_ID', 'VOBIZ_AUTH_TOKEN'],
  setup: 'Set VOBIZ_AUTH_ID (MA_...) and VOBIZ_AUTH_TOKEN in .env.',

  async collect({ env, fetch, now }) {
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

    const today = dayString(now);
    // end_date is EXCLUSIVE (start=end=today returns 0 calls, confirmed against the live API on 26-Nov-2026),
    // so to include today we ask up to tomorrow.
    const tomorrow = dayString(new Date(now.getTime() + 86_400_000));
    const monthStart = dayString(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    const cdr = (from, to) =>
      get(`/api/v1/Account/${encodeURIComponent(id)}/cdr?start_date=${from}&end_date=${to}&per_page=1&page=1`, 'CDR');
    const summaryOf = (body) => body?.summary || body?.data?.summary || null;

    const [mtdBody, todayBody, balBody, concBody] = await Promise.all([
      cdr(monthStart, tomorrow),
      cdr(today, tomorrow),
      get(`/api/v1/Account/${encodeURIComponent(id)}/balance/${encodeURIComponent(currency)}`, 'balance'),
      get(`/api/v1/Account/${encodeURIComponent(id)}/concurrency`, 'concurrency').catch(() => null),
    ]);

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
    if (day) usage.push({ label: 'Spend today', value: num(day.total_cost), unit: '₹' });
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

    return {
      spendInr: mtd ? num(mtd.total_cost) : null,
      spendBasis: mtd ? 'billed' : null,
      balance,
      usage,
      notes,
      unverified,
      freshness: 'API, refreshed every minute at most',
    };
  },
};

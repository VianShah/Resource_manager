/**
 * Airtel telephony. No public pull API for balance, usage or invoices was found for any Airtel
 * business voice product (checked 26-Nov-2026; Airtel's developer portal is behind a login).
 * So this adapter has two inputs:
 *   1. call costs pushed by us or by Airtel IQ's CDR callback  -> POST /api/vendors/airtel/usage
 *   2. figures typed in from the invoice/portal                -> POST /api/vendors/airtel/manual
 * Phone numbers are never stored here: send only cost, duration, campaign and a reference.
 * VERIFY with the Airtel account manager which product (IQ, SIP/PRI, cloud telephony) is in use.
 */
export default {
  id: 'airtel',
  name: 'Airtel telephony',
  category: 'Telephony',
  mode: 'ingest',
  envKeys: [],
  setup: 'No Airtel API to pull from. Push call costs to /api/vendors/airtel/usage or enter the invoice figure by hand.',

  async collect({ now, store, manual }) {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const events = await store.eventsFor('airtel', { since: monthStart });

    const byDay = new Map();
    const byProduct = {};
    let spend = 0;
    let seconds = 0;
    for (const e of events) {
      spend += e.costInr;
      seconds += Number(e.units?.billsec) || 0;
      const day = e.ts.slice(0, 10);
      byDay.set(day, (byDay.get(day) || 0) + e.costInr);
      byProduct[e.product] = (byProduct[e.product] || 0) + e.costInr;
    }

    const hasEvents = events.length > 0;
    return {
      spendInr: hasEvents ? Math.round(spend * 100) / 100 : (manual?.spendMtdInr ?? null),
      spendBasis: hasEvents ? 'billed' : manual?.spendMtdInr !== undefined ? 'manual' : null,
      byProduct,
      series: Array.from(byDay, ([day, inr]) => ({ day, inr: Math.round(inr * 100) / 100 })).sort((a, b) => a.day.localeCompare(b.day)),
      usage: hasEvents
        ? [
            { label: 'Calls recorded this month', value: events.length, unit: 'calls' },
            { label: 'Talk time', value: Math.round(seconds / 60), unit: 'min' },
          ]
        : [],
      notes: hasEvents ? [] : ['No Airtel call costs received yet this month.'],
      unverified: ['No documented Airtel API for balance or invoices. Figures are only as complete as what is pushed or typed in.'],
      freshness: hasEvents ? 'as pushed' : manual ? `typed in ${manual.updatedAt}` : null,
    };
  },
};

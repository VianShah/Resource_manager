import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RATES = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../config/sarvam-rates.json'), 'utf8'));

/**
 * Sarvam has NO documented usage, balance or billing API (checked 26-Nov-2026), so our own
 * voice agents report each call and we price it from config/sarvam-rates.json.
 * Event body (POST /api/vendors/sarvam/usage, bearer token):
 *   { ref, ts?, kind: 'stt'|'stt_diarized'|'tts_bulbul_v4_flash'|'tts_bulbul_v3'|'translate'|'llm_sarvam_105b',
 *     product?, campaign?, units: { seconds | chars | input_tokens, output_tokens, cached_tokens } }
 * Credits left is typed in by hand (Sarvam dashboard > Settings > Billing).
 */
export function priceSarvamEvent(event, rates = RATES.rates) {
  const rate = rates[event.kind];
  if (!rate) {
    const err = new Error(`Unknown Sarvam kind "${event.kind}". Use one of: ${Object.keys(rates).join(', ')}`);
    err.statusCode = 422;
    throw err;
  }
  const u = event.units || {};
  let inr;
  if (rate.unit === 'minute') inr = ((Number(u.seconds) || 0) / 60) * rate.inr;
  else if (rate.unit === '1000_chars') inr = ((Number(u.chars) || 0) / 1000) * rate.inr;
  else if (rate.unit === '1m_tokens') {
    const cached = Number(u.cached_tokens) || 0;
    const input = Math.max((Number(u.input_tokens) || 0) - cached, 0);
    inr = (input * rate.input_inr + cached * rate.cached_input_inr + (Number(u.output_tokens) || 0) * rate.output_inr) / 1e6;
  }
  return Math.round(inr * 10000) / 10000;
}

export default {
  id: 'sarvam',
  name: 'Sarvam AI',
  category: 'Voice AI',
  mode: 'ingest',
  envKeys: [],
  setup: 'Sarvam has no usage API. Have each voice agent POST its usage to /api/vendors/sarvam/usage and enter Credits Left by hand.',
  priceEvent: priceSarvamEvent,

  async collect({ now, store, manual }) {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const events = await store.eventsFor('sarvam', { since: monthStart });
    const byProduct = {};
    const byKind = {};
    const byDay = new Map();
    let spend = 0;
    for (const e of events) {
      spend += e.costInr;
      byProduct[e.product] = (byProduct[e.product] || 0) + e.costInr;
      byKind[e.kind || 'other'] = (byKind[e.kind || 'other'] || 0) + e.costInr;
      const d = e.ts.slice(0, 10);
      byDay.set(d, (byDay.get(d) || 0) + e.costInr);
    }
    const hasEvents = events.length > 0;
    return {
      spendInr: hasEvents ? Math.round(spend * 100) / 100 : null,
      spendBasis: hasEvents ? 'estimated' : null,
      byProduct,
      series: Array.from(byDay, ([day, inr]) => ({ day, inr: Math.round(inr * 100) / 100 })).sort((a, b) => a.day.localeCompare(b.day)),
      usage: [
        { label: 'Usage events this month', value: events.length, unit: 'events' },
        ...Object.entries(byKind).map(([k, v]) => ({ label: `Spend: ${k}`, value: Math.round(v * 100) / 100, unit: '₹' })),
      ],
      notes: hasEvents ? [] : ['No Sarvam usage received yet. Add the logging call to your voice agents.'],
      unverified: [
        `Prices are pay-as-you-go, ex-GST, from the Sarvam docs on ${RATES.checked}; the page shows no effective date. FOR FOUNDER REVIEW before quoting.`,
        'Pro/Growth/Business plan rates are not in the table.',
        'Only as complete as what the agents report. Reconcile weekly against Credits Left.',
      ],
      freshness: hasEvents ? 'as logged by agents' : null,
    };
  },
};

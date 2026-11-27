/**
 * ElevenLabs. Pulls the subscription (characters used / limit, tier, next invoice) and, where the
 * workspace is billed by cost, month-to-date cost from the workspace analytics endpoint.
 * Docs: https://elevenlabs.io/docs/api-reference/user/subscription/get
 *       https://elevenlabs.io/docs/api-reference/analytics/workspace/cost-usage
 * Use a restricted key (read scopes only). Which scope each endpoint needs is not stated in the
 * docs, so test with the restricted key before relying on it (UNVERIFIED).
 */
const BASE = (env) => `https://${env.ELEVENLABS_API_HOST || 'api.elevenlabs.io'}`;

function toInr(amount, currency, usdInr) {
  const c = String(currency || '').toLowerCase();
  if (c === 'inr') return amount;
  if (c === 'usd') return amount * usdInr;
  return null; // never guess an exchange rate for other currencies
}

export default {
  id: 'elevenlabs',
  name: 'ElevenLabs',
  category: 'Voice AI',
  mode: 'api',
  envKeys: ['ELEVENLABS_API_KEY'],
  setup: 'Create a restricted ElevenLabs API key (user_read, workspace_analytics_full_read, convai_read) and set ELEVENLABS_API_KEY in .env.',

  async collect({ env, fetch, now, usdInr }) {
    const headers = { 'xi-api-key': env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' };
    const unverified = [
      'Which API key scope each endpoint needs is not documented; test with a restricted key.',
      'Cost figures are in the workspace currency; non-USD/INR currencies are not converted.',
    ];
    const notes = [];

    const subResp = await fetch(`${BASE(env)}/v1/user/subscription`, { headers });
    if (!subResp.ok) throw new Error(`ElevenLabs subscription API ${subResp.status}`);
    const sub = await subResp.json();

    const used = Number(sub.character_count);
    const limit = Number(sub.character_limit);
    const usage = [
      { label: 'Plan', value: sub.tier || 'unknown', unit: '' },
      { label: 'Credits used', value: Number.isFinite(used) ? used : null, unit: 'credits' },
      { label: 'Credit limit', value: Number.isFinite(limit) ? limit : null, unit: 'credits' },
    ];
    if (Number.isFinite(used) && limit > 0) usage.push({ label: 'Quota used', value: Math.round((used / limit) * 1000) / 10, unit: '%' });
    if (sub.next_character_count_reset_unix) {
      usage.push({ label: 'Quota resets', value: new Date(sub.next_character_count_reset_unix * 1000).toISOString().slice(0, 10), unit: '' });
    }
    if (sub.status && sub.status !== 'active') notes.push(`Subscription status: ${sub.status}`);

    // Month-to-date cost (cost-billed workspaces). Failure here is reported, not fatal.
    let spendInr = null;
    let spendBasis = null;
    const series = [];
    try {
      const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
      const resp = await fetch(`${BASE(env)}/v1/workspace/analytics/usage`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ start_time: start, end_time: now.getTime(), interval_seconds: 86400 }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const total = Number(data.total_cost);
        if (Number.isFinite(total)) {
          spendInr = toInr(total, sub.currency, usdInr);
          if (spendInr !== null) spendBasis = 'billed';
        }
      } else {
        notes.push(`Cost analytics not available (HTTP ${resp.status}); the workspace may be credit-billed or the key lacks the scope.`);
      }
    } catch (err) {
      notes.push('Cost analytics call failed; showing subscription data only.');
    }

    // Fall back to the next invoice figure, clearly labelled, so the card is never silently empty.
    const due = Number(sub.next_invoice?.amount_due_cents);
    if (spendInr === null && Number.isFinite(due)) {
      notes.push(`Next invoice amount due: ${(due / 100).toFixed(2)} ${String(sub.currency || '').toUpperCase()} (not month-to-date spend).`);
    }

    return { spendInr, spendBasis, series, usage, notes, unverified, freshness: 'API, refreshed every minute at most' };
  },
};

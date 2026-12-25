/**
 * Kollect cost per client, campaign and channel. Read-only: talks to Kollect's own MCP endpoint with an ANALYST key
 * (KOLLECT_MCP_URL + KOLLECT_MCP_KEY, set in the host's environment, never in the repo) and only ever calls its
 * read-only kollect_sql tool. Kollect runs that as a role that can read the curated views and cannot write.
 * Prices come from Kollect's own cost_rates view, so no rate is hardcoded here.
 *
 * Cost per campaign = AI agent minutes x agent rate + telephony pulses x trunk rate + WhatsApp messages x message rate.
 * These are ESTIMATES (Kollect's note on the agent rates says "confirm against the invoice"), not invoices.
 */
export const KOLLECT_NOTES = {
  waRate: 'WhatsApp is priced at the single per-message rate in cost_rates (Meta utility). Marketing templates cost more, so marketing sends are understated. VERIFY with Interakt/Meta billing.',
  voiceLastAttempt: 'AI-voice calls are tied to a campaign through each contact\'s LAST attempt only, so earlier retries are not in the campaign row. They are counted in "Not tied to a campaign".',
  agentRates: 'Agent per-minute rates in cost_rates are marked "confirm against the invoice". Estimate until checked.',
};

export function kollectConfigured(env = process.env) {
  return Boolean(env.KOLLECT_MCP_URL && env.KOLLECT_MCP_KEY);
}

/** Put bound values into the SQL as literals (kollect_sql takes no parameters). Only plain ids and ISO dates pass. */
export function inlineParams(sql, params = []) {
  return sql.replace(/\$(\d+)/g, (_, n) => {
    const v = params[Number(n) - 1];
    if (typeof v !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(v)) throw new Error(`Refusing unsafe query value for $${n}.`);
    return `'${v}'`;
  });
}

/** Runs SELECTs through Kollect's MCP endpoint (JSON-RPC over HTTP), one tools/call per query. */
export function kollectQuery(env = process.env, fetchImpl = fetch) {
  if (!kollectConfigured(env)) throw new Error('KOLLECT_MCP_URL / KOLLECT_MCP_KEY are not set.');
  let id = 0;
  return async (sql, params = []) => {
    const res = await fetchImpl(env.KOLLECT_MCP_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-kollect-mcp-key': env.KOLLECT_MCP_KEY },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name: 'kollect_sql', arguments: { sql: inlineParams(sql, params), limit: 1000 } } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401) throw new Error('Kollect rejected the key in KOLLECT_MCP_KEY (HTTP 401): it is unknown or revoked. Create a new Analyst key in Kollect (Settings > Credentials > MCP keys), replace KOLLECT_MCP_KEY and redeploy.');
    if (!res.ok) throw new Error(`Kollect answered HTTP ${res.status}.`);
    const rpc = await res.json();
    if (rpc.error) throw new Error(`Kollect: ${rpc.error.message}`);
    const text = rpc.result?.content?.[0]?.text;
    let body;
    try { body = JSON.parse(text); } catch { throw new Error('Kollect returned something that is not JSON.'); }
    if (body?.ok === false) throw new Error(`Kollect refused (${body.code}): ${String(body.message).slice(0, 160)}`);
    const rows = body?.data?.rows ?? body?.rows;
    if (!Array.isArray(rows)) throw new Error('Kollect returned no rows array.');
    if ((body?.data?.truncated ?? body?.truncated) === true) throw new Error('Kollect truncated the result at 1,000 rows. Pick a shorter range.');
    return rows;
  };
}

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => Number(n) || 0;

/** Latest rate per provider+unit that was in force on `asOf`. Pure. */
export function pickRates(rows, asOf) {
  const out = {};
  const sorted = [...rows]
    .filter((r) => String(r.effective_from) <= asOf)
    .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)) || String(b.created_at).localeCompare(String(a.created_at)));
  for (const r of sorted) {
    const key = `${r.provider}:${r.unit}`;
    if (!out[key]) out[key] = { inr: num(r.rate_inr), pulseSeconds: num(r.pulse_seconds) || 60, note: r.note };
  }
  return out;
}

/** Cost of one row of aggregated activity. Pure. */
export function priceRow(row, rates) {
  const agent = rates[`${row.agentProvider}:per_minute`];
  const trunk = rates['vobiz:per_minute'];
  const wa = rates['interakt:per_message'];
  const agentMinutes = num(row.agentMinutes); // sum of per-call minutes, each rounded up
  const trunkMinutes = (num(row.trunkPulses) * (trunk?.pulseSeconds || 60)) / 60;
  const parts = {
    agent: r2(agentMinutes * (agent?.inr || 0)),
    telephony: r2(trunkMinutes * (trunk?.inr || 0)),
    whatsapp: r2(num(row.waMessages) * (wa?.inr || 0)),
  };
  return { parts, costInr: r2(parts.agent + parts.telephony + parts.whatsapp), minutes: r2(trunkMinutes), missing: [
    ...(row.agentMinutes && !agent ? [`no per-minute rate for ${row.agentProvider}`] : []),
    ...(row.trunkPulses && !trunk ? ['no trunk rate'] : []),
    ...(row.waMessages && !wa ? ['no WhatsApp rate'] : []),
  ] };
}

// Timestamps in Kollect are UTC; the range is IST days, so both ends are IST midnights.
const WINDOW = "client_id = $1 and %COL% >= ($2::date::timestamp at time zone 'Asia/Kolkata') and %COL% < (($3::date + 1)::timestamp at time zone 'Asia/Kolkata')";

/**
 * Everything one Kollect client received between `from` and `to` (IST days, inclusive), by campaign and channel.
 * @param {{query: (sql:string, params:any[])=>Promise<any[]>, clientId: string, from: string, to: string}} a
 */
export async function kollectTenant({ query, clientId, from, to }) {
  const win = (col) => WINDOW.replaceAll('%COL%', col);
  const [rateRows, wa, voice, ivr, tele, voiceAll] = await Promise.all([
    query('select provider, unit, rate_inr, pulse_seconds, effective_from, created_at, note from cost_rates where client_id = $1', [clientId]),
    query(
      `select m.campaign_id::text as id, coalesce(c.name, '(no campaign)') as name, m.message_type,
              count(*) filter (where m.status <> 'failed') as sent,
              count(*) filter (where m.status in ('delivered','read','clicked')) as delivered
         from wa_messages m left join wa_campaigns c on c.id = m.campaign_id
        where m.client_id = $1 and m.sent_at >= ($2::date::timestamp at time zone 'Asia/Kolkata') and m.sent_at < (($3::date + 1)::timestamp at time zone 'Asia/Kolkata')
        group by 1, 2, 3`,
      [clientId, from, to]
    ),
    query(
      `select s.campaign_row::text as id, coalesce(c.name, '(unnamed)') as name, coalesce(l.provider, 'sarvam') as provider,
              count(*) as attempts, count(*) filter (where l.billsec > 0) as answered,
              coalesce(sum(ceil(l.billsec / 60.0)), 0) as agent_minutes, coalesce(sum(ceil(l.billsec / 30.0)), 0) as pulses
         from sarvam_campaign_contacts s
         join call_logs l on l.conversation_id::text = s.last_attempt_id::text
         left join sarvam_campaigns c on c.id::text = s.campaign_row::text
        where s.client_id = $1 and l.called_at >= ($2::date::timestamp at time zone 'Asia/Kolkata') and l.called_at < (($3::date + 1)::timestamp at time zone 'Asia/Kolkata')
        group by 1, 2, 3`,
      [clientId, from, to]
    ),
    query(
      `select k.campaign_id::text as id, coalesce(c.name, '(unnamed)') as name,
              count(*) as attempts, count(*) filter (where l.billsec > 0) as answered,
              coalesce(sum(ceil(l.billsec / 30.0)), 0) as pulses
         from ivr_contacts k
         join call_logs l on l.id = k.call_log_id
         left join ivr_campaigns c on c.id = k.campaign_id
        where k.client_id = $1 and l.called_at >= ($2::date::timestamp at time zone 'Asia/Kolkata') and l.called_at < (($3::date + 1)::timestamp at time zone 'Asia/Kolkata')
        group by 1, 2`,
      [clientId, from, to]
    ),
    query(
      `select count(*) as attempts, count(*) filter (where billsec > 0) as answered, coalesce(sum(ceil(billsec / 30.0)), 0) as pulses
         from call_logs where ${win('called_at')} and channel = 'telecaller'`,
      [clientId, from, to]
    ),
    query(
      `select coalesce(provider, 'unknown') as provider, count(*) as attempts, count(*) filter (where billsec > 0) as answered,
              coalesce(sum(ceil(billsec / 60.0)), 0) as agent_minutes, coalesce(sum(ceil(billsec / 30.0)), 0) as pulses
         from call_logs where ${win('called_at')} and channel = 'voice' group by 1`,
      [clientId, from, to]
    ),
  ]);

  const rates = pickRates(rateRows, to);
  const rows = [];
  for (const w of wa) {
    const p = priceRow({ waMessages: w.sent }, rates);
    rows.push({ channel: 'whatsapp', kind: w.message_type, id: w.id, name: w.name, sent: num(w.sent), delivered: num(w.delivered), answered: null, ...p });
  }
  for (const v of voice) {
    const p = priceRow({ agentProvider: v.provider, agentMinutes: v.agent_minutes, trunkPulses: v.pulses }, rates);
    rows.push({ channel: 'ai-voice', kind: v.provider, id: v.id, name: v.name, sent: num(v.attempts), delivered: null, answered: num(v.answered), ...p });
  }
  // Whatever the campaign link does not reach (earlier retries, calls outside a campaign) still cost money: show it as
  // its own row so the channel total equals every AI-voice call in the range.
  for (const all of voiceAll) {
    const linked = voice.filter((v) => v.provider === all.provider);
    const left = (k) => Math.max(0, num(all[k]) - linked.reduce((sum, v) => sum + num(v[k]), 0));
    if (!left('attempts')) continue;
    const p = priceRow({ agentProvider: all.provider, agentMinutes: left('agent_minutes'), trunkPulses: left('pulses') }, rates);
    rows.push({ channel: 'ai-voice', kind: all.provider, id: `unlinked-${all.provider}`, name: `Not tied to a campaign (${all.provider})`, sent: left('attempts'), delivered: null, answered: left('answered'), ...p });
  }
  for (const i of ivr) {
    const p = priceRow({ trunkPulses: i.pulses }, rates);
    rows.push({ channel: 'ivr', kind: 'ivr', id: i.id, name: i.name, sent: num(i.attempts), delivered: null, answered: num(i.answered), ...p });
  }
  const t = tele[0];
  if (t && num(t.attempts)) {
    const p = priceRow({ trunkPulses: t.pulses }, rates);
    rows.push({ channel: 'telecaller', kind: 'telecaller', id: 'telecaller', name: 'Telecaller calls (telephony only)', sent: num(t.attempts), delivered: null, answered: num(t.answered), ...p });
  }

  const byChannel = {};
  for (const r of rows) {
    const c = (byChannel[r.channel] ||= { channel: r.channel, sent: 0, answered: 0, costInr: 0 });
    c.sent += r.sent; c.answered += r.answered || 0; c.costInr = r2(c.costInr + r.costInr);
  }
  const missing = [...new Set(rows.flatMap((r) => r.missing))];
  return {
    clientId, from, to,
    campaigns: rows.sort((a, b) => b.costInr - a.costInr),
    byChannel: Object.values(byChannel).sort((a, b) => b.costInr - a.costInr),
    totalInr: r2(rows.reduce((t0, r) => t0 + r.costInr, 0)),
    rates: Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, { inr: v.inr, pulseSeconds: v.pulseSeconds }])),
    notes: [KOLLECT_NOTES.waRate, KOLLECT_NOTES.voiceLastAttempt, KOLLECT_NOTES.agentRates, ...missing.map((m) => `Missing rate: ${m}. Cost shown as ₹0 for it.`)],
  };
}

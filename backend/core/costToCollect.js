/**
 * Cost to collect, per DPD bucket: what we spent to collect ÷ what was collected, and what the collection earns us.
 *
 *   cost to collect   = cost ÷ amount collected (rupees per ₹100 collected)
 *   payout            = amount collected × the client's payout % for that bucket
 *   margin            = payout − cost
 *
 * Collections and activity come from Kollect (read-only). Costs are the client's real service lines from the client
 * page; each line is split over buckets by the activity that caused it (see DRIVERS).
 * Payout rates are commercial terms: they live in the git-ignored client config ("payoutPct"), never in this repo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickRates } from './kollectCost.js';

export const CAPTURE_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/kollect-capture.json'); // git-ignored

export const BUCKETS = [
  { id: '0-30', from: 0 },
  { id: '30-60', from: 30 },
  { id: '60-90', from: 60 },
  { id: '90-180', from: 90 },
  { id: '180-360', from: 180 },
  { id: '360-700', from: 360 },
  { id: '700+', from: 700 },
];
export const NO_BUCKET = 'none';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => Number(n) || 0;

/** Kollect DPD label ("5+", "90+", "180-360", "361-700", "days:30") to a payout bucket. Pure. */
export function bucketOf(label) {
  const m = /^(?:days:)?(\d+)/.exec(String(label || '').trim());
  if (!m) return NO_BUCKET;
  const days = Number(m[1]);
  return [...BUCKETS].reverse().find((b) => days >= b.from).id;
}

const IST = (col) => `${col} >= ($2::date::timestamp at time zone 'Asia/Kolkata') and ${col} < (($3::date + 1)::timestamp at time zone 'Asia/Kolkata')`;
const DAYS = 'p.received_date - l.last_overdue_emi_date';

export const SQL = {
  // Answered calls only: an unanswered call costs nothing.
  activity: `select coalesce(c.dpd_label, '(none)') as label, l.channel, coalesce(l.provider, 'unknown') as provider,
      coalesce(v.label, t.name, l.provider, 'unknown') as agent, count(*) as answered, count(*) filter (where l.ptp_date is not null) as ptps,
      coalesce(sum(ceil(l.billsec / 60.0)), 0) as agent_minutes, coalesce(sum(ceil(l.billsec / 30.0)), 0) as pulses
    from call_logs l left join customers c on c.user_id = l.user_id and c.client_id = l.client_id
      left join voice_agents v on v.id = l.voice_agent_id left join telecallers t on t.id = l.telecaller_id
    where l.client_id = $1 and ${IST('l.called_at')} and l.billsec > 0 group by 1, 2, 3, 4`,
  messages: `select coalesce(c.dpd_label, '(none)') as label, coalesce(m.template_name, '(' || m.message_type || ')') as name,
      lower(coalesce(t.meta_category, t.category, 'unknown')) as category, count(*) as sent,
      count(*) filter (where m.status in ('delivered', 'read', 'clicked')) as delivered,
      count(*) filter (where m.status in ('read', 'clicked')) as read, count(*) filter (where m.clicked_button is not null) as clicked
    from wa_messages m left join customers c on c.user_id = m.user_id and c.client_id = m.client_id
      left join wa_templates t on t.name = m.template_name and t.client_id = m.client_id
    where m.client_id = $1 and m.status <> 'failed' and ${IST('m.sent_at')} group by 1, 2, 3`,
  // Label: the loan's allocation label; a loan without one falls back to days overdue on the payment date.
  // Item: the exact message or call Kollect credits (last engagement in the 7 days before the payment).
  // Payers: customers counted once per day.
  payments: `select coalesce(l.dpd_label, case when ${DAYS} is null then '(none)' else 'days:' || (${DAYS})::text end) as label,
      coalesce(p.attributed_channel, 'unknown') as channel,
      coalesce(m.template_name, '(' || m.message_type || ')', v.label, t.name, c.provider) as item,
      count(*) as payments, count(distinct (p.user_id, p.received_date)) as payers, sum(p.amount) as amount
    from payments p left join loans l on l.loan_id = p.loan_id and l.client_id = p.client_id
      left join wa_messages m on p.attributed_channel = 'whatsapp' and m.id::text = trim(both '"' from p.attribution_evidence::text)
      left join call_logs c on p.attributed_channel in ('voice', 'telecaller', 'ivr') and c.id::text = trim(both '"' from p.attribution_evidence::text)
      left join voice_agents v on v.id = c.voice_agent_id left join telecallers t on t.id = c.telecaller_id
    where p.client_id = $1 and p.received_date >= $2::date and p.received_date <= $3::date group by 1, 2, 3`,
  rates: 'select provider, unit, rate_inr, pulse_seconds, effective_from, created_at, note from cost_rates where client_id = $1',
};

export async function readKollect({ query, clientId, from, to }) {
  const range = [clientId, from, to];
  const [activity, messages, payments, rates] = await Promise.all([
    query(SQL.activity, range), query(SQL.messages, range), query(SQL.payments, range), query(SQL.rates, [clientId]),
  ]);
  return { activity, messages, payments, rates, asOf: null };
}

/** Saved day-by-day totals (no borrower data), for a machine without a Kollect key. Null when it cannot cover the range. */
export function readCapture({ clientId, from, to, file = CAPTURE_FILE }) {
  if (!fs.existsSync(file)) return null;
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (c.clientId !== clientId || from < c.from || to > c.to) return null;
  const inRange = (r) => r.day >= from && r.day <= to;
  return { activity: c.activity.filter(inRange), messages: c.messages.filter(inRange), payments: c.payments.filter(inRange), rates: c.rates, asOf: c.asOf };
}

// What drives each service line. Anything not listed (AWS, Voiz speech …) follows the direct cost of the bucket.
const DRIVERS = { 'sarvam-voice': 'voiceMinutes', vobiz: 'pulses', 'vobiz-numbers': 'pulses', interakt: 'messages' };

/** The cost sources shown to the user, in this order. */
export const SOURCES = [
  { id: 'whatsapp', name: 'WhatsApp' },
  { id: 'sms', name: 'SMS' },
  { id: 'vobiz', name: 'Vobiz calls' },
  { id: 'numbers', name: 'Vobiz numbers (bought, swapped, rented)' },
  { id: 'sarvam', name: 'Sarvam' },
  { id: 'aws', name: 'AWS' },
  { id: 'other', name: 'Other' },
];
const sourceOf = (id) => ({ interakt: 'whatsapp', vobiz: 'vobiz', 'vobiz-numbers': 'numbers', 'sarvam-voice': 'sarvam' }[id] || (id.startsWith('aws') ? 'aws' : 'other'));

// A winner needs enough volume, or one lucky payment would top the list.
export const MIN = { payers: 5, delivered: 100, answered: 20 };

/**
 * Best channel, WhatsApp template and calling agent per bucket (and 'all'). Pure.
 * Templates and agents rank by paying customers per 100 delivered messages / answered calls; channels by amount collected.
 * `unit` = rupees per WhatsApp message, Sarvam agent minute and Vobiz pulse, from the costs above.
 */
export function bestPerformers(kollect, unit) {
  const out = {};
  for (const id of ['all', ...BUCKETS.map((b) => b.id)]) {
    const mine = (r) => id === 'all' || bucketOf(r.label) === id;
    const items = new Map(); // "channel|name"
    const item = (channel, name) => {
      const key = `${channel}|${name}`;
      if (!items.has(key)) items.set(key, { channel, name, sent: 0, delivered: 0, read: 0, answered: 0, ptps: 0, payers: 0, collectedInr: 0, costInr: 0 });
      return items.get(key);
    };
    for (const m of kollect.messages.filter(mine)) {
      const t = item('whatsapp', m.name);
      t.sent += num(m.sent); t.delivered += num(m.delivered); t.read += num(m.read);
      t.costInr += num(m.sent) * unit.message;
    }
    for (const a of kollect.activity.filter(mine)) {
      const t = item(a.channel, a.agent);
      t.answered += num(a.answered); t.ptps += num(a.ptps);
      t.costInr += num(a.pulses) * unit.pulse + (a.channel === 'voice' && a.provider === 'sarvam' ? num(a.agent_minutes) * unit.minute : 0);
    }
    for (const p of kollect.payments.filter(mine)) {
      if (p.channel === 'zero_touch' || p.channel === 'unknown') continue; // nothing we did
      const t = item(p.channel, p.item || 'unknown');
      t.payers += num(p.payers); t.collectedInr += num(p.amount);
    }
    const list = [...items.values()].map((t) => {
      const base = t.channel === 'whatsapp' ? t.delivered : t.answered;
      return {
        ...t, collectedInr: r2(t.collectedInr), costInr: r2(t.costInr),
        payersPer100: base > 0 ? r2((t.payers / base) * 100) : null,
        costPer100Inr: t.collectedInr > 0 ? r2((t.costInr / t.collectedInr) * 100) : null,
        enough: t.payers >= MIN.payers && base >= (t.channel === 'whatsapp' ? MIN.delivered : MIN.answered),
      };
    });
    const rank = (rows) => rows.sort((a, b) => Number(b.enough) - Number(a.enough) || num(b.payersPer100) - num(a.payersPer100) || b.collectedInr - a.collectedInr);
    const channels = [...new Set(list.map((t) => t.channel))].map((channel) => {
      const of = list.filter((t) => t.channel === channel);
      const total = (k) => of.reduce((s, t) => s + t[k], 0);
      const collectedInr = total('collectedInr');
      return { channel, payers: total('payers'), collectedInr: r2(collectedInr), costInr: r2(total('costInr')), costPer100Inr: collectedInr > 0 ? r2((total('costInr') / collectedInr) * 100) : null };
    }).filter((c) => c.collectedInr > 0 || c.costInr > 0).sort((a, b) => b.collectedInr - a.collectedInr);
    if (!channels.length) continue;
    out[id] = {
      channels,
      templates: rank(list.filter((t) => t.channel === 'whatsapp')).slice(0, 8),
      agents: rank(list.filter((t) => t.channel === 'voice' || t.channel === 'telecaller')),
    };
  }
  return out;
}

/** @param {{kollect: object, services: {id:string,name:string,grossInr:number,numberInr?:number}[], payoutPct?: Record<string, number>, to: string}} a */
export function costToCollect({ kollect, services, payoutPct = {}, to }) {
  const rows = new Map([...BUCKETS.map((b) => b.id), NO_BUCKET].map((id) => [id, {
    id, collectedInr: 0, payments: 0, zeroTouchInr: 0, voiceMinutes: 0, pulses: 0, messages: 0, costInr: 0, bySource: Object.fromEntries(SOURCES.map((x) => [x.id, 0])),
  }]));
  const at = (label) => rows.get(bucketOf(label));
  for (const p of kollect.payments) {
    const r = at(p.label);
    r.collectedInr += num(p.amount);
    r.payments += num(p.payments);
    if (p.channel === 'zero_touch') r.zeroTouchInr += num(p.amount);
  }
  for (const a of kollect.activity) {
    const r = at(a.label);
    r.pulses += num(a.pulses);
    if (a.channel === 'voice' && a.provider === 'sarvam') r.voiceMinutes += num(a.agent_minutes);
  }
  for (const m of kollect.messages) at(m.label).messages += num(m.sent);

  const list = [...rows.values()];
  const sum = (key) => list.reduce((s, r) => s + r[key], 0);
  const lines = services.filter((s) => s.grossInr > 0).flatMap((s) => {
    const numbers = s.id === 'vobiz' ? Math.min(num(s.numberInr), s.grossInr) : 0;
    return [
      { id: s.id, name: s.name, inr: s.grossInr - numbers },
      ...(numbers > 0 ? [{ id: 'vobiz-numbers', name: 'Vobiz numbers (bought, swapped, rented)', inr: numbers }] : []),
    ];
  });
  const notes = [];

  // WhatsApp: no invoice line on the client page yet, so price the messages at Kollect's own rate.
  if (!lines.some((l) => l.id === 'interakt') && sum('messages') > 0) {
    const marketing = kollect.messages.reduce((n, m) => n + (m.category === 'marketing' ? num(m.sent) : 0), 0);
    const wa = pickRates(kollect.rates, to)['interakt:per_message'];
    if (wa) {
      lines.push({ id: 'interakt', name: 'WhatsApp (estimate)', inr: r2(sum('messages') * wa.inr) });
      notes.push(`WhatsApp is an estimate: messages sent × ₹${wa.inr}, the utility rate in Kollect. ${marketing.toLocaleString('en-IN')} were marketing messages, which cost more; messages never delivered are priced too. VERIFY against the bill.`);
    } else notes.push('WhatsApp cost is missing: Kollect has no per-message rate.');
  }

  const spread = (line, key) => {
    const total = sum(key);
    if (total <= 0) return false;
    // Weights are read before any cost is added, so splitting by costInr stays correct.
    const weights = list.map((r) => r[key] / total);
    list.forEach((r, i) => {
      r.costInr += line.inr * weights[i];
      for (const l of line.parts || [line]) r.bySource[sourceOf(l.id)] += l.inr * weights[i];
    });
    return true;
  };
  const shared = [];
  for (const l of lines) if (!DRIVERS[l.id] || !spread(l, DRIVERS[l.id])) shared.push(l);
  let unplacedInr = 0;
  if (shared.length) {
    const all = { inr: shared.reduce((s, l) => s + l.inr, 0), parts: shared };
    if (!spread(all, 'costInr')) unplacedInr = all.inr;
  }

  const finish = (r) => ({
    ...r,
    costPer100Inr: r.collectedInr > 0 ? r2((r.costInr / r.collectedInr) * 100) : null,
    marginInr: r.payoutInr === null ? null : r2(r.payoutInr - r.costInr),
    marginExZeroTouchInr: r.payoutInr === null ? null : r2(r.payoutExZeroTouchInr - r.costInr),
  });
  const buckets = list
    .filter((r) => r.collectedInr > 0 || r.costInr > 0)
    .map((r) => {
      const pct = r.id === NO_BUCKET || !Number.isFinite(payoutPct[r.id]) ? null : payoutPct[r.id];
      return finish({
        id: r.id, payments: r.payments, collectedInr: r2(r.collectedInr), zeroTouchInr: r2(r.zeroTouchInr), costInr: r2(r.costInr), payoutPct: pct,
        bySource: Object.fromEntries(Object.entries(r.bySource).map(([k, v]) => [k, r2(v)])),
        payoutInr: pct === null ? null : r2((r.collectedInr * pct) / 100),
        payoutExZeroTouchInr: pct === null ? null : r2(((r.collectedInr - r.zeroTouchInr) * pct) / 100),
      });
    });
  const add = (key) => r2(buckets.reduce((s, b) => s + num(b[key]), 0));
  const hasPayout = buckets.some((b) => b.payoutInr !== null);
  const total = finish({
    payments: add('payments'), collectedInr: add('collectedInr'), zeroTouchInr: add('zeroTouchInr'),
    costInr: r2(lines.reduce((s, l) => s + l.inr, 0)),
    payoutInr: hasPayout ? add('payoutInr') : null,
    payoutExZeroTouchInr: hasPayout ? add('payoutExZeroTouchInr') : null,
  });

  const inrOf = (id) => num(lines.find((l) => l.id === id)?.inr);
  const per = (inr, n) => (n > 0 ? inr / n : 0);
  const best = bestPerformers(kollect, {
    message: per(inrOf('interakt'), sum('messages')),
    minute: per(inrOf('sarvam-voice'), sum('voiceMinutes')),
    pulse: per(inrOf('vobiz') + inrOf('vobiz-numbers'), sum('pulses')),
  });
  const sources = SOURCES.map((x) => {
    const mine = lines.filter((l) => sourceOf(l.id) === x.id);
    return { ...x, inr: mine.length ? r2(mine.reduce((s, l) => s + l.inr, 0)) : null }; // null = no data, not ₹0
  }).filter((x) => x.id !== 'other' || x.inr);

  const none = buckets.find((b) => b.id === NO_BUCKET);
  if (none?.collectedInr > 0) notes.push(`₹${Math.round(none.collectedInr).toLocaleString('en-IN')} collected has no DPD bucket in Kollect, so it earns no payout here.`);
  if (unplacedInr > 0) notes.push('Some cost could not be split over buckets (no calls or messages in these dates). It is in the total only.');
  if (!hasPayout) notes.push('No payout % is set for this client, so payout and margin are not shown.');
  notes.push('Bucket = the DPD label Kollect holds now for the loan (payments) or borrower (calls and messages). A borrower moved to another bucket takes earlier activity along.');
  notes.push('Cost per bucket is an estimate: Sarvam is split by agent minutes, Vobiz by call pulses, WhatsApp by messages, and the rest by those costs.');
  notes.push('Telecaller salaries are not included.');
  notes.push('SMS is not included: Kollect\'s read-only data has no SMS messages, templates or costs.');
  notes.push(`Best template and agent = most paying customers per 100 delivered messages or answered calls, with at least ${MIN.payers} payers and ${MIN.delivered} delivered or ${MIN.answered} answered. Kollect credits a payment to the last contact in the 7 days before it, so this shows what came before payments, not proof of cause.`);
  return { total, buckets, sources, best, costLines: lines.map((l) => ({ ...l, inr: r2(l.inr) })), notes, asOf: kollect.asOf };
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

import { clearCache, fetchTenant, peekTenant } from '../api/client.js';
import CostToCollect from './CostToCollect.jsx';
import DateRange from './DateRange.jsx';
import Section from './Section.jsx';

const CHANNEL_LABEL = { 'ai-voice': 'AI voice calls', whatsapp: 'WhatsApp', ivr: 'IVR', telecaller: 'Telecaller calls' };
const CHANNEL_COLOUR = { 'ai-voice': '#0B9E84', whatsapp: '#1A7FD4', ivr: '#E8A838', telecaller: '#D95F4B' };

const inr = (n) =>
  n === null || n === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
const count = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('en-IN').format(n));

const istDay = (d) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
export const defaultRange = () => {
  const now = new Date();
  return { from: istDay(new Date(now.getTime() - 6 * 86_400_000)), to: istDay(now) };
};

const profitOf = (cost, billed) => (Number.isFinite(cost) && Number.isFinite(billed) ? billed - cost : null);
function Profit({ cost, billed }) {
  const p = profitOf(cost, billed);
  return <td className={`text-right tabular-nums ${p < 0 ? 'text-[#B8432F]' : 'text-[#087A66]'}`}>{inr(p)}</td>;
}

const VOIZ_PART = { aws: 'AWS infrastructure', livekit: 'LiveKit', vobiz: 'Vobiz phone calls', sarvam: 'Speech and AI' };

/** Voiz money: what the calls cost Predixion against what the client is billed. Both come straight from Voiz. */
function VoizMoney({ voiz }) {
  const loss = voiz.profitInr < 0;
  const tiles = [
    ['Cost', voiz.costInr, 'what we spent', 'text-[#022440]'],
    ['Billed', voiz.billedInr, 'what we charge the client', 'text-[#022440]'],
    [loss ? 'Loss' : 'Profit', voiz.profitInr === null ? null : Math.abs(voiz.profitInr), 'billed − cost', loss ? 'text-[#B8432F]' : 'text-[#087A66]'],
  ];
  return (
    <Section id="voiz-money" title="Voiz: cost and billed" summary={`Cost ${inr(voiz.costInr)} · Billed ${inr(voiz.billedInr)}`}>
      <div className="grid gap-3 sm:grid-cols-3">
        {tiles.map(([label, value, hint, colour]) => (
          <div key={label} className="cp-subcard rounded-xl p-4">
            <div className="text-xs text-zinc-400">{label}</div>
            <div className={`mt-1 text-xl font-bold tabular-nums ${colour}`}>{inr(value)}</div>
            <div className="text-[11px] text-zinc-400">{hint}</div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-zinc-400">
        Cost is made up of {Object.entries(voiz.parts).map(([k, v]) => `${VOIZ_PART[k] || k} ${inr(v)}`).join(', ')}. Voiz works it out from its own rates; it is not an invoice, so do not add it to the client total above.
      </p>
    </Section>
  );
}

/** Calls made without a campaign are listed with the campaigns but are not one, so they are not counted. */
const campaignCount = (rows) => rows.filter((c) => c.id !== 'outside').length;

/** Campaigns of one source, highest cost first. `billed` adds what the client was billed (Voiz only). */
function CampaignTable({ id, title, rows, billed = false }) {
  if (!rows.length) return null;
  return (
    <Section id={id} title={title} summary={`${campaignCount(rows)} campaigns`}>
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full text-left text-xs text-zinc-300">
          <thead className="sticky top-0 bg-white text-zinc-400"><tr><th className="py-2">Campaign</th><th className="text-right">Dials</th><th className="text-right">Answered</th><th className="text-right">Minutes</th><th className="text-right">Cost</th>{billed && <><th className="text-right">Billed</th><th className="text-right">Profit</th></>}</tr></thead>
          <tbody>
            {rows.map((c, i) => (
              <tr key={`${c.id}-${i}`} className="border-t border-zinc-800">
                <td className="py-2 pr-3 font-medium text-[#022440]">{c.name}</td>
                <td className="text-right tabular-nums">{count(c.dials)}</td>
                <td className="text-right tabular-nums">{count(c.answered)}</td>
                <td className="text-right tabular-nums">{count(c.minutes)}</td>
                <td className="text-right tabular-nums">{inr(c.costInr)}</td>
                {billed && <><td className="text-right tabular-nums">{inr(c.billedInr)}</td><Profit cost={c.costInr} billed={c.billedInr} /></>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** What each service cost this client, with the lines behind it. A source that could not be read says why. */
function ServiceCosts({ services, notes, total }) {
  const awsNote = !services.some((s) => s.id.startsWith('aws')) && notes.find((n) => n.startsWith('AWS'));
  return (
    <Section id="services" title="Cost by service" summary={inr(total)}>
      <ul className="divide-y divide-[var(--cp-border)] text-xs text-zinc-300">
        {services.map((s) => (
          <li key={s.id} className="py-2">
            <div className="flex items-baseline gap-3">
              <span className="font-medium text-[#022440]">{s.name}</span>
              <span className="ml-auto text-zinc-400">{total > 0 ? `${Math.round((s.grossInr / total) * 100)}%` : ''}</span>
              <span className="w-24 text-right font-semibold tabular-nums text-[#022440]">{inr(s.grossInr)}</span>
            </div>
            {s.basis && <div className="mt-0.5 text-zinc-400">{s.basis}</div>}
            {(s.details?.length > 0 || s.resources?.length > 0) && (
              <details className="mt-1">
                <summary className="cursor-pointer text-[#087A66]">Show what is behind this</summary>
                <ul className="mt-1 space-y-0.5 pl-4 tabular-nums">
                  {(s.details || []).map((d) => <li key={d}>{d}</li>)}
                  {(s.resources || []).map((r) => (
                    <li key={`${r.product}-${r.service}-${r.name}`} className="flex gap-3"><span className="min-w-0 truncate">{r.name}</span><span className="text-zinc-500">{r.service}</span><span className="ml-auto">{inr(r.inr)}</span></li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
        {awsNote && <li className="flex gap-3 py-2"><span className="font-medium text-[#022440]">AWS</span><span className="ml-auto text-right text-[#B8432F]">Not in the total. {awsNote}</span></li>}
      </ul>
    </Section>
  );
}

/** One client's page: its total, then every campaign with its cost and (for Kollect clients) cost by channel. */
export default function TenantPanel({ clientId: selected, range, onRangeChange: setRange }) {
  const [data, setData] = useState(() => peekTenant(selected, range));
  const [reloads, setReloads] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    if (!selected) return undefined;
    let live = true;
    const kept = peekTenant(selected, range);
    setLoading(!kept);
    setError(null);
    setData(kept); // never show one client's numbers under another client's tab
    fetchTenant(selected, range)
      .then((r) => live && setData(r))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [selected, range]);
  useEffect(() => load(), [load]);
  const reload = () => {
    clearCache();
    setReloads((n) => n + 1);
    load();
  };

  const maxChannel = useMemo(() => Math.max(1, ...(data?.kollect?.byChannel || []).map((c) => c.costInr)), [data]);

  return (
    <section aria-label="Client page">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
        <DateRange from={range.from} to={range.to} onChange={setRange} />
        <button type="button" onClick={reload} className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium text-zinc-200 hover:border-zinc-600" aria-label="Reload this client">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Reload
        </button>
      </div>

      {error && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-[#B8432F]"><AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />{error}</p>
      )}

      {loading && <p className="mt-3 text-xs text-zinc-400">Loading live costs. The first load of a range can take a minute.</p>}

      {data && (
        <div className="mt-4 space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="cp-card rounded-xl p-4"><div className="text-xs text-zinc-400">Client total (all services, allocated)</div><div className="mt-1 text-2xl font-bold tabular-nums text-[#022440]">{inr(data.tenant.grossInr)}</div></div>
            {data.kollect && <div className="cp-card rounded-xl p-4"><div className="text-xs text-zinc-400">Kollect communications (estimate)</div><div className="mt-1 text-2xl font-bold tabular-nums text-[#022440]">{inr(data.kollect.totalInr)}</div></div>}
            <div className="cp-card rounded-xl p-4"><div className="text-xs text-zinc-400">Campaigns</div><div className="mt-1 text-2xl font-bold tabular-nums text-[#022440]">{count(campaignCount(data.voizCampaigns) + (data.kollect ? data.kollect.campaigns.length : data.sarvamCampaigns.length))}</div></div>
          </div>

          {data.voiz && <VoizMoney voiz={data.voiz} />}
          <ServiceCosts services={data.tenant.services} notes={data.notes} total={data.tenant.grossInr} />
          <CostToCollect key={reloads} clientId={selected} from={range.from} to={range.to} />

          {data.kollect && (
            <Section id="channels" title="Cost by communication type" summary={inr(data.kollect.totalInr)}>
              <ul className="mt-2 space-y-1.5">
                {data.kollect.byChannel.map((c) => (
                  <li key={c.channel} className="flex items-center gap-2 text-xs text-zinc-300">
                    <span className="w-32 shrink-0">{CHANNEL_LABEL[c.channel] || c.channel}</span>
                    <span className="h-2 rounded" style={{ width: `${Math.max(2, (c.costInr / maxChannel) * 55)}%`, background: CHANNEL_COLOUR[c.channel] || '#71717a' }} />
                    <span className="ml-auto tabular-nums">{inr(c.costInr)} · {count(c.sent)} sent</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs text-zinc-300">
                  <thead className="sticky top-0 bg-white text-zinc-400"><tr><th className="py-2">Campaign</th><th>Type</th><th className="text-right">Sent</th><th className="text-right">Answered / delivered</th><th className="text-right">Cost</th></tr></thead>
                  <tbody>
                    {data.kollect.campaigns.map((c) => (
                      <tr key={`${c.channel}-${c.id}-${c.kind}`} className="border-t border-zinc-800">
                        <td className="py-2 pr-3 font-medium text-[#022440]">{c.name}</td>
                        <td>{CHANNEL_LABEL[c.channel] || c.channel}</td>
                        <td className="text-right tabular-nums">{count(c.sent)}</td>
                        <td className="text-right tabular-nums">{count(c.answered ?? c.delivered)}</td>
                        <td className="text-right tabular-nums">{inr(c.costInr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}

          <CampaignTable id="voiz-campaigns" title="Voiz campaigns (cost as given by Voiz)" rows={data.voizCampaigns} billed />
          <CampaignTable
            id="sarvam-campaigns"
            title={data.kollect ? 'Sarvam campaigns (Sarvam billed minutes; the same calls as AI voice above)' : 'Sarvam campaigns (Sarvam billed minutes × rate)'}
            rows={data.sarvamCampaigns}
          />
          {!data.kollect && !data.voizCampaigns.length && !data.sarvamCampaigns.length && (
            <p className="text-xs text-zinc-400">No campaign activity for this client in these dates.</p>
          )}

          <Section id="page-notes" title="What is missing or estimated" summary={`${(data.kollect?.notes || []).length + data.notes.length} notes`}>
            <ul className="space-y-1 text-xs text-zinc-400">
              {[...(data.kollect?.notes || []), ...data.notes].map((n) => <li key={n}>• {n}</li>)}
            </ul>
          </Section>
        </div>
      )}
    </section>
  );
}

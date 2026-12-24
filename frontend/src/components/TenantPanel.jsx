import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

import { fetchTenant } from '../api/client.js';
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

/** Campaigns of one source, highest cost first. `billed` adds what the client was billed (Voiz only). */
function CampaignTable({ id, title, rows, billed = false }) {
  if (!rows.length) return null;
  return (
    <Section id={id} title={title} summary={`${rows.length} campaigns`}>
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full text-left text-xs text-zinc-300">
          <thead className="sticky top-0 bg-white text-zinc-400"><tr><th className="py-2">Campaign</th><th className="text-right">Dials</th><th className="text-right">Answered</th><th className="text-right">Minutes</th><th className="text-right">Cost</th>{billed && <th className="text-right">Billed</th>}</tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-t border-zinc-800">
                <td className="py-2 pr-3 font-medium text-[#022440]">{c.name}</td>
                <td className="text-right tabular-nums">{count(c.dials)}</td>
                <td className="text-right tabular-nums">{count(c.answered)}</td>
                <td className="text-right tabular-nums">{count(c.minutes)}</td>
                <td className="text-right tabular-nums">{inr(c.costInr)}</td>
                {billed && <td className="text-right tabular-nums">{inr(c.billedInr)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** One client's page: its total, then every campaign with its cost and (for Kollect clients) cost by channel. */
export default function TenantPanel({ clientId: selected, range, onRangeChange: setRange }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    if (!selected) return undefined;
    let live = true;
    setLoading(true);
    setError(null);
    setData(null); // never show one client's numbers under another client's tab
    fetchTenant(selected, range)
      .then((r) => live && setData(r))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [selected, range]);
  useEffect(() => load(), [load]);

  const maxChannel = useMemo(() => Math.max(1, ...(data?.kollect?.byChannel || []).map((c) => c.costInr)), [data]);

  return (
    <section aria-label="Client page">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
        <DateRange from={range.from} to={range.to} onChange={setRange} />
        <button type="button" onClick={load} className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium text-zinc-200 hover:border-zinc-600" aria-label="Reload this client">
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
            <div className="cp-card rounded-xl p-4"><div className="text-xs text-zinc-400">Campaigns</div><div className="mt-1 text-2xl font-bold tabular-nums text-[#022440]">{count(data.voizCampaigns.length + (data.kollect ? data.kollect.campaigns.length : data.sarvamCampaigns.length))}</div></div>
          </div>

          <CostToCollect clientId={selected} from={range.from} to={range.to} />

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

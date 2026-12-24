import React, { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';

import { fetchCostToCollect, peekCostToCollect } from '../api/client.js';
import Section from './Section.jsx';
import BestPerformers, { SourceCosts } from './BestPerformers.jsx';

const money = (n, digits = 0) =>
  n === null || n === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
const tone = (n) => (n === null || n === undefined ? 'text-zinc-400' : n < 0 ? 'text-[#B8432F]' : 'text-[#087A66]');
const bucketName = (id) => (id === 'none' ? 'No bucket' : `${id} days`);

function Tile({ label, value, sub, cls = 'text-[#022440]' }) {
  return (
    <div className="cp-subcard rounded-xl p-4">
      <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${cls}`}>{value}</div>
      <div className="mt-0.5 text-[11px] text-zinc-500">{sub}</div>
    </div>
  );
}

/** Cost to collect for one client: rupees spent per ₹100 collected, payout and margin, in total and per DPD bucket. */
export default function CostToCollect({ clientId, from, to }) {
  const kept = () => { const data = peekCostToCollect(clientId, { from, to }); return data ? { data } : { loading: true }; };
  const [state, setState] = useState(kept);
  const [countZeroTouch, setCountZeroTouch] = useState(true);

  useEffect(() => {
    let live = true;
    setState(kept());
    fetchCostToCollect(clientId, { from, to })
      .then((data) => live && setState({ data }))
      .catch((e) => live && setState({ error: e.message }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, from, to]);

  if (state.loading) return <p className="text-xs text-zinc-400">Loading cost to collect…</p>;
  if (state.error) return <p className="flex items-center gap-1.5 text-xs text-[#B8432F]"><AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />Cost to collect: {state.error}</p>;
  const d = state.data;
  if (!d.available) return <p className="cp-subcard rounded-xl p-4 text-xs text-zinc-400" data-testid="ctc-unavailable">Cost to collect is not available: {d.reason}</p>;

  const payout = (r) => (countZeroTouch ? r.payoutInr : r.payoutExZeroTouchInr);
  const margin = (r) => (countZeroTouch ? r.marginInr : r.marginExZeroTouchInr);
  const t = d.total;
  const th = 'px-3 py-2.5 text-right font-medium';
  const td = 'whitespace-nowrap px-3 py-2.5 text-right tabular-nums';
  return (
    <div className="space-y-3" data-testid="cost-to-collect">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Cost to collect" value={money(t.costPer100Inr, 2)} sub="spent per ₹100 collected" />
        <Tile label="Collected" value={money(t.collectedInr)} sub={`${t.payments.toLocaleString('en-IN')} payments`} />
        <Tile label="Cost" value={money(t.costInr)} sub="all known services" />
        <Tile label="Margin" value={money(margin(t))} sub={`payout ${money(payout(t))} − cost`} cls={tone(margin(t))} />
      </div>

      <Section id="ctc-buckets" title="Cost to collect by bucket" summary={`${money(t.costPer100Inr, 2)} per ₹100`}>
      <div className="cp-subcard overflow-x-auto rounded-xl">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[var(--cp-border)] text-[11px] uppercase tracking-wide text-zinc-500">
              <th className="px-3 py-2.5 text-left font-medium">Bucket</th>
              <th className={th}>Collected</th><th className={th}>Cost</th><th className={th}>Per ₹100</th>
              <th className={th}>Payout %</th><th className={th}>Payout</th><th className={th}>Margin</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cp-border)]/70">
            {d.buckets.map((b) => (
              <tr key={b.id}>
                <td className="whitespace-nowrap px-3 py-2.5 font-medium text-[#022440]">{bucketName(b.id)}</td>
                <td className={td}>{money(b.collectedInr)}</td>
                <td className={td}>{money(b.costInr)}</td>
                <td className={`${td} font-semibold`}>{money(b.costPer100Inr, 2)}</td>
                <td className={td}>{b.payoutPct === null ? '—' : `${b.payoutPct}%`}</td>
                <td className={td}>{money(payout(b))}</td>
                <td className={`${td} font-semibold ${tone(margin(b))}`}>{money(margin(b))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {t.payoutInr !== null && (
        <label className="flex items-center gap-2 text-xs text-zinc-300">
          <input type="checkbox" checked={countZeroTouch} onChange={(e) => setCountZeroTouch(e.target.checked)} />
          Count payout on zero-touch payments ({money(t.zeroTouchInr)} came in with no contact from us)
        </label>
      )}

      </Section>

      <Section id="ctc-best" title="What works best in each bucket">
        <BestPerformers best={d.best} />
      </Section>
      <Section id="ctc-sources" title="Cost by source" summary={money(t.costInr)}>
        <SourceCosts sources={d.sources} buckets={d.buckets} total={t.costInr} />
      </Section>

      <Section id="ctc-notes" title="What the cost covers and what is estimated">
        <ul className="space-y-1 text-xs text-zinc-400">
          {d.costLines.map((l) => <li key={l.id}>• {l.name}: {money(l.inr)}</li>)}
          {d.notes.map((n) => <li key={n}>• {n}</li>)}
        </ul>
      </Section>
    </div>
  );
}

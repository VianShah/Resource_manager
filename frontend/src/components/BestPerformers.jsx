import React, { useState } from 'react';

const money = (n, digits = 0) =>
  n === null || n === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
const count = (n) => new Intl.NumberFormat('en-IN').format(n);
const CHANNEL = { whatsapp: 'WhatsApp', voice: 'AI voice', telecaller: 'Telecaller', ivr: 'IVR' };
const bucketName = (id) => (id === 'all' ? 'All buckets' : `${id} days`);
const TH = 'px-3 py-2.5 text-right font-medium';
const TD = 'whitespace-nowrap px-3 py-2 text-right tabular-nums';
const HEAD = 'border-b border-[var(--cp-border)] text-[11px] uppercase tracking-wide text-zinc-500';

function Table({ title, head, children }) {
  return (
    <div className="cp-subcard overflow-x-auto rounded-xl">
      {title && <h4 className="px-3 pt-3 text-xs font-semibold text-zinc-100">{title}</h4>}
      <table className="w-full text-xs">
        <thead><tr className={HEAD}>{head.map((h, i) => <th key={h} className={i ? TH : 'px-3 py-2.5 text-left font-medium'}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-[var(--cp-border)]/70">{children}</tbody>
      </table>
    </div>
  );
}

const winner = (rows) => rows.find((r) => r.enough);

function Win({ row }) {
  if (!row) return <span className="text-zinc-500">Not enough data</span>;
  return <><span className="break-all font-medium text-[#022440]">{row.name}</span><span className="block text-[11px] text-zinc-500">{row.payersPer100} payers per 100</span></>;
}

/** Winners per bucket, then the full ranking for the chosen bucket. */
export default function BestPerformers({ best }) {
  const ids = Object.keys(best || {});
  const [picked, setPicked] = useState('all');
  if (!ids.length) return null;
  const id = best[picked] ? picked : 'all';
  const b = best[id];
  const cell = 'px-3 py-2.5 align-top';
  const name = (r, i) => (
    <td className={`px-3 py-2 ${r.enough ? 'text-[#022440]' : 'text-zinc-500'}`}>
      <span className="break-all font-medium">{r.name}</span>
      {i === 0 && r.enough && <span className="ml-1.5 rounded bg-[#0B9E84]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#087A66]">Best</span>}
      {!r.enough && <span className="ml-1.5 text-[10px]">too few to judge</span>}
    </td>
  );
  return (
    <section className="space-y-3" aria-label="Best performers" data-testid="best-performers">
      <div className="cp-subcard overflow-x-auto rounded-xl">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead><tr className={HEAD}>{['Bucket', 'Best channel', 'Best WhatsApp template', 'Best SMS template', 'Best agent'].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--cp-border)]/70">
            {ids.map((k) => {
              const c = best[k].channels[0];
              return (
                <tr key={k}>
                  <td className={`${cell} whitespace-nowrap font-medium text-[#022440]`}>{bucketName(k)}</td>
                  <td className={cell}>{c.collectedInr > 0 ? <><span className="font-medium text-[#022440]">{CHANNEL[c.channel] || c.channel}</span><span className="block text-[11px] text-zinc-500">{money(c.collectedInr)}</span></> : '—'}</td>
                  <td className={cell}><Win row={winner(best[k].templates)} /></td>
                  <td className={`${cell} text-zinc-500`}>No SMS data</td>
                  <td className={cell}><Win row={winner(best[k].agents)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Bucket">
        {ids.map((k) => (
          <button key={k} type="button" aria-pressed={k === id} onClick={() => setPicked(k)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${k === id ? 'border-[#0B9E84] bg-[#0B9E84]/15 text-[#087A66]' : 'border-[var(--cp-border)] bg-[var(--cp-surface-2)] text-zinc-400 hover:text-zinc-100'}`}>
            {bucketName(k)}
          </button>
        ))}
      </div>

      <Table title="Channels, by amount collected" head={['Channel', 'Payers', 'Collected', 'Cost', 'Per ₹100']}>
        {b.channels.map((c) => (
          <tr key={c.channel}>
            <td className="px-3 py-2 font-medium text-[#022440]">{CHANNEL[c.channel] || c.channel}</td>
            <td className={TD}>{count(c.payers)}</td><td className={TD}>{money(c.collectedInr)}</td><td className={TD}>{money(c.costInr)}</td><td className={TD}>{money(c.costPer100Inr, 2)}</td>
          </tr>
        ))}
      </Table>
      {b.templates.length > 0 && (
        <Table title="WhatsApp templates" head={['Template', 'Delivered', 'Read', 'Payers', 'Per 100 delivered', 'Collected']}>
          {b.templates.map((r, i) => (
            <tr key={r.name}>{name(r, i)}
              <td className={TD}>{count(r.delivered)}</td><td className={TD}>{r.delivered ? `${Math.round((r.read / r.delivered) * 100)}%` : '—'}</td><td className={TD}>{count(r.payers)}</td><td className={`${TD} font-semibold`}>{r.payersPer100 ?? '—'}</td><td className={TD}>{money(r.collectedInr)}</td>
            </tr>
          ))}
        </Table>
      )}
      {b.agents.length > 0 && (
        <Table title="Agents on calls" head={['Agent', 'Answered', 'Promises', 'Payers', 'Per 100 answered', 'Collected', 'Per ₹100']}>
          {b.agents.map((r, i) => (
            <tr key={`${r.channel}-${r.name}`}>{name({ ...r, name: `${r.name} · ${CHANNEL[r.channel]}` }, i)}
              <td className={TD}>{count(r.answered)}</td><td className={TD}>{count(r.ptps)}</td><td className={TD}>{count(r.payers)}</td><td className={`${TD} font-semibold`}>{r.payersPer100 ?? '—'}</td><td className={TD}>{money(r.collectedInr)}</td><td className={TD}>{money(r.costPer100Inr, 2)}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}

/** Each cost source, in total and per bucket. A source with no data says so instead of showing ₹0. */
export function SourceCosts({ sources, buckets, total }) {
  const cols = buckets.filter((b) => b.costInr > 0);
  return (
    <Table head={['Source', 'Total', ...cols.map((b) => (b.id === 'none' ? 'No bucket' : b.id))]}>
      {sources.map((s) => (
        <tr key={s.id}>
          <td className="px-3 py-2 font-medium text-[#022440]">{s.name}</td>
          {s.inr === null
            ? <td colSpan={cols.length + 1} className="px-3 py-2 text-right text-zinc-500">No data yet</td>
            : <><td className={`${TD} font-semibold`}>{money(s.inr)}</td>{cols.map((b) => <td key={b.id} className={TD}>{money(b.bySource[s.id])}</td>)}</>}
        </tr>
      ))}
      <tr className="font-semibold"><td className="px-3 py-2 text-[#022440]">Total</td><td className={TD}>{money(total)}</td>{cols.map((b) => <td key={b.id} className={TD}>{money(b.costInr)}</td>)}</tr>
    </Table>
  );
}

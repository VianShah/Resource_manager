import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  RefreshCw,
  Scale,
  X,
} from 'lucide-react';

import { fetchClients } from '../api/client.js';
import { timeAgo } from '../utils/timeAgo.js';
import { MONTH_NAMES, monthLabel } from '../utils/months.js';

// Brand colours per service, so the same service looks the same on every client card.
const SERVICE_COLOURS = {
  'sarvam-voice': '#0B9E84',
  vobiz: '#1A7FD4',
  livekit: '#A855F7',
  'aws-bedrock': '#E8A838',
  'aws-fixed': '#D95F4B',
};
const colourOf = (id) => SERVICE_COLOURS[id] || '#71717a';

const inr = (n) =>
  n === null || n === undefined
    ? '—'
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
const inr2 = (n) =>
  n === null || n === undefined
    ? '—'
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/**
 * Plain words for Voiz money: what we billed the client against what those same calls cost us.
 * "Return" = rupees billed for every ₹1 of cost. Above ₹1 = profit, below ₹1 = loss.
 */
function voizVerdict(billed, cost) {
  if (billed === null || billed === undefined || cost === null || cost === undefined || !(cost > 0)) return null;
  const profit = billed - cost;
  const perRupee = billed / cost;
  const tone = profit > 0.5 ? 'good' : profit < -0.5 ? 'bad' : 'flat';
  const short = tone === 'good' ? `Profit ${inr(profit)}` : tone === 'bad' ? `Loss ${inr(-profit)}` : 'Break-even';
  const returnText = `₹${perRupee.toFixed(2)} per ₹1`;
  const sentence =
    tone === 'bad'
      ? `Billed ${inr(billed)} for calls that cost ${inr(cost)}: a loss of ₹${(1 - perRupee).toFixed(2)} on every ₹1 spent.`
      : `Billed ${inr(billed)} for calls that cost ${inr(cost)}: ₹${perRupee.toFixed(2)} back for every ₹1 spent${tone === 'good' ? ` (${Math.round((perRupee - 1) * 100)}% above cost)` : ''}.`;
  return { profit, perRupee, tone, short, returnText, sentence };
}
const toneCls = (tone) => (tone === 'good' ? 'text-emerald-300' : tone === 'bad' ? 'text-rose-300' : 'text-zinc-300');

const dayLabel = (iso) => {
  if (!iso) return '—';
  const [, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1].slice(0, 3)}`;
};

function kindMeta(kind) {
  if (kind === 'unassigned') {
    return {
      label: 'Unassigned',
      badgeCls: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
      cardTone: 'border-amber-500/30',
    };
  }
  if (kind === 'internal') {
    return {
      label: 'Internal testing',
      badgeCls: 'border-zinc-700 bg-zinc-800/80 text-zinc-300',
      cardTone: '',
    };
  }
  return {
    label: 'Client',
    badgeCls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    cardTone: '',
  };
}

function CampaignGroup({ source, rows }) {
  const [open, setOpen] = useState(false);
  const hasBilling = rows.some((c) => c.billedInr !== null && c.billedInr !== undefined);
  const shown = open ? rows : rows.slice(0, 6);
  const costTotal = rows.reduce((sum, c) => sum + (c.costInr || 0), 0);
  const billedTotal = rows.reduce((sum, c) => sum + (c.billedInr || 0), 0);
  const minutesTotal = rows.reduce((sum, c) => sum + (c.minutes || 0), 0);

  // One-line insight for the group.
  let insight = null;
  if (hasBilling) {
    const judged = rows.map((c) => ({ c, v: voizVerdict(c.billedInr, c.costInr) })).filter((x) => x.v);
    const losing = judged.filter((x) => x.v.tone === 'bad').sort((a, z) => a.v.profit - z.v.profit);
    const all = voizVerdict(billedTotal, costTotal);
    insight = (
      <>
        {all && <span className={toneCls(all.tone)}>{all.sentence}</span>}{' '}
        {judged.length > 0 && (
          <span className="text-zinc-400">
            {judged.length - losing.length} of {judged.length} campaigns made money.
            {losing.length > 0 && ` Biggest loss: “${losing[0].c.name}” (${inr(-losing[0].v.profit)}).`}
          </span>
        )}
      </>
    );
  } else if (rows.length > 0) {
    const top = rows.slice().sort((a, z) => (z.costInr || 0) - (a.costInr || 0))[0];
    insight = (
      <span className="text-zinc-400">
        {inr(costTotal)} over {minutesTotal.toLocaleString('en-IN')} billed min
        {minutesTotal > 0 ? ` (${inr2(costTotal / minutesTotal)} a minute)` : ''}. Costliest: “{top.name}” at {inr(top.costInr)}. No billing figure
        exists for {source} campaigns, so there is no profit to show.
      </span>
    );
  }

  return (
    <div className="cp-subcard rounded-xl p-4" data-testid={`campaigns-${source.toLowerCase()}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
              source === 'Voiz' ? 'bg-sky-500/15 text-sky-300' : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {source}
          </span>
          <span className="text-xs font-medium text-zinc-300">
            {rows.length} {rows.length === 1 ? 'campaign' : 'campaigns'} · newest first
          </span>
        </div>
        <span
          className="font-mono text-xs font-semibold text-zinc-200 tabular-nums"
          title={source === 'Voiz' ? "Cost of these campaigns by Voiz's own estimate" : 'Sarvam billed minutes × rate'}
        >
          Cost {inr(costTotal)}
        </span>
      </div>
      {insight && <p className="mb-3 text-[11px] leading-relaxed">{insight}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[var(--cp-border)] text-left text-[11px] uppercase tracking-wide text-zinc-500">
              <th className="py-2 pr-3 font-medium">Campaign</th>
              <th className="py-2 pr-3 text-right font-medium">Last call</th>
              <th className="py-2 pr-3 text-right font-medium">Min</th>
              <th className="py-2 pr-3 text-right font-medium" title="What this campaign cost us">Cost</th>
              <th className="py-2 text-right font-medium" title="Cost for each billed minute">Cost/min</th>
              {hasBilling && <th className="py-2 pl-3 text-right font-medium" title="What Voiz billed the client for this campaign">Billed</th>}
              {hasBilling && <th className="py-2 pl-3 text-right font-medium" title="Billed minus cost">Profit</th>}
              {hasBilling && <th className="py-2 pl-3 text-right font-medium" title="Rupees billed for every ₹1 of cost. Above ₹1 = profit.">Return</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cp-border)]/70 font-mono text-zinc-200">
            {shown.map((c) => {
              const v = voizVerdict(c.billedInr, c.costInr);
              return (
                <tr
                  key={`${c.source}-${c.id}-${c.agent || ''}`}
                  className="transition hover:bg-white/[0.02]"
                  title={`${c.source}${c.agent ? ` · ${c.agent}` : ''}${c.firstActivity ? ` · first ${c.firstActivity}` : ''}${c.lastActivity ? ` · last ${c.lastActivity}` : ''}${v ? `\n${v.sentence}` : ''}\n${c.costBasis}`}
                >
                  <td className="max-w-[220px] py-2 pr-3 font-sans">
                    <div className="truncate font-medium text-zinc-100">{c.name}</div>
                    {c.agent && <div className="truncate text-[11px] text-zinc-500">{c.agent}</div>}
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-right text-zinc-400">{dayLabel(c.lastActivity)}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">
                    {c.minutes ? c.minutes.toLocaleString('en-IN') : '—'}
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{inr(c.costInr)}</td>
                  <td className="whitespace-nowrap py-2 text-right tabular-nums text-zinc-300">
                    {c.costPerMinInr !== null && c.costPerMinInr !== undefined ? inr2(c.costPerMinInr) : '—'}
                  </td>
                  {hasBilling && <td className="whitespace-nowrap py-2 pl-3 text-right tabular-nums">{inr(c.billedInr)}</td>}
                  {hasBilling && (
                    <td className={`whitespace-nowrap py-2 pl-3 text-right font-semibold tabular-nums ${v ? toneCls(v.tone) : 'text-zinc-500'}`}>
                      {v ? (v.profit < 0 ? `−${inr(-v.profit)}` : inr(v.profit)) : '—'}
                    </td>
                  )}
                  {hasBilling && (
                    <td className={`whitespace-nowrap py-2 pl-3 text-right tabular-nums ${v ? toneCls(v.tone) : 'text-zinc-500'}`}>
                      {v ? v.returnText : '—'}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {hasBilling && (
        <p className="mt-2 text-[10px] text-zinc-500">
          Return = rupees billed for every ₹1 the campaign cost. Above ₹1 means it made money; below ₹1 means it lost money.
          Cost is Voiz&apos;s own estimate for those calls.
        </p>
      )}

      {rows.length > 6 && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-[#FF9900] hover:underline"
        >
          {open ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Show fewer</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Show all {rows.length} campaigns</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}

/** Campaigns grouped by the platform that ran them (Voiz, Sarvam), newest first. */
function CampaignTable({ campaigns }) {
  const live = campaigns.filter(
    (c) => (c.dials ?? 0) > 0 || (c.minutes ?? 0) > 0 || String(c.id).startsWith('unsplit')
  );
  const newestFirst = (a, z) =>
    String(z.lastActivity || '').localeCompare(String(a.lastActivity || '')) ||
    (z.costInr || 0) - (a.costInr || 0);
  const groups = ['Voiz', 'Sarvam']
    .map((source) => [source, live.filter((c) => c.source === source).sort(newestFirst)])
    .filter(([, rows]) => rows.length > 0);
  const idle = campaigns.length - live.length;
  if (groups.length === 0) return null;

  return (
    <div className="space-y-3" data-testid="campaigns">
      {groups.map(([source, rows]) => (
        <CampaignGroup key={source} source={source} rows={rows} />
      ))}
      {idle > 0 && (
        <div className="text-[11px] text-zinc-500">
          {idle} campaign{idle > 1 ? 's' : ''} with no calls this month not shown.
        </div>
      )}
    </div>
  );
}

function ReconciliationTable({ data }) {
  const cols = data.buckets.filter((b) => b.grossInr > 0);
  return (
    <div className="overflow-x-auto" data-testid="reconciliation">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-[var(--cp-border)] text-left text-[11px] uppercase tracking-wide text-zinc-500">
            <th className="py-2 pr-3 font-medium">Service</th>
            <th className="py-2 pr-3 text-right font-medium">Service shows</th>
            {cols.map((b) => (
              <th key={b.id} className="py-2 pl-3 text-right font-medium">
                {b.name.replace(/ \(.*\)$/, '')}
              </th>
            ))}
            <th className="py-2 pl-3 text-right font-medium">Check</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--cp-border)]/70 font-mono text-zinc-200">
          {data.reconciliation.map((r) => (
            <tr key={r.id} className="hover:bg-white/[0.02]">
              <td className="py-2.5 pr-3 font-sans font-medium text-zinc-100">{r.name}</td>
              <td className="py-2.5 pr-3 text-right tabular-nums">{inr(r.shownInr)}</td>
              {cols.map((b) => {
                const hit = r.perClient.find((x) => x.id === b.id);
                return (
                  <td key={b.id} className="py-2.5 pl-3 text-right tabular-nums">
                    {hit ? inr(hit.grossInr) : '—'}
                  </td>
                );
              })}
              <td
                className={`py-2.5 pl-3 text-right font-semibold ${
                  r.matches ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {r.matches ? '✓ Matches' : `Off by ${inr(r.diffInr)}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Compact, clean client summary card — tap to inspect full breakdown in drawer. */
function BucketCard({ b, total, selected, onSelect }) {
  const share = total > 0 ? Math.round((b.grossInr / total) * 1000) / 10 : 0;
  const meta = kindMeta(b.kind);
  const topServices = b.services.slice(0, 3);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-expanded={selected}
      data-testid={`client-${b.id}`}
      className={`cp-card-interactive group flex h-full flex-col justify-between gap-4 rounded-2xl p-5 text-left ${
        selected ? 'border-[#FF9900] bg-[#151821]' : meta.cardTone
      }`}
    >
      {/* Top: Identity & Share */}
      <div className="flex w-full items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-display text-base font-semibold text-zinc-50 group-hover:text-[#FF9900] transition-colors">
            {b.name}
          </div>
          {b.kind !== 'client' && (
            <div className="mt-1 flex items-center gap-1.5">
              <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${meta.badgeCls}`}>
                {meta.label}
              </span>
            </div>
          )}
        </div>
        <span className="shrink-0 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 font-mono text-xs font-medium text-zinc-300 tabular-nums">
          {share}%
        </span>
      </div>

      {/* Middle: spend (everything burned, all services) */}
      <div className="w-full space-y-2">
        <div>
          <div className="text-[11px] font-medium text-zinc-400">Spend</div>
          <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight text-zinc-50 tabular-nums">
            {inr(b.grossInr)}
          </div>
        </div>

        {b.grossInr > 0 && b.kind === 'client' && (
          <div className="flex items-center justify-between gap-3 text-[11px] text-zinc-400" title="Fixed: servers and number or channel rentals, paid whether or not calls are made. Variable: grows with calls (minutes, AI tokens, call charges).">
            <span>
              Fixed <span className="font-mono font-medium text-zinc-200 tabular-nums">{inr(b.fixedInr)}</span>
            </span>
            <span>
              Variable <span className="font-mono font-medium text-zinc-200 tabular-nums">{inr(b.variableInr)}</span>
            </span>
          </div>
        )}

        {/* Service Mix Bar */}
        {b.grossInr > 0 ? (
          <div className="space-y-1.5 pt-1">
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/90">
              {b.services.map((s) => (
                <div
                  key={s.id}
                  style={{ width: `${(s.grossInr / b.grossInr) * 100}%`, background: colourOf(s.id) }}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400">
              {topServices.map((s) => (
                <span key={s.id} className="inline-flex items-center gap-1.5 truncate">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colourOf(s.id) }} />
                  <span className="truncate">{s.name.replace('AWS ', '')}</span>
                </span>
              ))}
              {b.services.length > 3 && (
                <span className="text-zinc-500">+{b.services.length - 3}</span>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[var(--cp-border)] px-2.5 py-1.5 text-[11px] text-zinc-500">
            No spend attributed yet
          </div>
        )}
      </div>

      {/* Footer: Minutes & Inspect CTA */}
      <div className="flex w-full items-center justify-between border-t border-[var(--cp-border)] pt-3 text-xs">
        <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
          {b.kind !== 'client' ? `${b.services.length} services` : b.minutes ? `${b.minutes.toLocaleString('en-IN')} min` : 'No minutes'}
          {b.kind === 'client' && b.grossPerMinInr !== null ? ` · ${inr2(b.grossPerMinInr)}/min` : ''}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-300 transition-colors group-hover:text-[#FF9900]">
          <span>Inspect</span>
          <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </span>
      </div>
    </button>
  );
}

/** Spacious slide-over drawer displaying full client breakdown, service split, fixed/var & campaigns. */
function ClientInspectorDrawer({ bucket, buckets, total, month, onSelectBucket, onClose }) {
  useEffect(() => {
    if (!bucket) return;
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bucket, onClose]);

  if (!bucket) return null;

  const share = total > 0 ? Math.round((bucket.grossInr / total) * 1000) / 10 : 0;
  const meta = kindMeta(bucket.kind);
  const lean = bucket.kind === 'internal' || bucket.kind === 'unassigned';
  const fixedPct = bucket.grossInr > 0 ? Math.round((bucket.fixedInr / bucket.grossInr) * 100) : 0;
  const varPct = bucket.grossInr > 0 ? Math.max(0, 100 - fixedPct) : 0;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${bucket.name} burn details`}
        onClick={(e) => e.stopPropagation()}
        className="cp-card cp-drawer-in flex h-full w-full max-w-3xl flex-col border-y-0 border-r-0 shadow-2xl"
      >
        {/* Header */}
        <div className="border-b border-[var(--cp-border)] px-6 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta.badgeCls}`}>
                  {meta.label}
                </span>
                <span className="rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 font-mono text-[11px] text-zinc-300 tabular-nums">
                  {share}% of total burn
                </span>
                <span className="text-xs text-zinc-500">{monthLabel(month)}</span>
              </div>
              <h3 className="mt-2 font-display text-xl font-bold text-zinc-50">{bucket.name}</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close client details"
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Quick Client Switcher */}
          {buckets.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {buckets.map((item) => {
                const active = item.id === bucket.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectBucket(item.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'border-[#FF9900] bg-[#FF9900]/15 text-[#FF9900]'
                        : 'border-[var(--cp-border)] bg-[var(--cp-surface-2)] text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {item.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {/* Spend summary: everything this client burned, all services */}
          <div className={`grid grid-cols-1 gap-3 ${lean ? '' : 'sm:grid-cols-3'}`}>
            <div className="cp-subcard rounded-xl border-[#FF9900]/35 p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">Spend</div>
              <div className="mt-1 font-mono text-2xl font-bold text-zinc-50 tabular-nums">{inr(bucket.grossInr)}</div>
              <div className="mt-0.5 text-[11px] text-zinc-500">All services, this period</div>
            </div>
            {!lean && (<div className="cp-subcard rounded-xl p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">Minutes</div>
              <div className="mt-1 font-mono text-2xl font-bold text-zinc-50 tabular-nums">
                {bucket.minutes ? bucket.minutes.toLocaleString('en-IN') : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">Billed call minutes</div>
            </div>)}
            {!lean && (<div className="cp-subcard rounded-xl p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">Cost per minute</div>
              <div className="mt-1 font-mono text-2xl font-bold text-zinc-50 tabular-nums">
                {bucket.grossPerMinInr !== null ? inr2(bucket.grossPerMinInr) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">Spend ÷ minutes</div>
            </div>)}
          </div>

          {/* Fixed vs Variable + Unit Economics */}
          {bucket.grossInr > 0 && !lean && (
            <div
              className="cp-subcard rounded-xl p-4"
              data-testid={`fixedvar-${bucket.id}`}
              title="Fixed: AWS servers and services, Vobiz channel and number rentals (they run whether or not calls are made). Variable: Sarvam minutes, AWS Bedrock tokens, Vobiz calls, streaming and recordings."
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-display font-semibold text-zinc-200">Fixed vs. Variable Cost</span>
                <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                  {bucket.minutes ? `${bucket.minutes.toLocaleString('en-IN')} min` : 'No minutes'}
                  {bucket.grossPerMinInr !== null ? ` · ${inr2(bucket.grossPerMinInr)}/min` : ''}
                </span>
              </div>
              <div className="mt-3 flex justify-between font-mono text-xs tabular-nums">
                <span className="text-amber-300">
                  Fixed {inr(bucket.fixedInr)} ({fixedPct}%)
                </span>
                <span className="text-sky-300">
                  Variable {inr(bucket.variableInr)} ({varPct}%)
                </span>
              </div>
              <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-zinc-800">
                <div style={{ width: `${(bucket.fixedInr / bucket.grossInr) * 100}%`, background: '#E8A838' }} />
                <div style={{ width: `${(bucket.variableInr / bucket.grossInr) * 100}%`, background: '#1A7FD4' }} />
              </div>
            </div>
          )}

          {/* Services Breakdown */}
          <div>
            <h4 className="mb-2.5 font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Spend by Service ({bucket.services.length})
            </h4>
            {bucket.services.length > 0 ? (
              <div className="cp-subcard overflow-hidden rounded-xl">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--cp-border)] bg-[#0b0d12] text-left text-[11px] uppercase tracking-wide text-zinc-500">
                      <th className="px-4 py-2.5 font-medium">Service</th>
                      <th className="px-4 py-2.5 text-right font-medium">Spend</th>
                      <th className="px-4 py-2.5 text-right font-medium">Min</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cp-border)]/70">
                    {bucket.services.map((s) => (
                      <tr key={s.id} className="align-top hover:bg-white/[0.02]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 font-medium text-zinc-100">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-sm"
                              style={{ background: colourOf(s.id) }}
                            />
                            <span>{s.name}</span>
                          </div>
                          {s.basis && (
                            <div className="mt-0.5 pl-4 text-[11px] text-zinc-400">{s.basis}</div>
                          )}
                          {s.resources?.length > 0 && (
                            <details className="mt-1 pl-4 text-[11px] text-zinc-300">
                              <summary className="cursor-pointer text-teal-400">
                                {s.resources.length} resources behind this (click one to see who uses it; estimated from list prices, scaled to the bill)
                              </summary>
                              <div className="mt-1 space-y-0.5 font-mono text-[10px] text-zinc-400">
                                {s.resources.map((r) => (
                                  <details key={`${r.product}-${r.name}`} className="rounded bg-white/[0.02] px-1">
                                    <summary className="flex cursor-pointer items-baseline gap-2">
                                      <span className="min-w-0 flex-1 truncate">{r.name}</span>
                                      <span className="text-zinc-500">{r.service}</span>
                                      <span className="text-zinc-500">{r.product}</span>
                                      <span className="text-right tabular-nums">{inr(r.inr)}</span>
                                    </summary>
                                    <div className="py-1 pl-3 text-zinc-500">
                                      <div className="text-zinc-300">Used by (product {r.product}):</div>
                                      {(r.usedBy || []).map((u) => (
                                        <div key={u.clientId} className="flex justify-between">
                                          <span>{u.client}</span>
                                          <span className="tabular-nums">{inr(u.inr)}</span>
                                        </div>
                                      ))}
                                      {r.note && <div className="mt-1 text-amber-400">{r.note}</div>}
                                    </div>
                                  </details>
                                ))}
                              </div>
                            </details>
                          )}
                          {s.details?.length > 0 && (
                            <ul className="mt-1 space-y-0.5 pl-4 font-mono text-[10px] text-zinc-500">
                              {s.details.map((d, idx) => (
                                <li key={idx}>{d}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-zinc-50 tabular-nums">
                          {inr(s.grossInr)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-zinc-400 tabular-nums">
                          {s.minutes ? s.minutes.toLocaleString('en-IN') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="cp-subcard rounded-xl border-dashed p-5 text-xs text-zinc-400">
                Nothing tied to this client yet. Check “Gaps &amp; Assumptions” for missing mappings.
              </div>
            )}

            {/* Voiz billing and margin: part of the spend picture, explained in plain words */}
            {bucket.revenueInr !== null && bucket.revenueInr !== undefined && (() => {
              const internal = bucket.kind === 'internal';
              const v = voizVerdict(bucket.revenueInr, bucket.voizCostInr);
              return (
                <div className="cp-subcard mt-3 rounded-xl p-4" data-testid="voiz-billing">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-xs font-semibold text-zinc-200">
                      {internal ? 'Voiz test calls (our own accounts)' : 'Voiz: what we billed vs what it cost'}
                    </span>
                    <span className="text-[11px] text-zinc-500">Voiz calls only</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{internal ? 'Would bill' : 'Voiz bill'}</div>
                      <div className="font-mono text-base font-semibold text-zinc-100 tabular-nums">{inr(bucket.revenueInr)}</div>
                      <p className="mt-1 text-[11px] leading-snug text-zinc-400">
                        {internal
                          ? 'What Voiz would charge for these test and demo calls. Nobody pays it; it is not revenue.'
                          : `What Voiz charged ${bucket.name} for its calls in this period.`}
                      </p>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-zinc-500">Voiz cost</div>
                      <div className="font-mono text-base font-semibold text-zinc-100 tabular-nums">{inr(bucket.voizCostInr)}</div>
                      <p className="mt-1 text-[11px] leading-snug text-zinc-400">
                        What those same calls cost us, by Voiz&apos;s own estimate (AWS, telephony, speech, AI). Already inside the services above, not added again.
                      </p>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{internal ? 'Test spend' : 'Margin'}</div>
                      <div className={`font-mono text-base font-semibold tabular-nums ${internal ? 'text-zinc-100' : v ? toneCls(v.tone) : 'text-zinc-100'}`}>
                        {internal ? inr(bucket.voizCostInr) : v ? (v.profit < 0 ? `−${inr(-v.profit)}` : inr(v.profit)) : '—'}
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-zinc-400">
                        {internal ? 'Testing is a cost of building Voiz, not a loss on a client.' : 'Bill minus cost. Positive means these calls made money.'}
                      </p>
                    </div>
                  </div>
                  {!internal && v && (
                    <div className={`mt-3 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2 text-xs ${toneCls(v.tone)}`}>
                      <span className="font-semibold">Return {v.returnText}.</span> {v.sentence}
                      <span className="text-zinc-400"> Above ₹1 per ₹1 means profit. Sarvam and other services are not billed through Voiz, so they are not part of this figure.</span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Campaigns */}
          {bucket.campaigns?.length > 0 && (
            <div>
              <h4 className="mb-2.5 font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Campaign Activity ({bucket.campaigns.length})
              </h4>
              <CampaignTable campaigns={bucket.campaigns} />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

/** Modal/Drawer for Reconciliation & Gaps so the home screen stays uncluttered. */
function AuditDrawer({ mode, data, onClose }) {
  useEffect(() => {
    if (!mode) return;
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, onClose]);

  if (!mode || !data) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'reconciliation' ? 'Service reconciliation' : 'Missing data and assumptions'}
        onClick={(e) => e.stopPropagation()}
        className="cp-card cp-drawer-in flex h-full w-full max-w-3xl flex-col border-y-0 border-r-0 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--cp-border)] px-6 py-4">
          <div>
            <h3 className="font-display text-lg font-bold text-zinc-50">
              {mode === 'reconciliation'
                ? 'Service Reconciliation'
                : 'What is Missing or Assumed'}
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              {mode === 'reconciliation'
                ? 'Cross-checking each service total against what is allocated across clients'
                : 'Known data gaps and allocation assumptions for founder review'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audit drawer"
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {mode === 'reconciliation' ? (
            <div className="cp-subcard rounded-xl p-4">
              <ReconciliationTable data={data} />
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="cp-subcard rounded-xl p-4">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-300">
                  Missing ({data.gaps?.length || 0})
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
                  {(data.gaps || []).map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </div>
              <div className="cp-subcard rounded-xl p-4">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Assumed ({data.assumptions?.length || 0})
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
                  {(data.assumptions || []).map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

/**
 * Home screen: clean client burn cards — tap any card to open the full service, fixed/variable,
 * Voiz ROI, and campaign breakdown drawer.
 */
const ddMonYyyy = (iso) => `${iso.slice(8, 10)}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;

export default function ClientBurnPanel({ demoMode, month, date = null, dateTo = null }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState(null);
  const [auditDrawer, setAuditDrawer] = useState(null); // 'reconciliation' | 'gaps' | null

  const load = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      try {
        setData(await fetchClients({ forceRefresh, month, date, to: dateTo }));
        setError(null);
      } catch (err) {
        setError(err.message || String(err));
      } finally {
        setLoading(false);
      }
    },
    [month, date, dateTo]
  );

  useEffect(() => {
    setData(null);
    setSelectedClientId(null);
  }, [month, date, dateTo]);

  useEffect(() => {
    load();
  }, [load, demoMode]);

  const total = data?.totals?.grossInr || 0;
  const selectedBucket =
    data?.buckets?.find((b) => b.id === selectedClientId) || null;
  const allMatched =
    data?.reconciliation?.length > 0 && data.reconciliation.every((r) => r.matches);
  const gapsCount = (data?.gaps?.length || 0) + (data?.assumptions?.length || 0);

  return (
    <section id="client-burn" className="space-y-4" aria-label="Client burn">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Clients Burn
          </h2>
          <span className="text-xs text-zinc-400">
            {date ? (dateTo ? `${ddMonYyyy(date)} to ${ddMonYyyy(dateTo)}` : `${ddMonYyyy(date)} (one day)`) : monthLabel(month)} · Tap any client card to inspect services, margins &amp; campaigns
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data?.snapshotAt && (
            <span className="rounded-lg border border-[#E8A838]/35 bg-[#E8A838]/10 px-2 py-1 text-[11px] text-amber-200">
              Saved {timeAgo(data.snapshotAt)}
            </span>
          )}
          {data?.reconciliation?.length > 0 && (
            <button
              type="button"
              onClick={() => setAuditDrawer('reconciliation')}
              className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-zinc-500"
            >
              {allMatched ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Scale className="h-3.5 w-3.5 text-amber-300" />
              )}
              <span>Reconciliation</span>
            </button>
          )}
          {gapsCount > 0 && (
            <button
              type="button"
              onClick={() => setAuditDrawer('gaps')}
              className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-amber-200 transition hover:border-amber-500/40"
            >
              <Info className="h-3.5 w-3.5 text-amber-300" />
              <span>Notes ({gapsCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading || demoMode}
            className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!data && !error && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="cp-card h-48 animate-pulse rounded-2xl p-5">
              <div className="h-4 w-28 rounded bg-zinc-800" />
              <div className="mt-6 h-7 w-24 rounded bg-zinc-800" />
              <div className="mt-4 h-2 w-full rounded bg-zinc-800" />
            </div>
          ))}
        </div>
      )}

      {data && (
        <>
          {/* Org Burn Summary Strip */}
          <div className="cp-card flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
              <div>
                <div className="text-[11px] font-medium text-zinc-400">Total spend, all clients and services</div>
                <div className="font-mono text-lg font-bold text-[#FF9900] tabular-nums">
                  {inr(data.totals.grossInr)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
              <span className="text-zinc-500">Covers:</span>
              {(data.serviceTotals || []).length > 0 ? (
                data.serviceTotals.map((s) => (
                  <span
                    key={s.id}
                    className="rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 text-zinc-300"
                  >
                    {s.name}
                  </span>
                ))
              ) : (
                <span>no services yet</span>
              )}
              {data.configSource &&
                data.configSource !== 'clients.json' &&
                data.configSource !== 'CLIENTS_JSON' && (
                  <span className="text-amber-300">· placeholders active</span>
                )}
            </div>
          </div>

          {/* Clean Client Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {data.buckets.map((b) => (
              <BucketCard
                key={b.id}
                b={b}
                total={total}
                selected={selectedClientId === b.id}
                onSelect={() => setSelectedClientId(b.id)}
              />
            ))}
          </div>
        </>
      )}

      <ClientInspectorDrawer
        bucket={selectedBucket}
        buckets={data?.buckets || []}
        total={total}
        month={month}
        onSelectBucket={setSelectedClientId}
        onClose={() => setSelectedClientId(null)}
      />

      <AuditDrawer
        mode={auditDrawer}
        data={data}
        onClose={() => setAuditDrawer(null)}
      />
    </section>
  );
}

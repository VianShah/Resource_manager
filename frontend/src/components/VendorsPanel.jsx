import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  RefreshCw,
  X,
} from 'lucide-react';

import { fetchCosts, fetchVendorDetail, fetchVendors, peekVendors } from '../api/client.js';
import { timeAgo, istStamp } from '../utils/timeAgo.js';
import { awsDailyView, dailyHeadlineLabel, dayLabel } from '../utils/awsDaily.js';
import { awsPeriods, periodTotals, hasAnyPeriod, timelineView, rangeSpend, daysBetween } from '../utils/periods.js';

// Card order. Row 1: voice + telephony + AWS. Row 2: the rest of the stack. Row 3: anything with no API yet.
const ROWS = [
  ['sarvam-voice', 'vobiz', 'aws'],
  ['elevenlabs', 'livekit', 'supabase'],
  ['airtel'],
];
const HIDDEN = new Set(['sarvam']); // the Sarvam API (non-voice) card is not needed: Voice Agents covers Sarvam

const inr = (n) =>
  n === null || n === undefined
    ? '—'
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);

const BASIS = {
  billed: { label: 'Billed', cls: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300', tip: 'Figure reported by the vendor' },
  estimated: { label: 'Estimated', cls: 'border-amber-500/35 bg-amber-500/10 text-amber-300', tip: 'We priced logged usage from a rate table' },
  manual: { label: 'Typed in', cls: 'border-sky-500/35 bg-sky-500/10 text-sky-300', tip: 'Entered by a person from an invoice or dashboard' },
};

function StatusPill({ vendor }) {
  if (vendor.status === 'error') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
        Error
      </span>
    );
  }
  if (vendor.status === 'no_snapshot') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 text-[11px] text-zinc-400">
        No snapshot
      </span>
    );
  }
  if (vendor.status === 'not_configured') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 text-[11px] text-zinc-400">
        Not connected
      </span>
    );
  }
  if (vendor.mode === 'ingest' && vendor.spendInr === null && !vendor.balance) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300">
        Waiting for data
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
      Connected
    </span>
  );
}

/** Dial attempts by hour of day (IST). Bars outside the 8am to 7pm calling window are coloured coral. */
function HourlyChart({ hourly }) {
  const max = Math.max(1, ...hourly.map((h) => h.attempts));
  return (
    <div className="cp-subcard rounded-xl p-4" aria-label="Dial attempts today by hour, IST">
      <div className="mb-2 flex items-center justify-between text-[11px]">
        <span className="font-display font-semibold text-zinc-200">Attempts today by hour (IST)</span>
        <span className="text-zinc-500">Teal = 8am–7pm · Coral = outside window</span>
      </div>
      <div className="flex h-20 items-end gap-[3px]">
        {hourly.map((h) => {
          const outside = h.hour < 8 || h.hour >= 19;
          return (
            <div
              key={h.hour}
              title={`${String(h.hour).padStart(2, '0')}:00 · ${h.attempts} attempts, ${h.connected} connected`}
              className="flex-1 rounded-t-sm transition-opacity hover:opacity-80"
              style={{
                height: `${Math.max(h.attempts ? 6 : 2, (h.attempts / max) * 100)}%`,
                background: h.attempts === 0 ? '#e4e4e7' : outside ? '#D95F4B' : '#0B9E84',
              }}
            />
          );
        })}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-zinc-500">
        <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:00</span>
      </div>
    </div>
  );
}

/**
 * Today / last 7 days / this month, then the last 30 days as daily, weekly or monthly bars.
 */
function SpendTimeline({ vendor }) {
  const [grain, setGrain] = useState('daily');
  const view = useMemo(() => timelineView(vendor.timeline, grain), [vendor.timeline, grain]);
  const p = vendor.periods || {};
  const s = view.summary;
  const max = Math.max(1, ...view.bars.map((b) => b.inr || 0));

  return (
    <div className="cp-subcard rounded-xl p-4" data-testid={`timeline-${vendor.id}`}>
      <div className="grid grid-cols-3 gap-3">
        {[
          ['Today (so far)', p.todayInr],
          ['Last 7 days', p.last7Inr],
          ['This month', p.monthInr],
        ].map(([label, v]) => (
          <div key={label} className="min-w-0 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2">
            <div className="truncate text-[10px] font-medium uppercase tracking-wide text-zinc-500">{label}</div>
            <div className="mt-0.5 font-mono text-base font-bold text-zinc-100 tabular-nums">{inr(v)}</div>
          </div>
        ))}
      </div>

      {view.bars.length > 0 && (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-400">
              Last {s.totalDays} days{grain === 'weekly' ? ' · weeks start Monday' : ''}
            </span>
            <div
              role="group"
              aria-label={`${vendor.name} timeline grouping`}
              className="flex gap-0.5 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] p-0.5"
            >
              {[['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={grain === id}
                  onClick={() => setGrain(id)}
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition ${
                    grain === id ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className={`mt-3 flex h-28 items-end ${grain === 'daily' ? 'gap-[3px]' : 'gap-2.5'}`}>
            {view.bars.map((b) => (
              <div key={b.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                {grain !== 'daily' && (
                  <span className="mb-1 truncate font-mono text-[10px] text-zinc-300 tabular-nums">
                    {b.inr === null ? '—' : inr(b.inr)}
                  </span>
                )}
                <div
                  title={`${b.range}: ${b.inr === null ? 'not loaded yet' : inr(b.inr)}${b.missingDays && b.inr !== null ? ` (${b.missingDays} day${b.missingDays > 1 ? 's' : ''} not loaded)` : ''}${b.inProgress ? ' · in progress' : ''}`}
                  className={`w-full rounded-t-sm transition-opacity hover:opacity-80 ${b.inr === null ? 'border border-dashed border-zinc-700' : ''}`}
                  style={{
                    height: b.inr === null ? '100%' : `${Math.max(3, (b.inr / max) * 100)}%`,
                    background: b.inr === null ? 'transparent' : b.inProgress ? '#E8A838' : '#1A7FD4',
                    opacity: b.missingDays && b.inr !== null ? 0.6 : 1,
                  }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between gap-1 font-mono text-[10px] text-zinc-500">
            {grain === 'daily' ? (
              <>
                <span>{view.bars[0].label}</span>
                <span>{view.bars[view.bars.length - 1].label}</span>
              </>
            ) : (
              view.bars.map((b) => <span key={b.key} className="flex-1 truncate text-center">{b.label}</span>)
            )}
          </div>
          <div className="mt-3 text-[11px] leading-relaxed text-zinc-400">
            <span className="font-mono font-semibold text-zinc-100">{inr(s.totalInr)}</span> from{' '}
            {view.bars[0].range.split(' to ')[0]} to {view.bars[view.bars.length - 1].range.split(' to ').pop()}
            {s.loadedDays < s.totalDays && (
              <span className="text-amber-300">
                {' '}· {s.totalDays - s.loadedDays} day{s.totalDays - s.loadedDays > 1 ? 's' : ''} still loading, not counted
              </span>
            )}
            {s.avgDayInr !== null && (
              <>
                {' '}· avg <span className="font-mono text-zinc-200">{inr(s.avgDayInr)}</span>/day (last 7 complete)
              </>
            )}
            {s.projectedMonthInr !== null && (
              <>
                {' '}· month-end at this pace <span className="font-mono text-zinc-200">{inr(s.projectedMonthInr)}</span>
              </>
            )}
            <span className="text-zinc-500"> · amber = today, in progress</span>
          </div>
        </>
      )}
    </div>
  );
}

const TYPE_LABELS = {
  cdr: 'Calls', stream_cdr: 'Streaming', recording: 'Recordings', channel_rental: 'Channel rental',
  did_rental: 'Number rental', did_purchase: 'Number purchase', did_release: 'Number release',
};
const weekday = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN'));

/** Today and each of the last 7 days (loaded when opened). */
function VendorDetail({ vendor, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [state, setState] = useState({ loading: false, data: null, error: null });

  const load = useCallback(async (forceRefresh = false) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setState({ loading: false, data: await fetchVendorDetail(vendor.id, { forceRefresh }), error: null });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.message }));
    }
  }, [vendor.id]);

  useEffect(() => {
    setState({ loading: false, data: null, error: null });
    setOpen(defaultOpen);
    if (defaultOpen) {
      load(false);
    }
  }, [vendor.id, defaultOpen, load]);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !state.data && !state.loading) load(false);
  }

  const { data } = state;
  const typeTip = (row) =>
    Object.entries(row.byType || {}).filter(([, v]) => v).map(([k, v]) => `${TYPE_LABELS[k] || k}: ${inr(v)}`).join('\n') || 'No ledger lines';

  return (
    <div className="cp-subcard rounded-xl p-4" data-testid={`detail-${vendor.id}`}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between text-xs font-semibold text-sky-300 hover:text-sky-200"
      >
        <span className="font-display">Today &amp; Last 7 Days Breakdown</span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          {state.loading && <div className="text-xs text-zinc-400">Loading from {vendor.name}…</div>}
          {state.error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{state.error}</span>
            </div>
          )}
          {data && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--cp-border)] text-left text-[11px] uppercase tracking-wide text-zinc-500">
                      <th className="py-2 pr-3 font-medium">Day</th>
                      <th className="py-2 pr-3 text-right font-medium">Calls</th>
                      <th className="py-2 pr-3 text-right font-medium">Answered</th>
                      <th className="py-2 pr-3 text-right font-medium">Call charges</th>
                      <th className="py-2 text-right font-medium" title="Everything debited from the account that day">Total debited</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cp-border)]/70 font-mono text-zinc-200">
                    {data.days.map((row) => (
                      <tr key={row.date} className={row.isToday ? 'bg-black/[0.03] text-zinc-50' : ''} data-testid={`detail-row-${row.date}`}>
                        <td className="py-2 pr-3 font-sans">
                          {row.isToday ? 'Today' : `${weekday(row.date)} ${dayLabel(row.date)}`}
                          {row.isToday && <span className="ml-1.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">so far</span>}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{num(row.calls)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{num(row.answered)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{row.callChargesInr === null ? '—' : inr(row.callChargesInr)}</td>
                        <td className="py-2 text-right tabular-nums" title={typeTip(row)}>{row.totalDebitedInr === null ? '—' : inr(row.totalDebitedInr)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-[var(--cp-border-strong)] font-semibold text-zinc-50" data-testid="detail-total">
                      <td className="py-2 pr-3 font-sans">Last 7 days</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{num(data.last7Days.calls)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{num(data.last7Days.answered)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(data.last7Days.callChargesInr)}</td>
                      <td className="py-2 text-right tabular-nums">{data.last7Days.totalDebitedInr === null ? '—' : inr(data.last7Days.totalDebitedInr)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {data.notes?.map((n) => <p key={n} className="text-[11px] leading-relaxed text-zinc-400">{n}</p>)}
              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                <span>
                  {data.demo && data.snapshotAt ? `Saved ${timeAgo(data.snapshotAt)}` : `Loaded ${timeAgo(data.generatedAt) || 'just now'}`} · hover Total debited for ledger split
                </span>
                {!data.demo && (
                  <button type="button" onClick={() => load(true)} disabled={state.loading} className="rounded-md border border-[var(--cp-border)] px-2 py-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-50">
                    Refresh
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const shiftDay = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dmy = (iso) => {
  const [y, m, d] = iso.split('-');
  return `${d}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}-${y}`;
};

/**
 * Spend for any day or date range, per service. Sarvam and Vobiz come from their daily timelines (last 30 days),
 * AWS from Cost Explorer's daily history (UTC days). A day without data is shown as missing, never as ₹0.
 */
function SpendByRange({ vendorById, costs, usdInr, awsError }) {
  const today = istToday();
  const earliest = shiftDay(today, -29);
  const presets = {
    today: [today, today, 'Today'],
    yesterday: [shiftDay(today, -1), shiftDay(today, -1), 'Yesterday'],
    last7: [shiftDay(today, -7), shiftDay(today, -1), 'Last 7 days'],
    month: [`${today.slice(0, 7)}-01`, today, 'This month'],
  };
  const [preset, setPreset] = useState('today');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const choose = (key) => {
    const [f, t] = presets[key];
    setPreset(key);
    setFrom(f < earliest ? earliest : f);
    setTo(t);
  };

  const awsSeries = useMemo(() => {
    const hist = costs?.historicalDailySpend || costs?.dailySpend || [];
    if (!usdInr) return [];
    return hist.map((d) => ({ day: d.date, inr: Number.isFinite(Number(d.total)) ? Number(d.total) * usdInr : null }));
  }, [costs, usdInr]);

  const sources = [
    { id: 'sarvam-voice', name: 'Sarvam Voice Agents', basis: 'estimated from billed minutes', series: vendorById['sarvam-voice']?.timeline },
    { id: 'vobiz', name: 'Vobiz telephony', basis: 'everything debited', series: vendorById.vobiz?.timeline },
    { id: 'aws', name: 'AWS', basis: 'Cost Explorer, UTC days', series: awsSeries, why: awsError ? 'AWS sign-in expired or Cost Explorer failed' : null },
  ];
  const rows = sources.map((src) => {
    const r = src.series && src.series.length ? rangeSpend(src.series, from, to) : { inr: null, days: daysBetween(from, to).length, haveDays: 0, missingDays: daysBetween(from, to).length };
    return { ...src, ...r };
  });
  const noDaily = ['elevenlabs', 'livekit', 'supabase', 'airtel']
    .map((id) => vendorById[id])
    .filter((v) => v && v.status === 'ok' && v.spendInr);
  const counted = rows.filter((r) => r.inr !== null);
  const total = counted.reduce((sum, r) => sum + r.inr, 0);
  const leftOut = rows.filter((r) => r.inr === null).map((r) => r.name);
  const partial = rows.filter((r) => r.inr !== null && r.missingDays > 0);
  const label = from === to ? dmy(from) : `${dmy(from)} to ${dmy(to)}`;

  return (
    <div className="cp-card rounded-2xl p-5" data-testid="spend-by-range">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-zinc-100">Spend by date</h3>
          <p className="text-[11px] text-zinc-500">Pick a day or a range (last 30 days). {label}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Quick ranges" className="cp-subcard inline-flex gap-0.5 rounded-xl p-0.5">
            {Object.entries(presets).map(([key, [, , text]]) => (
              <button
                key={key}
                type="button"
                aria-pressed={preset === key}
                onClick={() => choose(key)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${preset === key ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'}`}
              >
                {text}
              </button>
            ))}
          </div>
          <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
            From
            <input type="date" min={earliest} max={to} value={from} data-testid="range-from"
              onChange={(e) => { if (e.target.value) { setFrom(e.target.value); setPreset('custom'); } }}
              className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-1 text-xs text-zinc-100 [color-scheme:light]" />
          </label>
          <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
            To
            <input type="date" min={from} max={today} value={to} data-testid="range-to"
              onChange={(e) => { if (e.target.value) { setTo(e.target.value); setPreset('custom'); } }}
              className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-1 text-xs text-zinc-100 [color-scheme:light]" />
          </label>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[var(--cp-border)] text-left text-[11px] uppercase tracking-wide text-zinc-500">
              <th className="py-2 pr-3 font-medium">Service</th>
              <th className="py-2 pr-3 text-right font-medium">Spend</th>
              <th className="py-2 text-right font-medium">Days with data</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cp-border)]/70 font-mono text-zinc-200">
            {rows.map((r) => (
              <tr key={r.id} data-testid={`range-row-${r.id}`} className="hover:bg-black/[0.03]">
                <td className="py-2 pr-3 font-sans">
                  <span className="font-medium text-zinc-100">{r.name}</span>
                  <span className="ml-2 text-[11px] text-zinc-500">{r.basis}</span>
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {r.inr === null ? <span className="text-zinc-500" title={r.why || 'no data for these days'}>—</span> : inr(r.inr)}
                </td>
                <td className={`py-2 text-right tabular-nums ${r.missingDays ? 'text-amber-300' : 'text-zinc-400'}`}>
                  {r.haveDays} of {r.days}
                </td>
              </tr>
            ))}
            <tr className="border-t-2 border-[var(--cp-border-strong)] font-semibold text-zinc-50" data-testid="range-total">
              <td className="py-2.5 pr-3 font-sans">Total</td>
              <td className="py-2.5 pr-3 text-right text-[#087A66] tabular-nums">{counted.length ? inr(total) : '—'}</td>
              <td />
            </tr>
          </tbody>
        </table>
        <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-500">
          {[
            leftOut.length ? `Total leaves out ${leftOut.join(', ')} (no data for these days${leftOut.includes('AWS') && awsError ? '; AWS sign-in has expired' : ''}).` : null,
            partial.length ? `${partial.map((r) => r.name).join(', ')}: some days are not loaded yet, so the figure is partial.` : null,
            noDaily.length ? `${noDaily.map((v) => v.name).join(', ')} report monthly only, so they are not in a day or range view.` : null,
            'AWS days run on UTC (5:30 am to 5:30 am IST) and post about a day late.',
          ].filter(Boolean).join(' ')}
        </p>
      </div>
    </div>
  );
}

/** Today / last 7 days / this month across services. Missing figures are named, never counted as zero. */
function PeriodSummary({ rows, totals }) {
  const [open, setOpen] = useState(true);
  if (rows.length === 0) return null;
  const cell = (v, reason) => (v === null || v === undefined ? <span className="text-zinc-500" title={reason || 'not available'}>—</span> : inr(v));
  const missingNote = (label, names) => (names.length ? `${label} total leaves out ${names.join(', ')}.` : null);
  const notes = [
    missingNote('Today', totals.missing.today),
    missingNote('Last 7 days', totals.missing.last7),
    missingNote('Month', totals.missing.month),
  ].filter(Boolean);

  return (
    <div className="cp-card rounded-2xl p-5" data-testid="period-summary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex items-center gap-2 text-left"
        >
          <h3 className="font-display text-sm font-semibold text-zinc-100">Spend by period</h3>
          {open ? <ChevronUp className="h-4 w-4 text-zinc-400" /> : <ChevronDown className="h-4 w-4 text-zinc-400" />}
        </button>
        <span className="text-[11px] text-zinc-500">Today is so far · Last 7 days = 7 full days before today · Month = MTD</span>
      </div>

      {open && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[var(--cp-border)] text-left text-[11px] uppercase tracking-wide text-zinc-500">
                <th className="py-2 pr-3 font-medium">Service</th>
                <th className="py-2 pr-3 text-right font-medium">Today</th>
                <th className="py-2 pr-3 text-right font-medium">Last 7 days</th>
                <th className="py-2 text-right font-medium">This month</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cp-border)]/70 font-mono text-zinc-200">
              {rows.map((r) => (
                <tr key={r.name} className="hover:bg-black/[0.03]" data-testid={`period-row-${r.id}`}>
                  <td className="py-2 pr-3 font-sans">
                    <span className="font-medium text-zinc-100">{r.name}</span>
                    {r.basis && <span className="ml-2 text-[11px] text-zinc-500">{r.basis}</span>}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{cell(r.periods.todayInr, r.reasons?.today)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{cell(r.periods.last7Inr, r.reasons?.last7)}</td>
                  <td className="py-2 text-right font-medium tabular-nums">{cell(r.periods.monthInr)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-[var(--cp-border-strong)] font-semibold text-zinc-50" data-testid="period-total">
                <td className="py-2.5 pr-3 font-sans">Total</td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{cell(totals.todayInr)}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{cell(totals.last7Inr)}</td>
                <td className="py-2.5 text-right text-[#087A66] tabular-nums">{cell(totals.monthInr)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-500">
            {[...notes, 'Sarvam is estimated from billable minutes (rounded up to 1 min); Vobiz is everything debited from the account; AWS is gross before credits, on UTC days, and posted hours late.'].join(' ')}
          </p>
        </div>
      )}
    </div>
  );
}

/** Clean, uniform service summary card — tap to inspect timeline, tables & 7-day ledger. */
function VendorCard({ vendor, selected, onSelect }) {
  const basis = vendor.spendBasis ? BASIS[vendor.spendBasis] : null;
  const caveats = vendor.unverified || [];
  const p = vendor.periods;
  const previewUsage = (vendor.usage || []).slice(0, 2);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      aria-expanded={selected}
      data-testid={`vendor-${vendor.id}`}
      className={`cp-card-interactive group flex h-full cursor-pointer flex-col justify-between gap-4 rounded-2xl p-5 text-left ${
        selected ? 'border-[#0B9E84] bg-[var(--cp-surface-2)]' : ''
      }`}
    >
      {/* Top: Identity & Status */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-display text-base font-semibold text-zinc-50 transition-colors group-hover:text-[#087A66]">
            {vendor.name}
          </div>
          <div className="mt-0.5 text-xs text-zinc-400">{vendor.category}</div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusPill vendor={vendor} />
          {vendor.snapshotAt && (
            <span
              title={`Last live numbers, captured ${istStamp(vendor.snapshotAt)}`}
              className="rounded border border-[#E8A838]/35 bg-[#E8A838]/10 px-1.5 py-0.5 text-[10px] text-amber-200"
              data-testid={`snapshot-${vendor.id}`}
            >
              Saved {timeAgo(vendor.snapshotAt)}
            </span>
          )}
        </div>
      </div>

      {/* Optional AWS Daily / MTD toggle (stopPropagation so toggling does not open drawer) */}
      {vendor.toggle && (
        <div
          role="group"
          aria-label={`${vendor.name} period`}
          onClick={(e) => e.stopPropagation()}
          className="flex w-fit gap-0.5 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] p-0.5"
          data-testid={`toggle-${vendor.id}`}
        >
          {vendor.toggle.options.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={vendor.toggle.value === o.id}
              onClick={() => vendor.toggle.onChange(o.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                vendor.toggle.value === o.id ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      {/* Middle: Hero Spend + Compact Summary */}
      <div className="space-y-3">
        <div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
              {inr(vendor.spendInr)}
            </span>
            {basis && (
              <span title={basis.tip} className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${basis.cls}`}>
                {basis.label}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-400">
            {vendor.spendInr == null
              ? 'No spend figure yet this month'
              : vendor.spendLabel || 'this month, excluding GST unless stated'}
          </div>
        </div>

        {/* Clean compact summary block (never overflowing tables) */}
        {vendor.status === 'error' ? (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="line-clamp-2">{vendor.error}</span>
          </div>
        ) : vendor.status === 'not_configured' || vendor.status === 'no_snapshot' ? (
          <div className="flex items-start gap-2 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2 text-[11px] text-zinc-400">
            <CircleDashed className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span className="line-clamp-2">{vendor.setup}</span>
          </div>
        ) : p ? (
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2">
            {[
              ['Today', p.todayInr],
              ['Last 7d', p.last7Inr],
              ['Month', p.monthInr],
            ].map(([label, val]) => (
              <div key={label} className="min-w-0">
                <div className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</div>
                <div className="truncate font-mono text-xs font-semibold text-zinc-200 tabular-nums">
                  {inr(val)}
                </div>
              </div>
            ))}
          </div>
        ) : previewUsage.length > 0 ? (
          <dl className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2">
            {previewUsage.map((u) => (
              <div key={u.label} className="min-w-0">
                <dt className="truncate text-[10px] uppercase tracking-wide text-zinc-500">{u.label}</dt>
                <dd className="truncate font-mono text-xs font-semibold text-zinc-200 tabular-nums">
                  {typeof u.value === 'number' ? u.value.toLocaleString('en-IN') : (u.value ?? '—')}
                  {u.unit ? <span className="ml-1 text-zinc-500">{u.unit}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        ) : vendor.balance ? (
          <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2 text-xs text-zinc-300">
            <span className="text-zinc-400">{vendor.balance.label}: </span>
            <span className="font-mono font-semibold text-zinc-100 tabular-nums">{inr(vendor.balance.amountInr)}</span>
          </div>
        ) : null}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-[var(--cp-border)] pt-3 text-[11px]">
        <span className="truncate text-zinc-500">
          {vendor.balance
            ? `${vendor.balance.label}: ${inr(vendor.balance.amountInr)}`
            : caveats.length > 0
              ? `${caveats.length} caveat${caveats.length > 1 ? 's' : ''}`
              : vendor.freshness || 'Tap to inspect'}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-zinc-300 transition-colors group-hover:text-[#087A66]">
          <span>Inspect</span>
          <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </span>
      </div>
    </div>
  );
}

/** Spacious slide-over drawer for inspecting any individual service in full detail. */
function VendorInspectorDrawer({ vendor, allVendors, onSelectVendor, onClose }) {
  const [caveatsOpen, setCaveatsOpen] = useState(false);

  useEffect(() => {
    if (!vendor) return;
    setCaveatsOpen(false);
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [vendor, onClose]);

  if (!vendor) return null;

  const basis = vendor.spendBasis ? BASIS[vendor.spendBasis] : null;
  const caveats = vendor.unverified || [];

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${vendor.name} service details`}
        onClick={(e) => e.stopPropagation()}
        className="cp-card cp-drawer-in flex h-full w-full max-w-3xl flex-col border-y-0 border-r-0 shadow-2xl"
      >
        {/* Header */}
        <div className="border-b border-[var(--cp-border)] px-6 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill vendor={vendor} />
                {basis && (
                  <span title={basis.tip} className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${basis.cls}`}>
                    {basis.label}
                  </span>
                )}
                {vendor.snapshotAt && (
                  <span className="rounded-md border border-[#E8A838]/35 bg-[#E8A838]/10 px-2 py-0.5 text-[11px] text-amber-200">
                    Saved {timeAgo(vendor.snapshotAt)}
                  </span>
                )}
              </div>
              <h3 className="mt-2 font-display text-xl font-bold text-zinc-50">{vendor.name}</h3>
              <p className="text-xs text-zinc-400">{vendor.category}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close service details"
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Service Switcher */}
          {allVendors.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {allVendors.map((item) => {
                const active = item.id === vendor.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectVendor(item.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'border-[#0B9E84] bg-[#0B9E84]/15 text-[#087A66]'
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
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Hero Spend + Balance + Toggle */}
          <div className="cp-subcard flex flex-wrap items-center justify-between gap-4 rounded-xl p-4">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">
                Spend figure
              </div>
              <div className="mt-1 font-mono text-3xl font-bold text-zinc-50 tabular-nums">
                {inr(vendor.spendInr)}
              </div>
              <div className="mt-0.5 text-xs text-zinc-400">
                {vendor.spendInr == null
                  ? 'No spend figure yet this month'
                  : vendor.spendLabel || 'this month, excluding GST unless stated'}
              </div>
            </div>

            <div className="flex flex-col items-end gap-2">
              {vendor.toggle && (
                <div
                  role="group"
                  aria-label={`${vendor.name} period`}
                  className="flex gap-0.5 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] p-0.5"
                >
                  {vendor.toggle.options.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      aria-pressed={vendor.toggle.value === o.id}
                      onClick={() => vendor.toggle.onChange(o.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        vendor.toggle.value === o.id ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              )}

              {vendor.balance && (
                <div className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2 text-xs text-zinc-300">
                  <span className="text-zinc-400">{vendor.balance.label}: </span>
                  <span className="font-mono font-semibold text-zinc-100 tabular-nums">
                    {inr(vendor.balance.amountInr)}
                  </span>
                  {vendor.manualUpdatedAt && (
                    <span className="ml-2 text-[10px] text-zinc-500">
                      entered {vendor.manualUpdatedAt.slice(0, 10)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {(vendor.status === 'not_configured' || vendor.status === 'no_snapshot') && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-4 py-3 text-xs leading-relaxed text-zinc-300">
              <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
              <span>{vendor.setup}</span>
            </div>
          )}

          {vendor.status === 'error' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{vendor.error}</span>
            </div>
          )}

          {vendor.timeline?.length > 0 && <SpendTimeline vendor={vendor} />}

          {vendor.usage?.length > 0 && (
            <div>
              <h4 className="mb-2.5 font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Usage &amp; Telemetry
              </h4>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {vendor.usage.map((u) => (
                  <div key={u.label} className="cp-subcard rounded-xl px-3.5 py-2.5">
                    <dt className="truncate text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                      {u.label}
                    </dt>
                    <dd className="mt-1 truncate font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                      {typeof u.value === 'number' ? u.value.toLocaleString('en-IN') : (u.value ?? '—')}
                      {u.unit ? <span className="ml-1 text-xs font-normal text-zinc-500">{u.unit}</span> : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {vendor.hourly?.some((h) => h.attempts > 0) && <HourlyChart hourly={vendor.hourly} />}

          {vendor.tables?.map((t) => (
            <div key={t.title} className="cp-subcard rounded-xl p-4" data-testid={`table-${vendor.id}`}>
              <div className="mb-2.5 font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {t.title}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--cp-border)] text-left text-[11px] uppercase tracking-wide text-zinc-500">
                      {t.columns.map((c, i) => (
                        <th key={c} className={`py-2 pr-3 font-medium ${i > 0 ? 'text-right' : ''}`}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cp-border)]/70 font-mono text-zinc-200">
                    {t.rows.map((r) => (
                      <tr key={String(r[0])} className="hover:bg-black/[0.03]">
                        {r.map((cell, i) => (
                          <td key={i} className={`py-2 pr-3 tabular-nums ${i > 0 ? 'text-right' : 'font-sans font-medium text-zinc-100'}`}>
                            {typeof cell === 'number'
                              ? String(t.columns[i]).includes('₹')
                                ? inr(cell)
                                : cell.toLocaleString('en-IN')
                              : cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {vendor.hasDetail && vendor.status === 'ok' && <VendorDetail vendor={vendor} defaultOpen />}

          {vendor.warnings?.map((w) => (
            <div key={w} className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{w}</span>
            </div>
          ))}

          {vendor.notes?.map((n) => (
            <p key={n} className="text-xs leading-relaxed text-zinc-400">{n}</p>
          ))}

          {caveats.length > 0 && (
            <div className="cp-subcard rounded-xl p-4">
              <button
                type="button"
                onClick={() => setCaveatsOpen((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-amber-300 hover:text-amber-200"
                aria-expanded={caveatsOpen}
              >
                <span>What we can’t confirm ({caveats.length})</span>
                {caveatsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {caveatsOpen && (
                <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-zinc-300">
                  {caveats.map((c) => <li key={c}>{c}</li>)}
                </ul>
              )}
            </div>
          )}

          {vendor.freshness && (
            <div className="text-[11px] text-zinc-500">Freshness: {vendor.freshness}</div>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function VendorsPanel({ costs, demoMode, awsError = null }) {
  const [data, setData] = useState(peekVendors);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [awsView, setAwsView] = useState('day'); // AWS card: 'day' (default) or 'mtd'
  const [selectedVendorId, setSelectedVendorId] = useState(null);

  const load = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      setData(await fetchVendors({ forceRefresh }));
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    const timer = setInterval(() => load(false), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  const usdInr = data?.usdInr;
  const awsInr = useMemo(() => {
    if (!costs || !usdInr || !Number.isFinite(Number(costs.mtdTotal))) return null;
    return Math.round(Number(costs.mtdTotal) * usdInr);
  }, [costs, usdInr]);

  // AWS shown as a card like the others (it comes from CloudPulse's own Cost Explorer data).
  const awsCard = useMemo(() => {
    if (awsInr === null) {
      const base = { id: 'aws', name: 'AWS', category: 'Cloud infrastructure', mode: 'api', usage: [], notes: [], unverified: [] };
      return awsError ? { ...base, status: 'error', error: awsError } : { ...base, status: 'not_configured', setup: 'Waiting for AWS cost data.' };
    }
    const forecast = Number(costs.forecastedTotal);
    const daily = awsDailyView(costs, usdInr);
    const showDaily = awsView === 'day' && daily !== null;
    const usd = (n) => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
    const monthRows = [
      { label: 'Month to date (USD)', value: usd(costs.mtdTotal), unit: '' },
      { label: 'Forecast month-end', value: Number.isFinite(forecast) ? inr(Math.round(forecast * usdInr)) : '—', unit: '' },
      { label: 'Daily average (USD)', value: costs.dailyAverage !== undefined ? `$${Number(costs.dailyAverage).toFixed(2)}` : '—', unit: '' },
    ];
    const dayRows = daily && [
      { label: 'Today so far', value: daily.today.posted ? inr(daily.today.inr) : 'not posted yet', unit: '' },
      { label: daily.yesterday ? `Yesterday (${dayLabel(daily.yesterday.date)})` : 'Yesterday', value: daily.yesterday ? inr(daily.yesterday.inr) : '—', unit: '' },
      { label: `Average per day (last ${daily.avg7?.days ?? 0})`, value: daily.avg7 ? inr(daily.avg7.inr) : '—', unit: '' },
      { label: 'Latest day (USD)', value: usd(daily.headline.usd), unit: '' },
    ];
    return {
      id: 'aws', name: 'AWS', category: 'Cloud infrastructure', mode: 'api', status: 'ok',
      spendInr: showDaily ? daily.headline.inr : awsInr,
      spendLabel: showDaily ? dailyHeadlineLabel(daily) : undefined,
      spendBasis: 'billed',
      toggle: daily ? { value: showDaily ? 'day' : 'mtd', options: [{ id: 'day', label: 'Daily' }, { id: 'mtd', label: 'Month to date' }], onChange: setAwsView } : undefined,
      usage: showDaily ? dayRows : monthRows,
      snapshotAt: demoMode && costs.fromSnapshot ? costs.snapshotAt : null,
      warnings: demoMode && !costs.fromSnapshot ? ['No live AWS costs have been captured yet, so this is the built-in simulation. Switch to Live AWS once to capture real numbers.'] : [],
      notes: [],
      unverified: [
        'AWS cost of what was used, as Cost Explorer reports it.',
        'Cost Explorer lags by many hours, up to about a day, so today is incomplete.',
        `Converted at ₹${usdInr} per US dollar (USD_INR in .env).`,
      ],
      freshness: 'AWS Cost Explorer, cached up to 1 hour',
    };
  }, [costs, awsInr, usdInr, demoMode, awsError, awsView]);

  const vendorById = useMemo(() => Object.fromEntries((data?.vendors || []).map((v) => [v.id, v])), [data]);

  const awsP = useMemo(() => awsPeriods(costs, usdInr), [costs, usdInr]);
  const periodRows = useMemo(() => {
    const BASIS_LABEL = { billed: 'billed', estimated: 'estimated', manual: 'typed in' };
    return ROWS.flat()
      .map((id) => {
        if (id === 'aws') return awsP ? { id, name: 'AWS', basis: 'billed', periods: awsP, reasons: awsP.reasons } : null;
        const v = vendorById[id];
        return v ? { id, name: v.name, basis: BASIS_LABEL[v.spendBasis] || '', periods: v.periods || {} } : null;
      })
      .filter((r) => r && hasAnyPeriod(r));
  }, [awsP, vendorById]);
  const periodSum = useMemo(() => periodTotals(periodRows), [periodRows]);
  const shownVendors = useMemo(() => [...Object.values(vendorById).filter((v) => !HIDDEN.has(v.id)), awsCard], [vendorById, awsCard]);
  const monthParts = shownVendors.map((v) => (v.id === 'aws' ? { name: 'AWS', inr: awsInr } : { name: v.name, inr: v.spendInr }));
  const total = monthParts.reduce((s, p) => s + (p.inr || 0), 0);
  const reporting = monthParts.filter((p) => p.inr !== null && p.inr !== undefined).length;
  const breakdown = monthParts.filter((p) => p.inr).map((p) => `${p.name} ${inr(p.inr)}`).join(' + ');

  const orderedVendors = useMemo(() => {
    return ROWS.flat().map((id) => (id === 'aws' ? awsCard : vendorById[id])).filter(Boolean);
  }, [awsCard, vendorById]);

  const selectedVendor = orderedVendors.find((v) => v.id === selectedVendorId) || null;

  return (
    <section className="space-y-6" aria-labelledby="vendors-heading">
      {/* Header Hero Card */}
      <div className="cp-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6">
        <div className="space-y-1">
          <h2 id="vendors-heading" className="font-display text-xl font-bold text-zinc-50">
            Spend this month
          </h2>
          <p className="max-w-xl text-xs leading-relaxed text-zinc-400">
            External AI, voice, telephony &amp; cloud services. Tap any service card to inspect its daily timeline, usage telemetry, and 7-day ledger.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <div className="text-right">
            <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">
              Spend so far this month, all services
            </div>
            <div className="mt-0.5 font-mono text-3xl font-bold text-zinc-50 tabular-nums">
              {inr(total)}
            </div>
            <div className="mt-0.5 max-w-md text-[11px] leading-relaxed text-zinc-400" data-testid="total-breakdown">
              {breakdown || 'No service has reported spend yet'} · {reporting} of {shownVendors.length} reporting · ₹{usdInr ?? '—'}/USD
            </div>
            {awsInr === null && (
              <div className="mt-0.5 text-[11px] font-medium text-amber-300" data-testid="aws-missing">
                AWS is not in this total: {awsError ? 'the AWS sign-in has expired (run aws sso login)' : 'no AWS cost data yet'}.
              </div>
            )}
            {data?.demo && (
              <div className="text-[11px] text-amber-200" data-testid="demo-note">
                Demo mode: replaying saved live numbers{data.snapshotAt ? `, oldest captured ${timeAgo(data.snapshotAt)}` : ''}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading}
            className="cp-subcard inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:opacity-50"
            aria-label="Refresh company services"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          Could not load company services: {error}
        </div>
      )}

      <SpendByRange vendorById={vendorById} costs={costs} usdInr={usdInr} awsError={awsError} />

      {ROWS.map((ids) => {
        const cards = ids.map((id) => (id === 'aws' ? awsCard : vendorById[id])).filter(Boolean);
        if (cards.length === 0) return null;
        return (
          <div key={ids.join('-')} className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid={`row-${ids[0]}`}>
            {cards.map((v) => (
              <VendorCard
                key={v.id}
                vendor={v}
                selected={selectedVendorId === v.id}
                onSelect={() => setSelectedVendorId(v.id)}
              />
            ))}
          </div>
        );
      })}

      {data?.generatedAt && (
        <div className="text-[11px] text-zinc-500">
          Updated {new Date(data.generatedAt).toLocaleTimeString('en-IN')} IST · refreshes every minute
        </div>
      )}

      <VendorInspectorDrawer
        vendor={selectedVendor}
        allVendors={orderedVendors}
        onSelectVendor={setSelectedVendorId}
        onClose={() => setSelectedVendorId(null)}
      />
    </section>
  );
}

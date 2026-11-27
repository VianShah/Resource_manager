import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, CircleDashed, RefreshCw } from 'lucide-react';

import { fetchCosts, fetchVendors } from '../api/client.js';
import { timeAgo, istStamp } from '../utils/timeAgo.js';
import { awsDailyView, dailyHeadlineLabel, dayLabel } from '../utils/awsDaily.js';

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
  billed: { label: 'Billed', cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', tip: 'Figure reported by the vendor' },
  estimated: { label: 'Estimated', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300', tip: 'We priced logged usage from a rate table' },
  manual: { label: 'Typed in', cls: 'border-sky-500/40 bg-sky-500/10 text-sky-300', tip: 'Entered by a person from an invoice or dashboard' },
};

function StatusPill({ vendor }) {
  if (vendor.status === 'error') return <span className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-300">Error</span>;
  if (vendor.status === 'no_snapshot') return <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-400">No snapshot yet</span>;
  if (vendor.status === 'not_configured') return <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-400">Not connected</span>;
  if (vendor.mode === 'ingest' && vendor.spendInr === null && !vendor.balance) {
    return <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300">Waiting for data</span>;
  }
  return <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">Connected</span>;
}

/** Dial attempts by hour of day (IST). Bars outside the 8am to 7pm calling window are coloured coral. */
function HourlyChart({ hourly }) {
  const max = Math.max(1, ...hourly.map((h) => h.attempts));
  return (
    <div aria-label="Dial attempts today by hour, IST">
      <div className="mb-1 text-[10px] uppercase tracking-wide text-zinc-500">Attempts today by hour (IST)</div>
      <div className="flex h-16 items-end gap-[2px]">
        {hourly.map((h) => {
          const outside = h.hour < 8 || h.hour >= 19;
          return (
            <div
              key={h.hour}
              title={`${String(h.hour).padStart(2, '0')}:00 · ${h.attempts} attempts, ${h.connected} connected`}
              className="flex-1 rounded-t-sm"
              style={{
                height: `${Math.max(h.attempts ? 4 : 1, (h.attempts / max) * 100)}%`,
                background: h.attempts === 0 ? '#27272a' : outside ? '#D95F4B' : '#0B9E84',
              }}
            />
          );
        })}
      </div>
      <div className="mt-0.5 flex justify-between font-mono text-[9px] text-zinc-500">
        <span>00</span><span>06</span><span>12</span><span>18</span><span>23</span>
      </div>
    </div>
  );
}

function VendorCard({ vendor }) {
  const [open, setOpen] = useState(false);
  const basis = vendor.spendBasis ? BASIS[vendor.spendBasis] : null;
  const caveats = vendor.unverified || [];

  return (
    <div className="cp-card flex flex-col gap-3 rounded-xl p-4" data-testid={`vendor-${vendor.id}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-zinc-100">{vendor.name}</div>
          <div className="text-[11px] text-zinc-400">{vendor.category}</div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusPill vendor={vendor} />
          {vendor.snapshotAt && (
            <span
              title={`Last live numbers, captured ${istStamp(vendor.snapshotAt)}`}
              className="rounded border border-[#E8A838]/40 bg-[#E8A838]/10 px-1.5 py-0.5 text-[10px] text-amber-200"
              data-testid={`snapshot-${vendor.id}`}
            >
              Saved {timeAgo(vendor.snapshotAt)}
            </span>
          )}
        </div>
      </div>

      {vendor.toggle && (
        <div role="group" aria-label={`${vendor.name} period`} className="flex w-fit gap-0.5 rounded-lg border border-zinc-800 bg-[#09090B] p-0.5" data-testid={`toggle-${vendor.id}`}>
          {vendor.toggle.options.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={vendor.toggle.value === o.id}
              onClick={() => vendor.toggle.onChange(o.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                vendor.toggle.value === o.id ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      <div>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-bold tracking-tight text-zinc-50">{inr(vendor.spendInr)}</span>
          {basis && (
            <span title={basis.tip} className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${basis.cls}`}>
              {basis.label}
            </span>
          )}
        </div>
        <div className="text-[11px] text-zinc-400">
          {vendor.spendInr == null ? 'No spend figure yet this month' : vendor.spendLabel || 'this month, excluding GST unless stated'}
        </div>
      </div>

      {vendor.balance && (
        <div className="rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-xs text-zinc-300">
          <span className="text-zinc-400">{vendor.balance.label}: </span>
          <span className="font-mono text-zinc-100">{inr(vendor.balance.amountInr)}</span>
          {vendor.manualUpdatedAt && (
            <span className="ml-2 text-[10px] text-zinc-500">entered {vendor.manualUpdatedAt.slice(0, 10)}</span>
          )}
        </div>
      )}

      {(vendor.status === 'not_configured' || vendor.status === 'no_snapshot') && (
        <div className="flex items-start gap-2 rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-[11px] leading-relaxed text-zinc-300">
          <CircleDashed className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <span>{vendor.setup}</span>
        </div>
      )}

      {vendor.status === 'error' && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] leading-relaxed text-rose-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{vendor.error}</span>
        </div>
      )}

      {vendor.usage?.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          {vendor.usage.map((u) => (
            <div key={u.label} className="min-w-0">
              <dt className="truncate text-[10px] uppercase tracking-wide text-zinc-500">{u.label}</dt>
              <dd className="truncate font-mono text-zinc-200">
                {typeof u.value === 'number' ? u.value.toLocaleString('en-IN') : (u.value ?? '—')}
                {u.unit ? <span className="ml-1 text-zinc-500">{u.unit}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {vendor.hourly?.some((h) => h.attempts > 0) && <HourlyChart hourly={vendor.hourly} />}

      {vendor.warnings?.map((w) => (
        <div key={w} className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{w}</span>
        </div>
      ))}

      {vendor.notes?.map((n) => (
        <p key={n} className="text-[11px] leading-relaxed text-zinc-400">{n}</p>
      ))}

      {caveats.length > 0 && (
        <div className="mt-auto border-t border-zinc-800 pt-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex w-full items-center justify-between text-[11px] text-amber-300/90 hover:text-amber-200"
            aria-expanded={open}
          >
            <span>What we can’t confirm ({caveats.length})</span>
            {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
          {open && (
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-zinc-400">
              {caveats.map((c) => <li key={c}>{c}</li>)}
            </ul>
          )}
        </div>
      )}
      {vendor.freshness && <div className="text-[10px] text-zinc-500">Freshness: {vendor.freshness}</div>}
    </div>
  );
}

export default function VendorsPanel({ costs, demoMode, awsError = null }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [awsView, setAwsView] = useState('day'); // AWS card: 'day' (default) or 'mtd' (only when asked)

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

  // Cost after AWS credits, so the page can show the real cash cost next to gross usage.
  const [awsNetUsd, setAwsNetUsd] = useState(null);
  useEffect(() => {
    let active = true;
    fetchCosts({ excludeCredits: false }).then((c) => active && setAwsNetUsd(Number(c.mtdTotal))).catch(() => active && setAwsNetUsd(null));
    return () => { active = false; };
  }, [demoMode]);

  const usdInr = data?.usdInr;
  const awsInr = useMemo(() => {
    if (!costs || !usdInr || !Number.isFinite(Number(costs.mtdTotal))) return null;
    return Math.round(Number(costs.mtdTotal) * usdInr);
  }, [costs, usdInr]);
  const awsNetInr = awsNetUsd !== null && usdInr ? Math.round(awsNetUsd * usdInr) : null;

  // AWS shown as a card like the others (it comes from CloudPulse's own Cost Explorer data).
  const awsCard = useMemo(() => {
    if (awsInr === null) {
      const base = { id: 'aws', name: 'AWS', category: 'Cloud infrastructure', mode: 'api', usage: [], notes: [], unverified: [] };
      // Show the real reason (already worded for a server or a laptop by describeAwsError), not a generic "waiting".
      return awsError ? { ...base, status: 'error', error: awsError } : { ...base, status: 'not_configured', setup: 'Waiting for AWS cost data.' };
    }
    const forecast = Number(costs.forecastedTotal);
    const daily = awsDailyView(costs, usdInr);
    const showDaily = awsView === 'day' && daily !== null; // daily is the default; month to date only when asked
    const usd = (n) => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
    const monthRows = [
      { label: 'Month to date (USD)', value: usd(costs.mtdTotal), unit: '' },
      { label: 'After credits', value: awsNetInr === null ? '—' : inr(awsNetInr), unit: '' },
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
      notes: awsNetInr === 0 ? ['AWS credits currently cover all of this month’s usage, so the cash cost is ₹0.'] : [],
      unverified: [
        'Shown as gross usage, before AWS credits. “After credits” is what you actually pay.',
        'Cost Explorer lags by many hours, up to about a day, so today is incomplete.',
        `Converted at ₹${usdInr} per US dollar (USD_INR in .env).`,
      ],
      freshness: 'AWS Cost Explorer, cached up to 1 hour',
    };
  }, [costs, awsInr, awsNetInr, usdInr, demoMode, awsError, awsView]);

  const vendorById = useMemo(() => Object.fromEntries((data?.vendors || []).map((v) => [v.id, v])), [data]);
  const shownVendors = useMemo(() => [...Object.values(vendorById).filter((v) => !HIDDEN.has(v.id)), awsCard], [vendorById, awsCard]);
  // The all-services total is always for the MONTH, so AWS counts as month to date here even while its card shows the daily figure.
  const monthParts = shownVendors.map((v) => (v.id === 'aws' ? { name: 'AWS', inr: awsInr } : { name: v.name, inr: v.spendInr }));
  const total = monthParts.reduce((s, p) => s + (p.inr || 0), 0);
  const cashTotal = awsNetInr === null ? null : total - (awsInr || 0) + awsNetInr;
  const reporting = monthParts.filter((p) => p.inr !== null && p.inr !== undefined).length;
  const breakdown = monthParts.filter((p) => p.inr).map((p) => `${p.name} ${inr(p.inr)}`).join(' + ');

  return (
    <section className="space-y-4" aria-labelledby="vendors-heading">
      <div className="cp-card flex flex-wrap items-end justify-between gap-3 rounded-xl p-4">
        <div>
          <h2 id="vendors-heading" className="text-base font-semibold text-zinc-100">Company services</h2>
          <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-zinc-400">
            Where money goes outside AWS. Each card says whether its figure is billed by the vendor, estimated from logged usage, or typed in. Cards with no figure are not counted in the total.
          </p>
        </div>
        <div className="flex items-end gap-4">
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wide text-zinc-500">All services this month</div>
            <div className="text-2xl font-bold text-zinc-50">{inr(total)}</div>
            <div className="max-w-md text-[10px] leading-relaxed text-zinc-500" data-testid="total-breakdown">
              {breakdown || 'No service has reported spend yet'} · {reporting} of {shownVendors.length} services reporting · USD→INR {usdInr ?? '—'}
            </div>
            {data?.demo && (
              <div className="text-[10px] text-amber-200" data-testid="demo-note">
                Demo mode: replaying saved live numbers{data.snapshotAt ? `, oldest captured ${timeAgo(data.snapshotAt)}` : ''}
              </div>
            )}
            {cashTotal !== null && cashTotal !== total && (
              <div className="text-[10px] text-zinc-400">After AWS credits: <span className="font-mono text-zinc-200">{inr(cashTotal)}</span></div>
            )}
          </div>
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading}
            className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 disabled:opacity-50"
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

      {ROWS.map((ids) => {
        const cards = ids.map((id) => (id === 'aws' ? awsCard : vendorById[id])).filter(Boolean);
        if (cards.length === 0) return null;
        return (
          <div key={ids.join('-')} className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid={`row-${ids[0]}`}>
            {cards.map((v) => <VendorCard key={v.id} vendor={v} />)}
          </div>
        );
      })}
      {data?.generatedAt && (
        <div className="text-[11px] text-zinc-500">Updated {new Date(data.generatedAt).toLocaleTimeString('en-IN')} IST · refreshes every minute</div>
      )}
    </section>
  );
}

import React from 'react';
import { RefreshCw } from 'lucide-react';
import { awsLatestDay, dayLabel } from '../utils/awsDaily.js';
import { timeAgo } from '../utils/timeAgo.js';

function formatUsd(value) {
  const num = Number(value || 0);
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(num));
  return num < 0 ? `-${formatted}` : formatted;
}

function MiniSparkline({ points }) {
  if (!points || points.length < 2) return null;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const range = Math.max(0.01, max - min);
  const w = 96;
  const h = 26;
  const coords = points
    .map((v, idx) => {
      const x = (idx / (points.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke="#FF9900"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

export default function KpiCards({ costs, resources, selectedRegions, refreshingCosts, onForceRefreshCosts }) {
  const mtdTotal = costs?.mtdTotal ?? 0;
  const dailyAvg = costs?.dailyAverage ?? 0;
  const topService = costs?.serviceBreakdown?.[0];
  const daysElapsed = costs?.daysElapsed ?? 1;
  const daysInMonth = costs?.daysInMonth ?? 30;

  // Home screen leads with the LAST DAY AWS reported (not month to date). Month to date stays as a small line.
  const dailySpend = costs?.dailySpend || [];
  const latest = awsLatestDay(costs);
  const sparkPoints = dailySpend
    .filter((d) => !latest || d.date <= latest.date)
    .slice(-14)
    .map((d) => Number(d.total || 0));
  const fetchedAgo = timeAgo(costs?.snapshotAt || costs?.cache?.cachedAt);

  const totalResources = resources.length;
  const activeCount = resources.filter((r) =>
    ['running', 'available', 'active'].includes(String(r.status).toLowerCase())
  ).length;
  const stoppedCount = resources.filter((r) =>
    ['stopped', 'inactive'].includes(String(r.status).toLowerCase())
  ).length;
  const untaggedCount = resources.filter((r) => r.untagged).length;

  const activeHourlyRunRate = resources.reduce(
    (sum, r) => sum + Number(r.estimatedHourlyUsd || 0),
    0
  );

  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Key Metrics">
      {/* 1. Latest AWS spend */}
      <div className="cp-card flex flex-col justify-between rounded-2xl p-5" data-testid="kpi-latest-day">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-400">
              {latest?.isToday ? 'Today so far' : 'Latest AWS day'}
              {latest ? ` · ${dayLabel(latest.date)}` : ''}
            </p>
            <button
              type="button"
              onClick={onForceRefreshCosts}
              disabled={refreshingCosts}
              title="Refresh Cost Explorer data"
              aria-label="Refresh Cost Explorer data"
              className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingCosts ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
            <p className="font-mono text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
              {formatUsd(latest ? latest.usd : 0)}
            </p>
            {latest?.deltaPct !== null && latest?.deltaPct !== undefined && (
              <span
                className={`rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                  latest.deltaPct <= 0
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                }`}
                title={latest.previous ? `Compared with ${dayLabel(latest.previous.date)} (${formatUsd(latest.previous.usd)})` : ''}
              >
                {latest.deltaPct > 0 ? '+' : ''}
                {latest.deltaPct}% vs {latest.previous ? dayLabel(latest.previous.date) : 'prev'}
              </span>
            )}
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-zinc-500" data-testid="kpi-latest-note">
            {latest?.isToday
              ? 'Still growing: AWS posts costs hours late.'
              : 'Latest complete day. AWS has not posted today yet.'}
            {fetchedAgo ? ` Fetched ${fetchedAgo}.` : ''}
          </p>
        </div>

        <div className="mt-4 flex items-end justify-between gap-2 border-t border-[var(--cp-border)] pt-3">
          <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
            MTD {formatUsd(mtdTotal)} · {formatUsd(dailyAvg)}/day · Day {daysElapsed}/{daysInMonth}
          </span>
          <MiniSparkline points={sparkPoints} />
        </div>
      </div>

      {/* 2. Active Resources & State */}
      <div className="cp-card flex flex-col justify-between rounded-2xl p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-400">Active Fleet</p>
            <span className="rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 font-mono text-[11px] text-zinc-300">
              {selectedRegions.length} {selectedRegions.length === 1 ? 'region' : 'regions'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <p className="font-mono text-3xl font-bold tracking-tight text-zinc-50 tabular-nums">
              {activeCount}
            </p>
            <span className="font-mono text-sm text-zinc-400 tabular-nums">/ {totalResources} resources</span>
          </div>
          <p className="mt-1.5 text-[11px] text-zinc-500">
            Discovered across active regions in current scope
          </p>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--cp-border)] pt-3 font-mono text-[11px] text-zinc-400 tabular-nums">
          <span className="text-emerald-400">{activeCount} running</span>
          <span>{stoppedCount} stopped</span>
          <span className={untaggedCount > 0 ? 'text-amber-300' : ''}>{untaggedCount} untagged</span>
        </div>
      </div>

      {/* 3. Top Cost Driver & Run Rate */}
      <div className="cp-card flex flex-col justify-between rounded-2xl p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-400">Top Cost Driver</p>
            <span className="rounded-md border border-[#FF9900]/30 bg-[#FF9900]/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#FF9900] tabular-nums">
              {topService ? `${topService.sharePercent}%` : '0%'}
            </span>
          </div>
          <p className="mt-2 truncate font-display text-2xl font-bold tracking-tight text-zinc-50" title={topService?.service}>
            {topService ? topService.service : '—'}
          </p>
          <p className="mt-1.5 text-[11px] text-zinc-500">
            Highest AWS service share in current period
          </p>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--cp-border)] pt-3 font-mono text-[11px] tabular-nums">
          <span className="font-medium text-zinc-200">{topService ? formatUsd(topService.cost) : '$0.00'} MTD</span>
          <span className="text-zinc-400">${activeHourlyRunRate.toFixed(2)}/hr run-rate</span>
        </div>
      </div>
    </section>
  );
}

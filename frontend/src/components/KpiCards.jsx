import React from 'react';
import {
  DollarSign,
  TrendingUp,
  Server,
  Layers,
  RefreshCw,
  DatabaseZap,
} from 'lucide-react';

function formatUsd(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function formatCacheTtl(cache) {
  if (!cache) return 'TTL 60m';
  const mins = Math.ceil((cache.remainingSeconds || 0) / 60);
  return cache.hit ? `Cache HIT · ${mins}m left` : `Fresh · ${mins}m TTL`;
}

export default function KpiCards({ costs, resources, selectedRegions, refreshingCosts, onForceRefreshCosts }) {
  const mtdTotal = costs?.mtdTotal ?? 0;
  const forecastedTotal = costs?.forecastedTotal ?? 0;
  const dailyAvg = costs?.dailyAverage ?? 0;
  const topService = costs?.serviceBreakdown?.[0];

  const totalResources = resources.length;
  const activeCount = resources.filter((r) =>
    ['running', 'available', 'active'].includes(String(r.status).toLowerCase())
  ).length;
  const stoppedCount = resources.filter((r) =>
    ['stopped', 'inactive'].includes(String(r.status).toLowerCase())
  ).length;

  const forecastDeltaPct =
    mtdTotal > 0 ? Math.round(((forecastedTotal - mtdTotal) / mtdTotal) * 100) : 0;

  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {/* Month-to-Date Spend */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 shadow-sm">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Month-to-Date Spend
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
              {formatUsd(mtdTotal)}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
            <DollarSign className="h-5 w-5" />
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
          <span className="font-mono text-slate-400 tabular-nums">
            Avg {formatUsd(dailyAvg)}/day
          </span>
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
              <DatabaseZap className="h-3 w-3 text-cyan-400" />
              {formatCacheTtl(costs?.cache)}
            </span>
            <button
              type="button"
              onClick={onForceRefreshCosts}
              disabled={refreshingCosts}
              title="Bypass 1-hour cache and refresh Cost Explorer"
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingCosts ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Forecasted EOM Cost */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 shadow-sm">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Forecasted EOM Cost
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
              {formatUsd(forecastedTotal)}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/30">
            <TrendingUp className="h-5 w-5" />
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3 text-xs">
          <span className="text-slate-400">
            {costs?.forecastSource === 'aws-cost-explorer'
              ? 'Cost Explorer Forecast'
              : costs?.forecastSource === 'run-rate-fallback'
                ? 'Run-Rate Projection'
                : 'Simulated Trajectory'}
          </span>
          <span className="rounded-md bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-300 tabular-nums">
            +{forecastDeltaPct}% rem. month
          </span>
        </div>
      </div>

      {/* Active Fleet Health */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 shadow-sm">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Discovered Resources
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
              {totalResources}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Server className="h-5 w-5" />
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3 text-xs">
          <span className="text-emerald-400">
            {activeCount} running / active
          </span>
          <span className="text-slate-400">
            {stoppedCount} stopped · {selectedRegions.length} regions
          </span>
        </div>
      </div>

      {/* Top Spend Driver */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 shadow-sm">
        <div className="flex items-start justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Top Spend Driver
            </p>
            <p className="mt-2 truncate text-xl font-bold tracking-tight text-white">
              {topService ? topService.service : '—'}
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
            <Layers className="h-5 w-5" />
          </div>
        </div>
        <div className="mt-4 border-t border-slate-800/80 pt-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-mono text-slate-300 tabular-nums">
              {topService ? formatUsd(topService.cost) : '$0.00'}
            </span>
            <span className="font-mono text-amber-300 tabular-nums">
              {topService ? `${topService.sharePercent}% of MTD` : '0%'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

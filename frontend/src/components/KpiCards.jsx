import React from 'react';
import { RefreshCw } from 'lucide-react';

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
  const w = 88;
  const h = 24;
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
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

export default function KpiCards({ costs, resources, selectedRegions, refreshingCosts, onForceRefreshCosts }) {
  const mtdTotal = costs?.mtdTotal ?? 0;
  const forecastedTotal = costs?.forecastedTotal ?? 0;
  const remainingForecast =
    costs?.remainingForecast ?? Number(Math.max(0, forecastedTotal - mtdTotal).toFixed(2));
  const budgetUsd = costs?.budgetUsd ?? Math.max(1000, Math.ceil((forecastedTotal * 1.15) / 100) * 100);
  const dailyAvg = costs?.dailyAverage ?? 0;
  const topService = costs?.serviceBreakdown?.[0];
  const daysElapsed = costs?.daysElapsed ?? 1;
  const daysInMonth = costs?.daysInMonth ?? 30;
  const daysRemaining = Math.max(0, daysInMonth - daysElapsed);

  const dailySpend = costs?.dailySpend || [];
  const sparkPoints = dailySpend.slice(-14).map((d) => Number(d.total || 0));
  const latestDay = dailySpend.length >= 1 ? dailySpend[dailySpend.length - 1]?.total ?? 0 : 0;
  const prevDay = dailySpend.length >= 2 ? dailySpend[dailySpend.length - 2]?.total ?? 0 : 0;
  const dayDeltaPct = prevDay > 0 ? Math.round(((latestDay - prevDay) / prevDay) * 100) : 0;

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

  const budgetUtilizationPct =
    budgetUsd > 0 ? Math.min(100, Math.round((forecastedTotal / budgetUsd) * 100)) : 0;
  const overBudget = forecastedTotal > budgetUsd;

  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key Metrics">
      {/* 1. Month-to-Date Spend */}
      <div className="cp-card flex flex-col justify-between rounded-xl p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-400">Used Till Date (MTD)</p>
            <button
              type="button"
              onClick={onForceRefreshCosts}
              disabled={refreshingCosts}
              title="Refresh Cost Explorer data"
              aria-label="Refresh Cost Explorer data"
              className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingCosts ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-2">
            <p className="font-mono text-2xl font-bold tracking-tight text-zinc-100 tabular-nums">
              {formatUsd(mtdTotal)}
            </p>
            {dailySpend.length >= 2 && prevDay > 0 && (
              <span
                className={`font-mono text-xs ${
                  dayDeltaPct <= 0 ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {dayDeltaPct > 0 ? '+' : ''}
                {dayDeltaPct}% DoD
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 flex items-end justify-between gap-2 border-t border-zinc-800 pt-3">
          <span className="font-mono text-xs text-zinc-400 tabular-nums">
            {formatUsd(dailyAvg)}/day · Day {daysElapsed}/{daysInMonth}
          </span>
          <MiniSparkline points={sparkPoints} />
        </div>
      </div>

      {/* 2. Forecasted End of Month */}
      <div className="cp-card flex flex-col justify-between rounded-xl p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-400">Forecasted EOM Spend</p>
            <span className="font-mono text-xs text-zinc-400 tabular-nums">
              +{formatUsd(remainingForecast)} ({daysRemaining}d)
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-zinc-100 tabular-nums">
            {formatUsd(forecastedTotal)}
          </p>
        </div>

        <div className="mt-4 space-y-2 border-t border-zinc-800 pt-3">
          <div className="flex items-center justify-between font-mono text-xs text-zinc-400 tabular-nums">
            <span>Budget {formatUsd(budgetUsd)}</span>
            <span className={overBudget ? 'font-semibold text-rose-400' : 'text-zinc-300'}>
              {budgetUtilizationPct}%
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full rounded-full transition-all ${
                overBudget ? 'bg-rose-500' : 'bg-[#FF9900]'
              }`}
              style={{ width: `${budgetUtilizationPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* 3. Active Resources & State */}
      <div className="cp-card flex flex-col justify-between rounded-xl p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-400">Active Fleet</p>
            <span className="font-mono text-xs text-zinc-400">
              {selectedRegions.length} {selectedRegions.length === 1 ? 'region' : 'regions'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <p className="font-mono text-2xl font-bold tracking-tight text-zinc-100 tabular-nums">
              {activeCount}
            </p>
            <span className="font-mono text-sm text-zinc-400 tabular-nums">/ {totalResources}</span>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-800 pt-3 font-mono text-xs text-zinc-400 tabular-nums">
          <span className="text-emerald-400">{activeCount} running</span>
          <span>{stoppedCount} stopped</span>
          <span>{untaggedCount} untagged</span>
        </div>
      </div>

      {/* 4. Top Cost Driver & Run Rate */}
      <div className="cp-card flex flex-col justify-between rounded-xl p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-zinc-400">Top Cost Driver</p>
            <span className="font-mono text-xs text-[#FF9900] tabular-nums">
              {topService ? `${topService.sharePercent}%` : '0%'}
            </span>
          </div>
          <p className="mt-2 truncate text-xl font-bold tracking-tight text-zinc-100" title={topService?.service}>
            {topService ? topService.service : '—'}
          </p>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-800 pt-3 font-mono text-xs tabular-nums">
          <span className="text-zinc-200">{topService ? formatUsd(topService.cost) : '$0.00'} MTD</span>
          <span className="text-zinc-400">${activeHourlyRunRate.toFixed(2)}/hr</span>
        </div>
      </div>
    </section>
  );
}

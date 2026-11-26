import React from 'react';
import {
  DollarSign,
  TrendingUp,
  Server,
  Flame,
  RefreshCw,
  DatabaseZap,
  ArrowUpRight,
  ArrowDownRight,
  CalendarClock,
  AlertTriangle,
} from 'lucide-react';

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

function formatCacheTtl(cache) {
  if (!cache) return 'TTL 60m';
  const mins = Math.ceil((cache.remainingSeconds || 0) / 60);
  return cache.hit ? `Cache HIT · ${mins}m` : `Fresh · ${mins}m`;
}

function MiniSparkline({ points }) {
  if (!points || points.length < 2) return null;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const range = Math.max(0.01, max - min);
  const w = 96;
  const h = 28;
  const coords = points
    .map((v, idx) => {
      const x = (idx / (points.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
      <polyline
        fill="none"
        stroke="#FF9900"
        strokeWidth="2"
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

  const activeHourlyRunRate = resources.reduce(
    (sum, r) => sum + Number(r.estimatedHourlyUsd || 0),
    0
  );
  const serviceBreakdownCounts = resources.reduce(
    (acc, r) => {
      acc[r.service] = (acc[r.service] || 0) + 1;
      return acc;
    },
    { ec2: 0, s3: 0, rds: 0, lambda: 0 }
  );

  const budgetUtilizationPct =
    budgetUsd > 0 ? Math.min(100, Math.round((forecastedTotal / budgetUsd) * 100)) : 0;
  const overBudget = forecastedTotal > budgetUsd;

  return (
    <div className="space-y-3">
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Used Till Date (MTD Spend) */}
        <div className="cp-card rounded-2xl p-5 shadow-sm transition hover:border-[#FF9900]/40">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cp-muted)]">
                Used Till Date (MTD)
              </p>
              <div className="mt-2 flex flex-wrap items-baseline gap-2">
                <p className="font-mono text-2xl font-bold tracking-tight tabular-nums">
                  {formatUsd(mtdTotal)}
                </p>
                {dailySpend.length >= 2 && prevDay > 0 && (
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                      dayDeltaPct <= 0
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {dayDeltaPct <= 0 ? (
                      <ArrowDownRight className="h-3 w-3" />
                    ) : (
                      <ArrowUpRight className="h-3 w-3" />
                    )}
                    {Math.abs(dayDeltaPct)}% DoD
                  </span>
                )}
              </div>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FF9900]/15 text-[#FF9900] ring-1 ring-[#FF9900]/30">
              <DollarSign className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-[var(--cp-muted)] tabular-nums">
              Avg {formatUsd(dailyAvg)}/day · Day {daysElapsed}/{daysInMonth}
            </span>
            <MiniSparkline points={sparkPoints} />
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--cp-border)] pt-2.5 text-xs">
            <span className="text-[11px] text-[var(--cp-muted)]">
              {costs?.excludeCredits !== false ? 'Gross Usage' : 'Net After Credits'}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="cp-subcard inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px]">
                <DatabaseZap className="h-3 w-3 text-[#FF9900]" />
                {formatCacheTtl(costs?.cache)}
              </span>
              <button
                type="button"
                onClick={onForceRefreshCosts}
                disabled={refreshingCosts}
                title="Bypass 1-hour cache and refresh Cost Explorer"
                className="rounded-md p-1 text-[var(--cp-muted)] transition hover:bg-zinc-800/60 hover:text-[#FF9900] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingCosts ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </div>

        {/* 2. Forecasted EOM & Future Spend */}
        <div className="cp-card rounded-2xl p-5 shadow-sm transition hover:border-[#FF9900]/40">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cp-muted)]">
                Forecasted EOM Spend
              </p>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums">
                {formatUsd(forecastedTotal)}
              </p>
            </div>
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ring-1 ${
                overBudget
                  ? 'bg-rose-500/15 text-rose-400 ring-rose-500/30'
                  : 'bg-cyan-500/15 text-cyan-400 ring-cyan-500/30'
              }`}
            >
              {overBudget ? <AlertTriangle className="h-5 w-5" /> : <TrendingUp className="h-5 w-5" />}
            </div>
          </div>

          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[10px] text-[var(--cp-muted)]">
              <span>Budget Target {formatUsd(budgetUsd)}</span>
              <span className={overBudget ? 'font-semibold text-rose-400' : 'text-cyan-400'}>
                {budgetUtilizationPct}% paced
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div
                className={`h-full rounded-full transition-all ${
                  overBudget
                    ? 'bg-rose-500'
                    : 'bg-gradient-to-r from-[#FF9900] via-amber-400 to-cyan-400'
                }`}
                style={{ width: `${budgetUtilizationPct}%` }}
              />
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[var(--cp-border)] pt-2.5 text-xs">
            <span className="text-[11px] text-[var(--cp-muted)]">
              {costs?.forecastSource === 'aws-cost-explorer'
                ? 'Cost Explorer Forecast'
                : costs?.forecastSource === 'run-rate-fallback'
                  ? 'Run-Rate Projection'
                  : 'Simulated Trajectory'}
            </span>
            <span className="rounded-md bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-400 tabular-nums">
              +{formatUsd(remainingForecast)} ({daysRemaining}d left)
            </span>
          </div>
        </div>

        {/* 3. Active Services & Instances */}
        <div className="cp-card rounded-2xl p-5 shadow-sm transition hover:border-[#FF9900]/40">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cp-muted)]">
                Active Services &amp; Fleet
              </p>
              <div className="mt-2 flex items-baseline gap-2.5">
                <p className="font-mono text-2xl font-bold tracking-tight tabular-nums">
                  {activeCount}
                  <span className="ml-1 text-sm font-normal text-[var(--cp-muted)]">
                    / {totalResources}
                  </span>
                </p>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-400">
                  {costs?.serviceBreakdown?.length || 4} Services
                </span>
              </div>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <Server className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10px]">
            <span className="rounded bg-[#FF9900]/15 px-1.5 py-0.5 text-[#FF9900]">
              {serviceBreakdownCounts.ec2} EC2
            </span>
            <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-300">
              {serviceBreakdownCounts.ecs || 0} ECS
            </span>
            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-400">
              {serviceBreakdownCounts.rds} RDS
            </span>
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-400">
              {serviceBreakdownCounts.s3} S3
            </span>
            <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-400">
              {serviceBreakdownCounts.lambda} λ
            </span>
            {(serviceBreakdownCounts.elb || 0) > 0 && (
              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                {serviceBreakdownCounts.elb} ELB
              </span>
            )}
            {(serviceBreakdownCounts.elasticache || 0) > 0 && (
              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                {serviceBreakdownCounts.elasticache} Cache
              </span>
            )}
            {(serviceBreakdownCounts.ebs || 0) > 0 && (
              <span className="rounded bg-zinc-700/60 px-1.5 py-0.5 text-zinc-300">
                {serviceBreakdownCounts.ebs} EBS
              </span>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[var(--cp-border)] pt-2.5 text-xs">
            <span className="text-emerald-400">{activeCount} running / active</span>
            <span className="text-[var(--cp-muted)]">
              {stoppedCount} stopped · {selectedRegions.length} region
              {selectedRegions.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* 4. Top Cost Driver & Hourly Burn */}
        <div className="cp-card rounded-2xl p-5 shadow-sm transition hover:border-[#FF9900]/40">
          <div className="flex items-start justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cp-muted)]">
                Top Cost Driver
              </p>
              <p className="mt-2 truncate text-xl font-bold tracking-tight" title={topService?.service}>
                {topService ? topService.service : '—'}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-[#FF9900] ring-1 ring-[#FF9900]/30">
              <Flame className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-[#FF9900] transition-all"
                style={{ width: `${Math.min(100, topService?.sharePercent ?? 0)}%` }}
              />
            </div>
            <span className="font-mono text-[10px] text-[#FF9900] tabular-nums">
              {topService ? `${topService.sharePercent}%` : '0%'}
            </span>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[var(--cp-border)] pt-2.5 text-xs">
            <span className="font-mono tabular-nums">
              {topService ? formatUsd(topService.cost) : '$0.00'} MTD
            </span>
            <span className="font-mono text-[11px] text-[var(--cp-muted)] tabular-nums">
              Live burn ~${activeHourlyRunRate.toFixed(2)}/hr
            </span>
          </div>
        </div>
      </section>

      {/* Used Till Date vs Future Projected Summary Strip */}
      <div className="cp-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-[#FF9900]" />
          <span className="font-semibold">Usage &amp; Future Outlook:</span>
          <span className="text-[var(--cp-muted)]">
            Used <span className="font-mono font-semibold text-[var(--cp-text)]">{formatUsd(mtdTotal)}</span>{' '}
            over {daysElapsed}d ({costs?.periodStart} → today) · Projected{' '}
            <span className="font-mono font-semibold text-cyan-400">
              +{formatUsd(remainingForecast)}
            </span>{' '}
            for remaining {daysRemaining}d →{' '}
            <span className="font-mono font-semibold text-[#FF9900]">
              {formatUsd(forecastedTotal)}
            </span>{' '}
            EOM
          </span>
        </div>
        <span className="font-mono text-[11px] text-[var(--cp-muted)]">
          Est. active fleet run-rate: ${(activeHourlyRunRate * 730).toFixed(2)}/mo
        </span>
      </div>
    </div>
  );
}

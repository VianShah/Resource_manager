import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  LineChart,
  Line,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { ChevronDown, ChevronUp } from 'lucide-react';
import ConsumptionPanel from './ConsumptionPanel.jsx';
import { PRODUCT_ORDER, PRODUCT_THEME } from './ProductPortfolioCards.jsx';
import {
  aggregateWeeklyByProduct,
  aggregateWeeklyTimeline,
  formatShortDateLabel,
} from '../utils/chartUtils.js';

function mapAwsServiceToPluginId(awsServiceName = '') {
  const lower = awsServiceName.toLowerCase();
  if (lower.includes('container service') || lower === 'ecs') return 'ecs';
  if (lower.includes('load balancing') || lower === 'elb') return 'elb';
  if (lower.includes('elasticache')) return 'elasticache';
  if (lower.includes('dynamodb')) return 'dynamodb';
  if (lower.includes('bedrock')) return 'bedrock';
  if (lower.includes('codepipeline')) return 'codepipeline';
  if (lower.includes('ec2')) return 'ec2';
  if (lower.includes('s3')) return 's3';
  if (lower.includes('rds') || lower.includes('relational database')) return 'rds';
  if (lower.includes('lambda')) return 'lambda';
  return null;
}

function formatUsd(value) {
  const num = Number(value || 0);
  return num < 0 ? `-$${Math.abs(num).toFixed(2)}` : `$${num.toFixed(2)}`;
}

function TimelineTooltip({ active, payload, chartView }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;

  if (chartView === 'monthly') {
    return (
      <div className="rounded-xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-3 text-xs text-zinc-100 shadow-xl">
        <div className="mb-1.5 font-medium text-zinc-200">{row?.label}</div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-zinc-400">{row?.isCurrentMonth ? 'MTD Spend:' : 'Total Spend:'}</span>
          <span className="font-mono font-semibold text-zinc-100 tabular-nums">
            {formatUsd(row?.total)}
          </span>
        </div>
        {row?.forecastTotal > 0 && (
          <div className="mt-0.5 flex items-center justify-between gap-4">
            <span className="text-zinc-400">EOM Forecast:</span>
            <span className="font-mono font-semibold text-[#087A66] tabular-nums">
              {formatUsd(row.forecastTotal)}
            </span>
          </div>
        )}
      </div>
    );
  }

  if (chartView === 'by-product') {
    return (
      <div className="rounded-xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-3 text-xs text-zinc-100 shadow-xl">
        <div className="mb-1.5 flex items-center justify-between gap-4 border-b border-[var(--cp-border)] pb-1">
          <span className="font-mono font-medium text-zinc-200">
            {row?.days ? `Week of ${row.label}` : row?.date}
          </span>
          <span className="font-mono font-semibold text-zinc-100 tabular-nums">
            {formatUsd(row?.total)}
          </span>
        </div>
        <div className="space-y-1">
          {PRODUCT_ORDER.map((prod) => (
            <div key={prod} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: PRODUCT_THEME[prod]?.hex || '#A1A1AA' }}
                />
                <span>{PRODUCT_THEME[prod]?.label || prod}</span>
              </span>
              <span className="font-mono text-zinc-100 tabular-nums">{formatUsd(row?.[prod])}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-3 text-xs text-zinc-100 shadow-xl">
      <div className="mb-1.5 flex items-center justify-between gap-4 border-b border-[var(--cp-border)] pb-1">
        <span className="font-mono font-medium text-zinc-200">
          {row?.isWeekly ? `Week of ${row.label}` : row?.date}
        </span>
        <span className="font-mono text-[11px] text-zinc-400">
          {row?.isFuture ? 'Forecast' : row?.isToday ? 'Current' : 'Actual'}
        </span>
      </div>
      {row?.actualDaily !== null && row?.actualDaily !== undefined && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-zinc-400">
            {row?.isWeekly ? `Weekly Usage (${row.actualDays}d):` : 'Daily Usage:'}
          </span>
          <span className="font-mono font-semibold text-zinc-100 tabular-nums">
            {formatUsd(row.actualDaily)}
          </span>
        </div>
      )}
      {row?.forecastDaily !== null && row?.forecastDaily !== undefined && (
        <div className="mt-0.5 flex items-center justify-between gap-4">
          <span className="text-zinc-400">{row?.isWeekly ? 'Weekly Forecast:' : 'Projected:'}</span>
          <span className="font-mono font-semibold text-[#087A66] tabular-nums">
            {formatUsd(row.forecastDaily)}
          </span>
        </div>
      )}
      {Array.isArray(row?.forecastRange) && row?.isFuture && (
        <div className="mt-0.5 flex items-center justify-between gap-4 text-[11px] text-zinc-400">
          <span>Range:</span>
          <span className="font-mono tabular-nums">
            ${row.forecastRange[0].toFixed(0)} – ${row.forecastRange[1].toFixed(0)}
          </span>
        </div>
      )}
    </div>
  );
}

export default function CostCharts({
  awsError = null,
  costs,
  billing = null,
  insights,
  resources = [],
  productSummary = null,
  selectedProduct = 'all',
  onSelectProduct,
  excludeCredits = true,
  onToggleExcludeCredits,
  activeServiceFilter,
  onSelectServiceFilter,
}) {
  const [chartView, setChartView] = useState('forecast'); // 'forecast' | 'by-product' | 'monthly'
  const [rangeWindow, setRangeWindow] = useState('90d'); // '30d' | '90d' | 'mtd'
  const [showAllServices, setShowAllServices] = useState(false);
  const [usageOpen, setUsageOpen] = useState(null); // service key whose day/hour usage is open

  const selectedProdBucket = useMemo(() => {
    if (selectedProduct === 'all') return null;
    return (productSummary?.products || []).find((p) => p.id === selectedProduct) || null;
  }, [productSummary, selectedProduct]);

  const serviceBreakdown = useMemo(() => {
    if (selectedProdBucket?.services?.length) {
      return selectedProdBucket.services.map((s) => ({
        service: s.service,
        serviceId: s.serviceId,
        instanceCount: s.instanceCount,
        cost: Number(s.mtdCost || 0),
        sharePercent: Number(s.sharePercent || 0),
      }));
    }
    return costs?.serviceBreakdown || [];
  }, [selectedProdBucket, costs?.serviceBreakdown]);

  const pluginCounts = useMemo(() => {
    const counts = {};
    for (const r of resources) {
      counts[r.service] = (counts[r.service] || 0) + 1;
    }
    return counts;
  }, [resources]);

  // Unified timeline: weekly buckets in 3M mode, daily points in 30D / MTD modes
  const { timelineData, todayLabel, avgPeriod } = useMemo(() => {
    const rawTimeline = insights?.timelineSeries || [];
    const fallbackActual =
      costs?.historicalDailySpend?.length > 0
        ? costs.historicalDailySpend
        : costs?.dailySpend || [];

    const base =
      rawTimeline.length > 0
        ? rawTimeline.map((d) => ({ ...d, label: formatShortDateLabel(d.date) }))
        : fallbackActual.map((d, idx) => ({
          date: d.date,
          label: formatShortDateLabel(d.date),
          actualDaily: Number(d.total || 0),
          forecastDaily: idx === fallbackActual.length - 1 ? Number(d.total || 0) : null,
          forecastRange: null,
          isFuture: false,
          isToday: idx === fallbackActual.length - 1,
        }));

    if (rangeWindow === '90d') {
      const { rows, todayLabel: wkToday } = aggregateWeeklyTimeline(base);
      const actualWeeks = rows.filter((r) => r.actualDaily !== null);
      const avg =
        actualWeeks.length > 0
          ? actualWeeks.reduce((s, r) => s + Number(r.actualDaily || 0), 0) / actualWeeks.length
          : 0;
      return { timelineData: rows, todayLabel: wkToday, avgPeriod: avg };
    }

    const actualRows = base.filter((d) => !d.isFuture);
    const futureRows = base.filter((d) => d.isFuture);

    let slicedActual = actualRows.slice(-30);
    if (rangeWindow === 'mtd') {
      const mtdStart = costs?.periodStart || '';
      const mtdOnly = mtdStart ? actualRows.filter((d) => d.date >= mtdStart) : [];
      slicedActual = mtdOnly.length > 0 ? mtdOnly : actualRows.slice(-30);
    }

    const rows = [...slicedActual, ...futureRows];
    const todayRow = actualRows[actualRows.length - 1];
    const sumActual = slicedActual.reduce((s, d) => s + Number(d.actualDaily || 0), 0);
    const avg = slicedActual.length > 0 ? sumActual / slicedActual.length : 0;

    return {
      timelineData: rows,
      todayLabel: todayRow?.label || null,
      avgPeriod: avg,
    };
  }, [insights?.timelineSeries, costs, rangeWindow]);

  const productTimelineData = useMemo(() => {
    const hist =
      productSummary?.historicalDailyProductSpend?.length > 0
        ? productSummary.historicalDailyProductSpend
        : productSummary?.dailyProductSpend || [];

    if (rangeWindow === '90d') {
      return aggregateWeeklyByProduct(hist, PRODUCT_ORDER);
    }

    const formatted = hist.map((d) => ({ ...d, label: formatShortDateLabel(d.date) }));
    if (rangeWindow === '30d') return formatted.slice(-30);
    const mtdStart = costs?.periodStart || '';
    const mtdOnly = mtdStart ? formatted.filter((d) => d.date >= mtdStart) : [];
    return mtdOnly.length > 0 ? mtdOnly : formatted.slice(-30);
  }, [productSummary, rangeWindow, costs?.periodStart]);

  const monthlyHistoryData = useMemo(() => {
    if (costs?.monthlyHistory?.length > 0) return costs.monthlyHistory;
    if (productSummary?.monthlyProductHistory?.length > 0) return productSummary.monthlyProductHistory;
    return [];
  }, [costs?.monthlyHistory, productSummary?.monthlyProductHistory]);

  const serviceStateMatrix = useMemo(() => {
    const map = new Map();
    for (const r of resources) {
      if (selectedProduct !== 'all' && (r.product || 'Extras') !== selectedProduct) continue;
      const key = r.serviceName || r.service.toUpperCase();
      if (!map.has(key)) {
        map.set(key, { service: key, serviceId: r.service, running: 0, stopped: 0, total: 0, monthlyEst: 0 });
      }
      const entry = map.get(key);
      entry.total += 1;
      const st = String(r.status || '').toLowerCase();
      if (['running', 'available', 'active'].includes(st)) entry.running += 1;
      else entry.stopped += 1;
      entry.monthlyEst = Number((entry.monthlyEst + Number(r.estimatedMonthlyUsd || 0)).toFixed(2));
    }
    return Array.from(map.values()).sort((a, b) => b.monthlyEst - a.monthlyEst);
  }, [resources, selectedProduct]);

  const displayedServices = showAllServices ? serviceBreakdown : serviceBreakdown.slice(0, 6);
  const daysElapsed = Math.max(1, costs?.daysElapsed || 1);
  const daysInMonth = costs?.daysInMonth || 30;
  const isWeeklyMode = rangeWindow === '90d';
  const billingMonths = billing?.months || [];

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12" aria-label="Spend Timeline and Service Breakdown">
        {/* Left (~66%): Clean Line Graph Timeline & Forecast */}
        <div className="cp-card rounded-2xl p-5 lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                {chartView === 'monthly'
                  ? 'Monthly Spend History (Past 3 Months & Forecast)'
                  : chartView === 'by-product'
                    ? isWeeklyMode
                      ? 'Weekly Usage by Product (3M)'
                      : 'Daily Usage by Product'
                    : isWeeklyMode
                      ? 'Weekly Usage (3M) & Days-Ahead Forecast'
                      : 'Daily Usage & Days-Ahead Forecast'}
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                {chartView === 'forecast' ? (
                  <>
                    Solid = actual · Dashed = projected · Avg{' '}
                    <span className="font-mono text-zinc-200">
                      {formatUsd(avgPeriod)}/{isWeeklyMode ? 'week' : 'day'}
                    </span>
                    {insights?.recommendedTrend?.direction && insights.recommendedTrend.pctChange !== undefined && (
                      <span
                        className={`ml-2 rounded px-1.5 py-0.5 font-mono text-[11px] ${
                          insights.recommendedTrend.direction === 'rise'
                            ? 'bg-rose-500/15 text-rose-300'
                            : insights.recommendedTrend.direction === 'fall'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-zinc-500/15 text-zinc-300'
                        }`}
                        title={`${insights.recommendedTrend.note} Prior 7 days ${formatUsd(insights.recommendedTrend.priorWeekUsd)}; next 7 days ${formatUsd(insights.recommendedTrend.nextWeekUsd)} (${formatUsd(insights.recommendedTrend.nextWeekLowUsd)} to ${formatUsd(insights.recommendedTrend.nextWeekHighUsd)}). Today is excluded: still incomplete.`}
                      >
                        Next 7d {insights.recommendedTrend.direction === 'rise' ? '▲' : insights.recommendedTrend.direction === 'fall' ? '▼' : '●'}{' '}
                        {Math.abs(insights.recommendedTrend.pctChange)}% vs prior 7d
                      </span>
                    )}
                  </>
                ) : chartView === 'by-product' ? (
                  `Comparing ${isWeeklyMode ? 'weekly' : 'daily'} spend across LeadX, Voiz, Kollect, and Extras`
                ) : (
                  'Month-over-month spend across the past 3 months and current month forecast'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="cp-subcard inline-flex rounded-lg p-0.5 text-xs" role="tablist" aria-label="Chart view">
                {[
                  { id: 'forecast', label: 'Timeline & Forecast' },
                  { id: 'by-product', label: 'By Product' },
                  { id: 'monthly', label: 'Monthly (3M)' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={chartView === tab.id}
                    onClick={() => setChartView(tab.id)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${chartView === tab.id
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {chartView !== 'monthly' && (
                <div className="cp-subcard inline-flex rounded-lg p-0.5 text-xs" role="group" aria-label="Time window">
                  {[
                    { id: 'mtd', label: 'MTD' },
                    { id: '30d', label: '30D' },
                    { id: '90d', label: '3M (Weekly)' },
                  ].map((rng) => (
                    <button
                      key={rng.id}
                      type="button"
                      onClick={() => setRangeWindow(rng.id)}
                      className={`rounded-md px-2 py-1 font-mono transition ${rangeWindow === rng.id
                          ? 'bg-zinc-800 text-[#087A66]'
                          : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                    >
                      {rng.label}
                    </button>
                  ))}
                </div>
              )}

              {onToggleExcludeCredits && (
                <button
                  type="button"
                  onClick={() => onToggleExcludeCredits(!excludeCredits)}
                  aria-pressed={excludeCredits}
                  className="cp-subcard rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-300 transition hover:border-zinc-600"
                  title="Toggle AWS credits and refunds inclusion"
                >
                  {excludeCredits ? 'Excl. Credits' : 'Net After Credits'}
                </button>
              )}
            </div>
          </div>

          <div className="h-[290px] w-full">
            {chartView === 'monthly' ? (
              monthlyHistoryData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyHistoryData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#71717a', fontSize: 11 }}
                      axisLine={{ stroke: '#e4e4e7' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#71717a', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip content={<TimelineTooltip chartView="monthly" />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                    <Bar dataKey="total" name="Actual Spend" fill="#022440" radius={[4, 4, 0, 0]} maxBarSize={48} />
                    <Bar dataKey="forecastTotal" name="EOM Forecast" fill="#0B9E84" radius={[4, 4, 0, 0]} maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-zinc-400">
                  No monthly history available yet.
                </div>
              )
            ) : chartView === 'by-product' ? (
              productTimelineData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={productTimelineData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#71717a', fontSize: 11 }}
                      axisLine={{ stroke: '#e4e4e7' }}
                      tickLine={false}
                      interval={isWeeklyMode ? 0 : 'preserveStartEnd'}
                      minTickGap={16}
                    />
                    <YAxis
                      tick={{ fill: '#71717a', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip content={<TimelineTooltip chartView="by-product" />} />
                    {PRODUCT_ORDER.filter((p) => selectedProduct === 'all' || selectedProduct === p).map((prod) => (
                      <Line
                        key={prod}
                        type="monotone"
                        dataKey={prod}
                        name={PRODUCT_THEME[prod]?.label || prod}
                        stroke={PRODUCT_THEME[prod]?.hex || '#A1A1AA'}
                        strokeWidth={2}
                        dot={isWeeklyMode ? { r: 2.5, fill: PRODUCT_THEME[prod]?.hex || '#A1A1AA', strokeWidth: 0 } : false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-zinc-400">
                  No product timeline available yet.
                </div>
              )
            ) : timelineData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={timelineData} margin={{ top: 14, right: 12, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#71717a', fontSize: 11 }}
                    axisLine={{ stroke: '#e4e4e7' }}
                    tickLine={false}
                    interval={isWeeklyMode ? 0 : 'preserveStartEnd'}
                    minTickGap={16}
                  />
                  <YAxis
                    tick={{ fill: '#71717a', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `$${v}`}
                  />
                  <Tooltip content={<TimelineTooltip chartView="forecast" />} />
                  {todayLabel && (
                    <ReferenceLine
                      x={todayLabel}
                      stroke="#71717A"
                      strokeDasharray="3 3"
                      label={{ value: 'Today', position: 'top', fill: '#A1A1AA', fontSize: 11 }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="forecastRange"
                    stroke="none"
                    fill="#0B9E84"
                    fillOpacity={0.1}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="actualDaily"
                    name="Actual"
                    stroke="#022440"
                    strokeWidth={2}
                    dot={isWeeklyMode ? { r: 2.5, fill: '#022440', strokeWidth: 0 } : false}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="forecastDaily"
                    name="Forecast"
                    stroke="#0B9E84"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={isWeeklyMode ? { r: 2.5, fill: '#0B9E84', strokeWidth: 0 } : false}
                    connectNulls
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-zinc-400">
                {awsError ? 'AWS could not be read. See the notice at the top of the page.' : 'Loading cost timeline...'}
              </div>
            )}
          </div>

          {chartView === 'by-product' && (
            <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-zinc-800 pt-2.5 text-xs text-zinc-300">
              {PRODUCT_ORDER.map((prod) => (
                <button
                  key={prod}
                  type="button"
                  onClick={() => onSelectProduct?.(selectedProduct === prod ? 'all' : prod)}
                  className={`inline-flex items-center gap-1.5 transition ${selectedProduct !== 'all' && selectedProduct !== prod ? 'opacity-45' : ''
                    }`}
                >
                  <span
                    className="h-2 w-4 rounded-full"
                    style={{ backgroundColor: PRODUCT_THEME[prod]?.hex || '#A1A1AA' }}
                  />
                  <span>{PRODUCT_THEME[prod]?.label || prod}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right (~33%): Clean Service Breakdown */}
        <div className="cp-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-4">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-zinc-100">
                  {selectedProduct !== 'all' ? `${selectedProduct} Services` : 'Spend by AWS Service'}
                </h2>
                <p className="text-xs text-zinc-400">
                  {serviceBreakdown.length} services · Click to filter inventory
                </p>
              </div>
              {activeServiceFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => onSelectServiceFilter('all')}
                  className="text-xs font-medium text-[#087A66] hover:underline"
                >
                  Reset
                </button>
              )}
            </div>

            <div className={`space-y-2 ${showAllServices ? 'max-h-[260px] overflow-y-auto pr-1' : ''}`}>
              {displayedServices.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-400">No service spend data.</div>
              ) : (
                displayedServices.map((item) => {
                  const pluginId = item.serviceId || mapAwsServiceToPluginId(item.service);
                  const isSelected = pluginId && activeServiceFilter === pluginId;
                  const isCredit = item.cost < 0;
                  const resCount = item.instanceCount ?? (pluginId ? pluginCounts[pluginId] : null);
                  const runRate = ((item.cost / daysElapsed) * daysInMonth).toFixed(0);

                  return (
                    <div key={item.service}>
                    <button
                      key={item.service}
                      type="button"
                      disabled={!pluginId}
                      onClick={() => {
                        if (!pluginId) return;
                        onSelectServiceFilter(isSelected ? 'all' : pluginId);
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-left transition ${isSelected
                          ? 'border-[#0B9E84] bg-zinc-900'
                          : 'cp-subcard hover:border-zinc-600'
                        } ${!pluginId ? 'cursor-default' : 'cursor-pointer'}`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 truncate font-medium text-zinc-200">
                          <span className="truncate">{item.service}</span>
                          {resCount !== null && (
                            <span className="font-mono text-[11px] text-zinc-400">({resCount})</span>
                          )}
                        </span>
                        <span
                          className={`font-mono tabular-nums ${isCredit ? 'text-emerald-400' : 'text-zinc-100'
                            }`}
                        >
                          {formatUsd(item.cost)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className={`h-full rounded-full ${isSelected ? 'bg-[#18181b]' : 'bg-zinc-400'}`}
                            style={{ width: `${Math.min(100, Math.max(2, item.sharePercent))}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                          {item.sharePercent}% · ~${runRate}/mo
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setUsageOpen(usageOpen === item.service ? null : item.service)}
                      className="mt-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
                    >
                      {usageOpen === item.service ? 'Hide usage by day / hour' : 'Usage by day / hour, highest and lowest'}
                    </button>
                    {usageOpen === item.service && (
                      <div className="mt-1">
                        <ConsumptionPanel service={pluginId || ''} serviceName={item.service} />
                      </div>
                    )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {serviceBreakdown.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllServices((v) => !v)}
              className="cp-subcard mt-3 flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-600"
            >
              {showAllServices ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>Show top 6</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Show all {serviceBreakdown.length} services</span>
                </>
              )}
            </button>
          )}
        </div>
      </section>

      {/* Cross-Dimension Row: Fleet State by Service + AWS Credits & Past Billings */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12" aria-label="Service State and Billing History">
        <div className="cp-card rounded-2xl p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Fleet State by Service
            </h3>
            <span className="text-xs text-zinc-400">Active vs. Stopped</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {serviceStateMatrix.map((row) => (
              <button
                key={row.service}
                type="button"
                onClick={() =>
                  onSelectServiceFilter(activeServiceFilter === row.serviceId ? 'all' : row.serviceId)
                }
                className={`cp-subcard rounded-xl p-3 text-left transition hover:border-zinc-500 ${activeServiceFilter === row.serviceId ? 'border-[#0B9E84]' : ''
                  }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-100">{row.service}</span>
                  <span className="font-mono text-zinc-300 tabular-nums">
                    ${row.monthlyEst.toFixed(0)}/mo
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-zinc-400 tabular-nums">
                  <span className="text-emerald-400">{row.running} active</span>
                  <span>{row.stopped} stopped</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* AWS Credits & Past Billings Done */}
        <div className="cp-card rounded-2xl p-5 lg:col-span-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
                AWS Credits &amp; Past Billings
              </h3>
              <p className="mt-0.5 text-xs text-zinc-400">
                Applied AWS credits &amp; monthly net statements (3M + MTD)
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
              <div className="text-right">
                <div className="text-[11px] text-zinc-400">Credits Applied (3M+MTD)</div>
                <div className="font-semibold text-emerald-400">
                  {formatUsd(billing?.totalCreditsApplied ?? 0)}
                </div>
              </div>
              <div className="border-l border-zinc-800 pl-3 text-right">
                <div className="text-[11px] text-zinc-400">Net Billed</div>
                <div className="font-semibold text-zinc-100">
                  {formatUsd(billing?.totalNetBilled ?? 0)}
                </div>
              </div>
            </div>
          </div>

          {billingMonths.length === 0 ? (
            <div className="cp-subcard rounded-lg p-4 text-xs text-zinc-400">
              {awsError ? 'AWS could not be read. See the notice at the top of the page.' : 'Loading billing & AWS credit records...'}
            </div>
          ) : (
            <div className="cp-subcard overflow-hidden rounded-lg">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-[11px] font-medium text-zinc-400">
                    <th className="px-3 py-2">Period</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Gross Usage</th>
                    <th className="px-3 py-2 text-right">AWS Credits</th>
                    <th className="px-3 py-2 text-right">Net Billed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800 font-mono tabular-nums">
                  {billingMonths.map((m) => (
                    <tr key={m.month} className="hover:bg-zinc-900/50">
                      <td className="px-3 py-2 font-sans font-medium text-zinc-200">{m.label}</td>
                      <td className="px-3 py-2 font-sans text-zinc-400">{m.status}</td>
                      <td className="px-3 py-2 text-right text-zinc-300">
                        {formatUsd(m.grossUsageUsd)}
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-400">
                        {m.creditsAppliedUsd > 0 ? `-${formatUsd(m.creditsAppliedUsd)}` : '$0.00'}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-zinc-100">
                        {formatUsd(m.netBilledUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

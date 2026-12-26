import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Landmark,
  Layers,
  MessageCircle,
  Mic,
  PanelRightOpen,
  PhoneCall,
  Play,
  RotateCw,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import UnmappedCosts from './UnmappedCosts.jsx';
import { aggregateWeeklyTimeline, formatShortDateLabel } from '../utils/chartUtils.js';

/** Products a resource can be moved to. */
export const ASSIGNABLE_PRODUCTS = ['LeadX', 'Voiz', 'Kollect', 'PYNG', 'Extras'];
export const PRODUCT_ORDER = ['LeadX', 'Voiz', 'Kollect', 'PYNG', 'Security', 'Extras'];

export const PRODUCT_THEME = {
  LeadX: {
    id: 'LeadX',
    label: 'LEADX',
    subtitle: 'Automated calling & lead ingestion',
    icon: PhoneCall,
    hex: '#E8A838',
  },
  Voiz: {
    id: 'Voiz',
    label: 'VOIZ',
    subtitle: 'Conversational & voice AI infra',
    icon: Mic,
    hex: '#022440',
  },
  Kollect: {
    id: 'Kollect',
    label: 'KOLLECT',
    subtitle: 'Collections & recovery suite',
    icon: Landmark,
    hex: '#1A7FD4',
  },
  PYNG: {
    id: 'PYNG',
    label: 'PYNG',
    subtitle: 'WhatsApp & SMS, used by Kollect',
    icon: MessageCircle,
    hex: '#D95F4B',
  },
  Security: {
    id: 'Security',
    label: 'SHARED SECURITY',
    subtitle: 'Split equally between clients',
    icon: ShieldCheck,
    hex: '#0B9E84',
  },
  Extras: {
    id: 'Extras',
    label: 'EXTRAS',
    subtitle: 'Not mapped to a product',
    icon: Layers,
    hex: '#A1A1AA',
  },
};

export function ProductBadge({ product = 'Extras', size = 'sm' }) {
  const theme = PRODUCT_THEME[product] || PRODUCT_THEME.Extras;
  return (
    <span
      className={`inline-flex items-center rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] font-mono font-medium text-zinc-200 ${
        size === 'xs' ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      }`}
    >
      {theme.label || theme.id}
    </span>
  );
}

function formatUsd(val) {
  return `$${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function ProductTimelineTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  const actualVal = row?.actualDaily ?? row?.actual;
  const forecastVal = row?.forecastDaily ?? row?.forecast;
  return (
    <div className="rounded-xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-3 py-2 text-xs text-zinc-100 shadow-xl">
      <div className="font-mono font-medium text-zinc-300">
        {row?.isWeekly ? `Week of ${row?.label}` : row?.date}
      </div>
      {actualVal !== null && actualVal !== undefined && (
        <div className="mt-1 flex items-center justify-between gap-4">
          <span className="text-zinc-400">
            {row?.isWeekly ? `Actual (${row.actualDays}d):` : 'Actual:'}
          </span>
          <span className="font-mono font-semibold text-zinc-100 tabular-nums">
            {formatUsd(actualVal)}
          </span>
        </div>
      )}
      {forecastVal !== null && forecastVal !== undefined && (
        <div className="mt-0.5 flex items-center justify-between gap-4">
          <span className="text-zinc-400">
            {row?.isWeekly ? 'Weekly Forecast:' : 'Forecast:'}
          </span>
          <span className="font-mono font-semibold text-[#087A66] tabular-nums">
            {formatUsd(forecastVal)}
          </span>
        </div>
      )}
    </div>
  );
}

const ddMon = (iso) => `${iso.slice(8, 10)}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;

export default function ProductPortfolioCards({
  month = null,
  day = null,
  dayTo = null,
  productSummary,
  costs = null,
  resources = [],
  selectedProduct = 'all',
  onSelectProduct,
  onInspectResource,
  onOpenActionModal,
  onReassignProduct,
}) {
  const [historyWindow, setHistoryWindow] = useState('90d'); // '30d' | '90d' | 'custom'
  const [rangeFrom, setRangeFrom] = useState(day || '');
  const [rangeTo, setRangeTo] = useState(dayTo || day || '');

  // The date picked at the top of the page (one day or a range) drives the drawer too.
  useEffect(() => {
    if (day) {
      setRangeFrom(day);
      setRangeTo(dayTo || day);
      setHistoryWindow('custom');
    }
  }, [day, dayTo]);
  const [showAllResources, setShowAllResources] = useState(false);

  const products = productSummary?.products || [];
  const hist =
    productSummary?.historicalDailyProductSpend?.length > 0
      ? productSummary.historicalDailyProductSpend
      : productSummary?.dailyProductSpend || [];
  const histFirst = hist[0]?.date || '';
  const histLast = hist[hist.length - 1]?.date || '';

  /** USD for one product between two days (both included), from Cost Explorer's daily history (UTC days). */
  const spendBetween = (productId, from, to) => {
    const rows = hist.filter((d) => d.date >= from && d.date <= to);
    return { usd: rows.reduce((t, d) => t + Number(d[productId] || 0), 0), days: rows.length };
  };
  const topRange = day ? { from: day, to: dayTo || day } : null;

  const productMap = new Map(products.map((p) => [p.id, p]));
  const orderedProducts = PRODUCT_ORDER.map((id) => productMap.get(id)).filter(Boolean);
  for (const p of products) {
    if (!PRODUCT_ORDER.includes(p.id)) orderedProducts.push(p);
  }

  const activeProduct = useMemo(() => {
    if (selectedProduct === 'all') return null;
    return orderedProducts.find((p) => p.id === selectedProduct) || null;
  }, [orderedProducts, selectedProduct]);

  const activeProductResources = useMemo(() => {
    if (!activeProduct) return [];
    return resources
      .filter((r) => (r.product || 'Extras') === activeProduct.id)
      .sort((a, b) => Number(b.estimatedMonthlyUsd || 0) - Number(a.estimatedMonthlyUsd || 0));
  }, [resources, activeProduct]);

  const productTimelineData = useMemo(() => {
    if (!activeProduct) return { rows: [], todayLabel: null };
    if (hist.length === 0) return { rows: [], todayLabel: null };

    if (historyWindow === 'custom') {
      const from = rangeFrom || histLast;
      const to = rangeTo && rangeTo >= from ? rangeTo : from;
      const rows = hist
        .filter((d) => d.date >= from && d.date <= to)
        .map((d) => ({ date: d.date, label: formatShortDateLabel(d.date), actualDaily: Number(d[activeProduct.id] || 0), forecastDaily: null, isFuture: false, isToday: false }));
      return { rows, todayLabel: null };
    }

    const sliced = historyWindow === '30d' ? hist.slice(-30) : hist;
    const dailyRows = sliced.map((d, idx) => {
      const val = Number(d[activeProduct.id] || 0);
      const isLast = idx === sliced.length - 1;
      return {
        date: d.date,
        label: formatShortDateLabel(d.date),
        actualDaily: val,
        forecastDaily: isLast && !month ? val : null,
        isFuture: false,
        isToday: isLast,
      };
    });

    const lastDateStr = sliced[sliced.length - 1]?.date || new Date().toISOString().slice(0, 10);

    if (!month) {
      const recent = sliced.slice(-14);
      const avgDaily =
        recent.reduce((sum, d) => sum + Number(d[activeProduct.id] || 0), 0) / Math.max(1, recent.length);
      const targetDaily =
        costs?.daysInMonth > 0 && activeProduct.projectedMonthlyUsd > 0
          ? activeProduct.projectedMonthlyUsd / costs.daysInMonth
          : avgDaily;
      const rate = avgDaily > 0 ? (avgDaily + targetDaily) / 2 : targetDaily;
      const anchorMs = new Date(`${lastDateStr}T00:00:00Z`).getTime();

      for (let step = 1; step <= 14; step++) {
        const dt = new Date(anchorMs + step * 86_400_000);
        const dateStr = dt.toISOString().slice(0, 10);
        const wd = dt.getUTCDay();
        const adj = wd === 0 || wd === 6 ? 0.88 : 1.04;
        dailyRows.push({
          date: dateStr,
          label: formatShortDateLabel(dateStr),
          actualDaily: null,
          forecastDaily: Number((Math.max(0, rate) * adj).toFixed(2)),
          isFuture: true,
          isToday: false,
        });
      }
    }

    if (historyWindow === '90d') {
      return aggregateWeeklyTimeline(dailyRows);
    }
    return { rows: dailyRows, todayLabel: formatShortDateLabel(lastDateStr) };
  }, [activeProduct, productSummary, historyWindow, costs?.daysInMonth, month, rangeFrom, rangeTo]);

  if (products.length === 0) return null;

  const displayedResources = showAllResources
    ? activeProductResources
    : activeProductResources.slice(0, 6);

  return (
    <section id="product-portfolio" className="space-y-4" aria-label="Product Portfolio">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
            AWS Products Consumption
          </h2>
          <span className="text-xs text-zinc-400">
            Tap any product card to view its spend trend, AWS services &amp; active resources
          </span>
        </div>

        {selectedProduct !== 'all' && (
          <button
            type="button"
            onClick={() => onSelectProduct('all')}
            className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-zinc-500"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Close {PRODUCT_THEME[selectedProduct]?.label || selectedProduct}</span>
          </button>
        )}
      </div>

      {/* Product cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {orderedProducts.map((prod) => {
          const theme = PRODUCT_THEME[prod.id] || PRODUCT_THEME.Extras;
          const Icon = theme.icon;
          const isSelected = selectedProduct === prod.id;
          const isDimmed = selectedProduct !== 'all' && !isSelected;
          const svcEntries = Object.entries(prod.serviceCounts || {});

          return (
            <button
              key={prod.id}
              type="button"
              aria-expanded={isSelected}
              onClick={() => {
                setShowAllResources(false);
                onSelectProduct(isSelected ? 'all' : prod.id);
              }}
              className={`cp-card-interactive group flex h-full flex-col justify-between gap-4 rounded-2xl p-5 text-left ${
                isSelected
                  ? 'border-[#0B9E84] bg-[var(--cp-surface-2)]'
                  : isDimmed
                    ? 'opacity-60 hover:opacity-100'
                    : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)]"
                      style={{ color: theme.hex }}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-display text-base font-semibold text-zinc-50 transition-colors group-hover:text-[#087A66]">
                        {theme.label || prod.name}
                      </div>
                      <p className="truncate text-[11px] text-zinc-400">{theme.subtitle}</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 font-mono text-xs font-medium text-zinc-300 tabular-nums">
                    {prod.sharePercent}%
                  </span>
                </div>

                <div className="mt-4 flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-medium text-zinc-400">
                      {topRange
                        ? topRange.from === topRange.to
                          ? `Spend ${ddMon(topRange.from)}`
                          : `Spend ${ddMon(topRange.from)} to ${ddMon(topRange.to)}`
                        : month
                          ? 'Month Spend'
                          : 'MTD Spend'}
                    </div>
                    <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight text-zinc-50 tabular-nums">
                      {topRange ? formatUsd(spendBetween(prod.id, topRange.from, topRange.to).usd) : formatUsd(prod.mtdSpend)}
                    </div>
                    {topRange && spendBetween(prod.id, topRange.from, topRange.to).days === 0 && (
                      <div className="text-[10px] text-amber-300">No AWS figure for these days yet</div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-zinc-400">
                      {month ? 'Run Rate' : 'Est. Monthly'}
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-zinc-300 tabular-nums">
                      {formatUsd(month ? prod.estimatedMonthlyRunRate : prod.projectedMonthlyUsd)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-800/90">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(4, prod.sharePercent))}%`,
                      backgroundColor: isSelected ? '#0B9E84' : theme.hex,
                      opacity: isSelected ? 1 : 0.75,
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--cp-border)] pt-3 text-[11px]">
                <span className="font-mono text-zinc-400 tabular-nums">
                  {prod.runningCount}/{prod.totalResources} active · {svcEntries.length} svc
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-medium transition-colors ${
                    isSelected ? 'text-[#087A66]' : 'text-zinc-300 group-hover:text-[#087A66]'
                  }`}
                >
                  <span>{isSelected ? 'Viewing' : 'Inspect'}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <UnmappedCosts items={productSummary?.leftovers} period={month ? 'whole month' : 'this month so far'} />

      {/* Inline Expanded Product Usage & Services Spotlight */}
      {activeProduct && (
        <div
          className="cp-card cp-fade-up rounded-2xl border-[#0B9E84]/50 p-6"
          role="region"
          aria-label={`${PRODUCT_THEME[activeProduct.id]?.label || activeProduct.id} usage and services`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--cp-border)] pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="font-display text-lg font-bold text-zinc-50">
                  {PRODUCT_THEME[activeProduct.id]?.label || activeProduct.name} Consumption &amp; Services
                </h3>
                <span className="rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 font-mono text-xs text-zinc-300 tabular-nums">
                  {activeProduct.sharePercent}% of org spend
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {activeProduct.runningCount} running · {activeProduct.stoppedCount} stopped · Est. run-rate{' '}
                <span className="font-mono font-medium text-zinc-200">
                  {formatUsd(activeProduct.estimatedMonthlyRunRate)}/mo
                </span>
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="cp-subcard inline-flex rounded-xl p-1 text-xs">
                {[
                  { id: '30d', label: '30D' },
                  { id: '90d', label: month ? '3M' : '3M + Forecast' },
                  { id: 'custom', label: 'Pick dates' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setHistoryWindow(opt.id)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      historyWindow === opt.id
                        ? 'bg-zinc-800 text-zinc-50'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {historyWindow === 'custom' && (
                <div className="inline-flex items-center gap-1.5 text-xs text-zinc-400" data-testid="product-range">
                  <input
                    type="date"
                    min={histFirst}
                    max={histLast}
                    value={rangeFrom}
                    onChange={(e) => setRangeFrom(e.target.value)}
                    aria-label="From"
                    className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-1 text-xs text-zinc-100 [color-scheme:light]"
                  />
                  to
                  <input
                    type="date"
                    min={rangeFrom || histFirst}
                    max={histLast}
                    value={rangeTo}
                    onChange={(e) => setRangeTo(e.target.value)}
                    aria-label="To"
                    className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-1 text-xs text-zinc-100 [color-scheme:light]"
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => onSelectProduct('all')}
                aria-label="Close product details"
                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Product Usage + Forecast Line Graph & Services Used */}
            <div className="space-y-5 lg:col-span-5">
              <div>
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-200">
                    {historyWindow === 'custom'
                      ? (() => {
                          const from = rangeFrom || histLast;
                          const to = rangeTo && rangeTo >= from ? rangeTo : from;
                          const r = spendBetween(activeProduct.id, from, to);
                          return `${from === to ? ddMon(from) : `${ddMon(from)} to ${ddMon(to)}`}: ${formatUsd(r.usd)} over ${r.days} day${r.days === 1 ? '' : 's'}`;
                        })()
                      : historyWindow === '90d'
                      ? month
                        ? 'Weekly Usage (3M)'
                        : 'Weekly Usage & Forecast (3M)'
                      : month
                        ? 'Daily Usage (30D)'
                        : 'Daily Usage & 14-Day Forecast'}
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {historyWindow === 'custom' ? 'AWS days run on UTC' : <>Solid = actual{!month ? ' · Dashed = forecast' : ''}</>}
                  </span>
                </div>
                <div className="cp-subcard h-[220px] rounded-xl p-3">
                  {productTimelineData.rows.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={productTimelineData.rows}
                        margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: '#71717a', fontSize: 10 }}
                          axisLine={{ stroke: '#e4e4e7' }}
                          tickLine={false}
                          interval={historyWindow === '90d' ? 1 : 'preserveStartEnd'}
                          minTickGap={18}
                        />
                        <YAxis
                          tick={{ fill: '#71717a', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(v) => `$${v}`}
                        />
                        <Tooltip content={<ProductTimelineTooltip />} />
                        {productTimelineData.todayLabel && (
                          <ReferenceLine
                            x={productTimelineData.todayLabel}
                            stroke="#52525B"
                            strokeDasharray="3 3"
                          />
                        )}
                        <Line
                          type="monotone"
                          dataKey="actualDaily"
                          name="Actual"
                          stroke="#022440"
                          strokeWidth={2}
                          dot={historyWindow === '90d' ? { r: 2.5, fill: '#022440', strokeWidth: 0 } : false}
                          connectNulls={false}
                        />
                        {!month && historyWindow !== 'custom' && (
                          <Line
                            type="monotone"
                            dataKey="forecastDaily"
                            name="Forecast"
                            stroke="#0B9E84"
                            strokeWidth={2}
                            strokeDasharray="5 4"
                            dot={historyWindow === '90d' ? { r: 2.5, fill: '#0B9E84', strokeWidth: 0 } : false}
                            connectNulls
                          />
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-zinc-400">
                      No historical spend series available yet.
                    </div>
                  )}
                </div>
              </div>

              {/* Service Breakdown inside this Product */}
              <div>
                <div className="mb-2 text-xs font-medium text-zinc-300">
                  AWS Services Used ({(activeProduct.services || []).length})
                </div>
                <div className="space-y-2">
                  {(activeProduct.services || []).map((svc) => (
                    <div
                      key={svc.service}
                      className="cp-subcard rounded-xl px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium text-zinc-100">{svc.service}</span>
                          <span className="font-mono text-[11px] text-zinc-400">({svc.instanceCount})</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-3 font-mono tabular-nums">
                          <span className="font-medium text-zinc-100">{formatUsd(svc.mtdCost)}</span>
                          <span className="text-zinc-400">{svc.sharePercent}%</span>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-[#0B9E84]/80"
                          style={{ width: `${Math.min(100, Math.max(3, svc.sharePercent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Resources Table inside this Product */}
            <div className="lg:col-span-7">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">
                  Resources ({activeProductResources.length})
                </span>
                <span className="text-[11px] text-zinc-400">Click any resource to inspect full details</span>
              </div>

              {activeProductResources.length === 0 ? (
                <div className="cp-subcard rounded-xl p-6 text-center text-xs text-zinc-400">
                  No resources discovered for this product in the selected regions.
                </div>
              ) : (
                <div className="cp-subcard overflow-hidden rounded-xl">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--cp-border)] bg-[var(--cp-surface-2)] text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                          <th className="px-3.5 py-2.5">Resource</th>
                          <th className="px-3.5 py-2.5">Service</th>
                          <th className="px-3.5 py-2.5">State</th>
                          <th className="px-3.5 py-2.5">Region</th>
                          <th className="px-3.5 py-2.5 text-right">Est./mo</th>
                          <th className="px-3.5 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--cp-border)]/70">
                        {displayedResources.map((res) => {
                          const lowerStatus = String(res.status || '').toLowerCase();
                          const isRunning = ['running', 'available', 'active'].includes(lowerStatus);
                          const isStopped = ['stopped', 'inactive'].includes(lowerStatus);
                          const isTransitional = [
                            'pending',
                            'stopping',
                            'rebooting',
                            'starting',
                            'modifying',
                          ].includes(lowerStatus);

                          return (
                            <tr
                              key={`${res.service}:${res.region}:${res.id}`}
                              onClick={() => onInspectResource?.(res)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onInspectResource?.(res);
                                }
                              }}
                              tabIndex={0}
                              className="cursor-pointer transition hover:bg-black/[0.03]"
                            >
                              <td className="px-3.5 py-2.5">
                                <div className="flex items-center gap-1.5 font-medium text-zinc-100">
                                  <span className="max-w-[180px] truncate">{res.name}</span>
                                  <PanelRightOpen className="h-3 w-3 shrink-0 text-zinc-500" aria-hidden="true" />
                                </div>
                                <div className="font-mono text-[11px] text-zinc-400">{res.type}</div>
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-zinc-300">
                                {res.serviceName || res.service.toUpperCase()}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <span className="inline-flex items-center gap-1.5 text-xs capitalize text-zinc-200">
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      isRunning
                                        ? 'bg-emerald-400'
                                        : isStopped
                                          ? 'bg-zinc-500'
                                          : isTransitional
                                            ? 'bg-amber-400'
                                            : 'bg-rose-400'
                                    }`}
                                  />
                                  {res.status}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-zinc-400">{res.region}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono text-zinc-200 tabular-nums">
                                ${Number(res.estimatedMonthlyUsd || 0).toFixed(2)}
                              </td>
                              <td
                                className="px-3.5 py-2.5 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1">
                                  {res.service === 'ec2' && onOpenActionModal && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isTransitional || lowerStatus === 'running'}
                                        onClick={() => onOpenActionModal(res, 'start')}
                                        title="Start EC2 Instance"
                                        aria-label={`Start ${res.name}`}
                                        className="rounded border border-[var(--cp-border-strong)] p-1 text-zinc-300 transition hover:border-emerald-500/50 hover:text-emerald-400 disabled:opacity-30"
                                      >
                                        <Play className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isTransitional || lowerStatus === 'stopped'}
                                        onClick={() => onOpenActionModal(res, 'stop')}
                                        title="Stop EC2 Instance"
                                        aria-label={`Stop ${res.name}`}
                                        className="rounded border border-[var(--cp-border-strong)] p-1 text-zinc-300 transition hover:border-rose-500/50 hover:text-rose-400 disabled:opacity-30"
                                      >
                                        <Square className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isTransitional || lowerStatus !== 'running'}
                                        onClick={() => onOpenActionModal(res, 'reboot')}
                                        title="Reboot EC2 Instance"
                                        aria-label={`Reboot ${res.name}`}
                                        className="rounded border border-[var(--cp-border-strong)] p-1 text-zinc-300 transition hover:border-[#0B9E84]/50 hover:text-[#087A66] disabled:opacity-30"
                                      >
                                        <RotateCw className="h-3 w-3" />
                                      </button>
                                    </>
                                  )}
                                  {onReassignProduct && (
                                    <select
                                      value={res.product || 'Extras'}
                                      onChange={(e) => onReassignProduct(res, e.target.value)}
                                      aria-label={`Reassign product for ${res.name}`}
                                      className="rounded border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-1.5 py-1 font-mono text-[11px] text-zinc-300 outline-none hover:border-zinc-500"
                                    >
                                      {ASSIGNABLE_PRODUCTS.map((prod) => (
                                        <option key={prod} value={prod}>
                                          {PRODUCT_THEME[prod]?.label || prod}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {activeProductResources.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllResources((v) => !v)}
                      className="flex w-full items-center justify-center gap-1 border-t border-[var(--cp-border)] py-2.5 text-xs font-medium text-zinc-400 transition hover:bg-black/[0.03] hover:text-zinc-200"
                    >
                      {showAllResources ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          <span>Show fewer</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          <span>Show all {activeProductResources.length} resources</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

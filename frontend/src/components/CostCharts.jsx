import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { BarChart3, TrendingUp, ChevronDown, ChevronUp, Sparkles, Server, Activity, Layers } from 'lucide-react';
import { PRODUCT_ORDER, PRODUCT_THEME } from './ProductPortfolioCards.jsx';

const SERVICE_COLORS = ['#FF9900', '#06B6D4', '#10B981', '#8B5CF6', '#EC4899', '#3B82F6'];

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

function formatSignedUsd(value) {
  const num = Number(value || 0);
  return num < 0 ? `-$${Math.abs(num).toFixed(2)}` : `$${num.toFixed(2)}`;
}

function DailySpendTooltip({ active, payload, label, chartMode }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  const entries = Object.entries(row?.services || {}).sort((a, b) => b[1] - a[1]);
  const productEntries = PRODUCT_ORDER.filter((p) => row?.[p] !== undefined).map((p) => [p, Number(row[p] || 0)]);

  if (chartMode === 'forecast') {
    return (
      <div className="rounded-xl border border-zinc-700/80 bg-[#09090B]/95 p-3 text-xs text-zinc-100 shadow-2xl">
        <div className="mb-1.5 flex items-center justify-between gap-4 border-b border-zinc-800 pb-1.5">
          <span className="font-mono font-semibold text-zinc-200">{row?.date || label}</span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
            {row?.isFuture ? 'Predicted' : 'Actual'}
          </span>
        </div>
        {row?.actualCumulative !== null && row?.actualCumulative !== undefined && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-zinc-400">Actual MTD:</span>
            <span className="font-mono font-bold text-[#FF9900]">
              {formatSignedUsd(row.actualCumulative)}
            </span>
          </div>
        )}
        {row?.predictedCumulative !== null && row?.predictedCumulative !== undefined && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-zinc-400">Projected Trajectory:</span>
            <span className="font-mono font-bold text-cyan-400">
              {formatSignedUsd(row.predictedCumulative)}
            </span>
          </div>
        )}
        {Array.isArray(row?.predictedRange) && row?.isFuture && (
          <div className="mt-1 flex items-center justify-between gap-4 text-[11px] text-zinc-400">
            <span>Confidence Band:</span>
            <span className="font-mono">
              ${row.predictedRange[0].toFixed(0)} – ${row.predictedRange[1].toFixed(0)}
            </span>
          </div>
        )}
      </div>
    );
  }

  const entriesAlt = Object.entries(row?.services || {}).sort((a, b) => b[1] - a[1]);
  return (
    <div className="rounded-xl border border-zinc-700/80 bg-[#09090B]/95 p-3 text-xs text-zinc-100 shadow-2xl">
      <div className="mb-2 flex items-center justify-between gap-4 border-b border-zinc-800 pb-1.5">
        <span className="font-mono font-semibold text-zinc-200">{row?.date || label}</span>
        <span className="font-mono font-bold text-[#FF9900]">
          {chartMode === 'cumulative'
            ? `MTD ${formatSignedUsd(row?.cumulativeTotal)}`
            : formatSignedUsd(row?.total)}
        </span>
      </div>
      {chartMode === 'cumulative' && (
        <div className="mb-1.5 flex items-center justify-between gap-4 text-zinc-400">
          <span>Day Spend</span>
          <span className="font-mono text-zinc-200">{formatSignedUsd(row?.total)}</span>
        </div>
      )}
      {productEntries.length > 0 && row?._byProduct ? (
        <div className="space-y-1">
          {productEntries.map(([prodName, amt]) => (
            <div key={prodName} className="flex items-center justify-between gap-4 text-zinc-300">
              <span className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: PRODUCT_THEME[prodName]?.hex || '#FF9900' }}
                />
                <span>{PRODUCT_THEME[prodName]?.label || prodName}</span>
              </span>
              <span className="font-mono tabular-nums text-zinc-100">{formatSignedUsd(amt)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-1">
          {entriesAlt.slice(0, 5).map(([svc, amt]) => (
            <div key={svc} className="flex items-center justify-between gap-4 text-zinc-300">
              <span className="truncate">{svc}</span>
              <span className="font-mono tabular-nums text-zinc-100">{formatSignedUsd(amt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function CostCharts({
  costs,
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
  const [chartMode, setChartMode] = useState('daily'); // 'daily' | 'cumulative' | 'forecast'
  const [stackDimension, setStackDimension] = useState('product'); // 'product' | 'service'
  const [rangeWindow, setRangeWindow] = useState('30d'); // '7d' | '14d' | '30d'
  const [showAllServices, setShowAllServices] = useState(false);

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
        estimatedMonthlyUsd: Number(s.estimatedMonthlyUsd || 0),
      }));
    }
    return costs?.serviceBreakdown || [];
  }, [selectedProdBucket, costs?.serviceBreakdown]);
  const positiveBreakdown = useMemo(
    () => serviceBreakdown.filter((item) => item.cost > 0),
    [serviceBreakdown]
  );
  const positiveTotal = useMemo(
    () => positiveBreakdown.reduce((sum, item) => sum + item.cost, 0),
    [positiveBreakdown]
  );

  const dailySpendAll =
    productSummary?.dailyProductSpend?.length > 0
      ? productSummary.dailyProductSpend
      : costs?.dailyProductSpend?.length > 0
        ? costs.dailyProductSpend
        : costs?.dailySpend || [];

  const dailySpend = useMemo(() => {
    const sliced =
      rangeWindow === '7d'
        ? dailySpendAll.slice(-7)
        : rangeWindow === '14d'
          ? dailySpendAll.slice(-14)
          : dailySpendAll;
    if (selectedProduct === 'all') return sliced;
    return sliced.map((d) => ({
      ...d,
      total: Number((d[selectedProduct] !== undefined ? d[selectedProduct] : d.total) || 0),
    }));
  }, [dailySpendAll, rangeWindow, selectedProduct]);

  const dailyAverage = useMemo(() => {
    if (dailySpend.length === 0) return costs?.dailyAverage || 0;
    const sum = dailySpend.reduce((acc, d) => acc + Number(d.total || 0), 0);
    return Number((sum / dailySpend.length).toFixed(2));
  }, [dailySpend, costs?.dailyAverage]);

  const pluginCounts = useMemo(() => {
    const counts = {};
    for (const r of resources) {
      counts[r.service] = (counts[r.service] || 0) + 1;
    }
    return counts;
  }, [resources]);

  const fleetAnalyticsData = useMemo(() => {
    const map = {
      ec2: { service: 'EC2', active: 0, stopped: 0, monthlyEst: 0 },
      ecs: { service: 'ECS', active: 0, stopped: 0, monthlyEst: 0 },
      rds: { service: 'RDS', active: 0, stopped: 0, monthlyEst: 0 },
      s3: { service: 'S3', active: 0, stopped: 0, monthlyEst: 0 },
      elb: { service: 'ELB', active: 0, stopped: 0, monthlyEst: 0 },
      lambda: { service: 'Lambda', active: 0, stopped: 0, monthlyEst: 0 },
      elasticache: { service: 'ElastiCache', active: 0, stopped: 0, monthlyEst: 0 },
      ebs: { service: 'EBS', active: 0, stopped: 0, monthlyEst: 0 },
    };
    for (const r of resources) {
      if (!map[r.service]) continue;
      const st = String(r.status || '').toLowerCase();
      if (['running', 'available', 'active'].includes(st)) {
        map[r.service].active += 1;
      } else {
        map[r.service].stopped += 1;
      }
      map[r.service].monthlyEst = Number(
        (map[r.service].monthlyEst + Number(r.estimatedMonthlyUsd || 0)).toFixed(2)
      );
    }
    return Object.values(map).filter(
      (m) => ['EC2', 'ECS', 'RDS', 'S3', 'Lambda'].includes(m.service) || m.active + m.stopped > 0
    );
  }, [resources]);

  const serviceDayLookup = useMemo(() => {
    const m = new Map();
    for (const d of costs?.dailySpend || []) {
      m.set(d.date, d.services || {});
    }
    return m;
  }, [costs?.dailySpend]);

  const { barKeys, barColors, chartData } = useMemo(() => {
    if (stackDimension === 'product') {
      const keys = selectedProduct !== 'all' ? [selectedProduct] : PRODUCT_ORDER;
      const colors = keys.map((k) => PRODUCT_THEME[k]?.hex || '#FF9900');
      let runningCumulative = 0;
      const rows = dailySpend.map((day) => {
        runningCumulative = Number((runningCumulative + Number(day.total || 0)).toFixed(2));
        return {
          ...day,
          _byProduct: true,
          services: day.services || serviceDayLookup.get(day.date) || {},
          cumulativeTotal: runningCumulative,
        };
      });
      return { barKeys: keys, barColors: colors, chartData: rows };
    }

    const baseServices = costs?.serviceBreakdown || [];
    const topServices = baseServices.slice(0, 4).map((s) => s.service);
    const hasOther = baseServices.length > 4;
    const keys = hasOther ? [...topServices, 'Other'] : topServices;
    const colors = keys.map((_, idx) => SERVICE_COLORS[idx % SERVICE_COLORS.length]);

    let runningCumulative = 0;
    const rows = dailySpend.map((day) => {
      const svcMap = day.services || serviceDayLookup.get(day.date) || {};
      runningCumulative = Number((runningCumulative + Number(day.total || 0)).toFixed(2));
      const flat = { ...day, _byProduct: false, services: svcMap, cumulativeTotal: runningCumulative };
      let otherSum = 0;
      for (const [svc, amt] of Object.entries(svcMap)) {
        if (topServices.includes(svc)) {
          flat[svc] = amt;
        } else {
          otherSum += amt;
        }
      }
      if (hasOther) {
        flat.Other = Number(otherSum.toFixed(2));
      }
      return flat;
    });

    return { barKeys: keys, barColors: colors, chartData: rows };
  }, [dailySpend, stackDimension, selectedProduct, costs?.serviceBreakdown, serviceDayLookup]);

  const forecastSeries = insights?.forecastSeries || [];
  const anomalies = insights?.anomalies || [];
  const burnPattern = insights?.burnPattern || { weekdayAvg: 0, weekendAvg: 0 };

  const displayedServices = showAllServices ? serviceBreakdown : serviceBreakdown.slice(0, 6);
  const daysElapsed = Math.max(1, costs?.daysElapsed || dailySpendAll.length || 1);
  const daysInMonth = costs?.daysInMonth || 30;

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left (~66%): Daily Spend, Cumulative & AI Forecast Trajectory */}
        <div className="cp-card rounded-2xl p-5 lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                {chartMode === 'forecast'
                  ? 'Actual MTD vs. Future Predicted Trajectory'
                  : chartMode === 'cumulative'
                    ? `Cumulative Spend Trajectory (${selectedProduct === 'all' ? 'All Products' : (PRODUCT_THEME[selectedProduct]?.label || selectedProduct)})`
                    : stackDimension === 'product'
                      ? `Daily Spend by Product (${selectedProduct === 'all' ? 'LEADX · VOIZ · KOLLECT · EXTRAS' : (PRODUCT_THEME[selectedProduct]?.label || selectedProduct)})`
                      : 'Daily Spend & Service Trend'}
              </h2>
              <p className="text-xs text-zinc-400">
                {chartMode === 'forecast' ? (
                  <>
                    Solid orange = actual spend · Dashed cyan = projected EOM trajectory with confidence band
                  </>
                ) : (
                  <>
                    {dailySpend[0]?.date || costs?.periodStart} to{' '}
                    {dailySpend[dailySpend.length - 1]?.date || costs?.periodEnd} · Avg{' '}
                    <span className="font-mono font-medium text-[#FF9900]">
                      {formatSignedUsd(dailyAverage)}/day
                    </span>
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {chartMode === 'daily' && (
                <div className="cp-subcard inline-flex items-center rounded-lg p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setStackDimension('product')}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                      stackDimension === 'product'
                        ? 'bg-[#252F3E] text-[#FF9900]'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <Layers className="h-3 w-3" />
                    <span>By Product</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStackDimension('service')}
                    className={`rounded-md px-2 py-1 font-medium transition ${
                      stackDimension === 'service'
                        ? 'bg-[#252F3E] text-[#FF9900]'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <span>By Service</span>
                  </button>
                </div>
              )}

              {chartMode !== 'forecast' && (
                <div className="cp-subcard inline-flex items-center rounded-lg p-0.5 text-[11px]">
                  {[
                    { id: '7d', label: '7D' },
                    { id: '14d', label: '14D' },
                    { id: '30d', label: 'MTD' },
                  ].map((rng) => (
                    <button
                      key={rng.id}
                      type="button"
                      onClick={() => setRangeWindow(rng.id)}
                      className={`rounded-md px-2 py-1 font-mono font-medium transition ${
                        rangeWindow === rng.id
                          ? 'bg-[#252F3E] text-[#FF9900]'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {rng.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="cp-subcard inline-flex items-center rounded-lg p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setChartMode('daily')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                    chartMode === 'daily'
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <BarChart3 className="h-3 w-3" />
                  <span>Daily</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('cumulative')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                    chartMode === 'cumulative'
                      ? 'bg-zinc-800 text-[#FF9900]'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <TrendingUp className="h-3 w-3" />
                  <span>Cumulative</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('forecast')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                    chartMode === 'forecast'
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>AI Forecast</span>
                </button>
              </div>

              {onToggleExcludeCredits && (
                <div className="cp-subcard inline-flex items-center rounded-lg p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onToggleExcludeCredits(true)}
                    className={`rounded-md px-2 py-1 font-medium transition ${
                      excludeCredits
                        ? 'bg-[#FF9900] font-semibold text-[#252F3E]'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    Excl. Credits
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleExcludeCredits(false)}
                    className={`rounded-md px-2 py-1 font-medium transition ${
                      !excludeCredits
                        ? 'bg-cyan-600 text-white'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    Net Total
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="h-[290px] w-full">
            {chartMode === 'forecast' ? (
              forecastSeries.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={forecastSeries} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="actualOrangeGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#FF9900" stopOpacity={0.38} />
                        <stop offset="95%" stopColor="#FF9900" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      axisLine={{ stroke: '#27272A' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip content={<DailySpendTooltip chartMode="forecast" />} />
                    <Area
                      type="monotone"
                      dataKey="predictedRange"
                      stroke="none"
                      fill="#06B6D4"
                      fillOpacity={0.14}
                      connectNulls
                    />
                    <Area
                      type="monotone"
                      dataKey="actualCumulative"
                      stroke="#FF9900"
                      strokeWidth={2.5}
                      fill="url(#actualOrangeGrad)"
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="predictedCumulative"
                      stroke="#06B6D4"
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                      dot={false}
                      connectNulls
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                  Loading forecast projection...
                </div>
              )
            ) : chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'cumulative' ? (
                  <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="awsOrangeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#FF9900" stopOpacity={0.42} />
                        <stop offset="95%" stopColor="#252F3E" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      axisLine={{ stroke: '#27272A' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip content={<DailySpendTooltip chartMode="cumulative" />} />
                    <Area
                      type="monotone"
                      dataKey="cumulativeTotal"
                      stroke="#FF9900"
                      strokeWidth={2.5}
                      fill="url(#awsOrangeAreaGrad)"
                    />
                  </ComposedChart>
                ) : (
                  <BarChart
                    data={chartData}
                    stackOffset="sign"
                    margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      axisLine={{ stroke: '#27272A' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip
                      content={<DailySpendTooltip chartMode="daily" />}
                      cursor={{ fill: 'rgba(255, 153, 0, 0.08)' }}
                    />
                    {dailyAverage > 0 && (
                      <ReferenceLine
                        y={dailyAverage}
                        stroke="#FF9900"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                      />
                    )}
                    {barKeys.map((key, idx) => (
                      <Bar
                        key={key}
                        name={PRODUCT_THEME[key]?.label || key}
                        dataKey={key}
                        stackId="spend"
                        fill={barColors[idx % barColors.length]}
                        radius={idx === barKeys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                      />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                No daily cost data available for this period.
              </div>
            )}
          </div>
        </div>

        {/* Right (~33%): Active Services Under Selected Product or Org */}
        <div className="cp-card rounded-2xl p-5 lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                {selectedProduct !== 'all'
                  ? `Services Under ${selectedProduct}`
                  : 'Active Services Breakdown'}
              </h2>
              <p className="text-xs text-zinc-400">
                {serviceBreakdown.length} services · Click to filter inventory
              </p>
            </div>
            <div className="flex items-center gap-2">
              {selectedProduct !== 'all' && onSelectProduct && (
                <button
                  type="button"
                  onClick={() => onSelectProduct('all')}
                  className="text-xs font-medium text-cyan-400 hover:underline"
                >
                  All Products
                </button>
              )}
              {activeServiceFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => onSelectServiceFilter('all')}
                  className="text-xs font-medium text-[#FF9900] hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="mb-3 flex items-center gap-3">
            <div className="relative h-28 w-28 shrink-0">
              {positiveBreakdown.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={positiveBreakdown}
                        dataKey="cost"
                        nameKey="service"
                        innerRadius={32}
                        outerRadius={50}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {positiveBreakdown.map((entry, idx) => (
                          <Cell
                            key={entry.service}
                            fill={SERVICE_COLORS[idx % SERVICE_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value) => [`$${Number(value).toFixed(2)}`, 'MTD Spend']}
                        contentStyle={{
                          backgroundColor: '#09090B',
                          borderColor: '#27272A',
                          borderRadius: '0.75rem',
                          fontSize: '11px',
                          color: '#f4f4f5',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-xs font-bold text-white tabular-nums">
                      ${positiveTotal.toFixed(0)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex h-full items-center justify-center text-[11px] text-zinc-500">
                  No data
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1 text-xs">
              <div className="text-[11px] font-medium text-zinc-400">Monthly Run-Rate</div>
              <div className="font-mono text-base font-bold text-[#FF9900] tabular-nums">
                ${((positiveTotal / daysElapsed) * daysInMonth).toFixed(2)}/mo
              </div>
              <div className="text-[11px] text-zinc-400">
                Across {serviceBreakdown.length} AWS services
              </div>
            </div>
          </div>

          <div className={`space-y-1.5 ${showAllServices ? 'max-h-[215px] overflow-y-auto pr-1' : ''}`}>
            {displayedServices.map((item, idx) => {
              const pluginId = item.serviceId || mapAwsServiceToPluginId(item.service);
              const isSelected = pluginId && activeServiceFilter === pluginId;
              const isCredit = item.cost < 0;
              const color = isCredit ? '#10B981' : SERVICE_COLORS[idx % SERVICE_COLORS.length];
              const resCount = item.instanceCount ?? (pluginId ? pluginCounts[pluginId] : null);
              const runRate = ((item.cost / daysElapsed) * daysInMonth).toFixed(0);

              return (
                <button
                  key={item.service}
                  type="button"
                  disabled={!pluginId}
                  onClick={() => {
                    if (!pluginId) return;
                    onSelectServiceFilter(isSelected ? 'all' : pluginId);
                  }}
                  className={`w-full rounded-xl border px-3 py-1.5 text-left transition ${
                    isSelected
                      ? 'border-[#FF9900]/70 bg-[#FF9900]/10'
                      : 'cp-subcard hover:border-zinc-600'
                  } ${!pluginId ? 'cursor-default' : 'cursor-pointer'}`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 truncate font-medium text-zinc-200">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="truncate">{item.service}</span>
                      {resCount !== null && (
                        <span className="rounded bg-zinc-800/90 px-1 py-0.5 font-mono text-[9px] text-zinc-400">
                          {resCount}
                        </span>
                      )}
                    </span>
                    <span
                      className={`ml-2 font-mono tabular-nums ${
                        isCredit ? 'text-emerald-400' : 'text-zinc-100'
                      }`}
                    >
                      {formatSignedUsd(item.cost)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(2, item.sharePercent))}%`,
                          backgroundColor: color,
                        }}
                      />
                    </div>
                    <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                      {item.sharePercent}% · ~${runRate}/mo
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {serviceBreakdown.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllServices((v) => !v)}
              className="cp-subcard mt-2 flex w-full items-center justify-center gap-1 rounded-lg py-1 text-[11px] font-medium text-zinc-400 transition hover:border-[#FF9900]/50 hover:text-zinc-100"
            >
              {showAllServices ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>Show top 6 services</span>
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

      {/* Sub-Row Analytics: Fleet Capacity/Run-Rate & Burn Velocity / Anomaly Radar */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="cp-card rounded-2xl p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[#FF9900]" />
              <div>
                <h3 className="text-sm font-semibold text-white">Fleet State &amp; Est. Monthly Run-Rate</h3>
                <p className="text-xs text-zinc-400">Active vs. stopped resources by service plugin</p>
              </div>
            </div>
          </div>
          <div className="h-[180px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fleetAnalyticsData} layout="vertical" margin={{ top: 4, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272A" horizontal={false} />
                <XAxis type="number" tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  dataKey="service"
                  type="category"
                  tick={{ fill: '#e4e4e7', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#09090B',
                    borderColor: '#27272A',
                    borderRadius: '0.75rem',
                    fontSize: '11px',
                    color: '#f4f4f5',
                  }}
                />
                <Bar dataKey="active" name="Active / Running" stackId="fleet" fill="#10B981" radius={[0, 0, 0, 0]} />
                <Bar dataKey="stopped" name="Stopped / Inactive" stackId="fleet" fill="#52525B" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="cp-card rounded-2xl p-5 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-cyan-400" />
              <div>
                <h3 className="text-sm font-semibold text-white">Spend Velocity &amp; Anomaly Radar</h3>
                <p className="text-xs text-zinc-400">Weekday vs. weekend burn &amp; Z-score spike watch</p>
              </div>
            </div>
            <span className="rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
              {anomalies.length} spike{anomalies.length === 1 ? '' : 's'} flagged
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="cp-subcard rounded-xl p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">Weekday Avg Burn</div>
              <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                ${Number(burnPattern.weekdayAvg || 0).toFixed(2)}/d
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">Mon–Fri active workload baseline</div>
            </div>
            <div className="cp-subcard rounded-xl p-3">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">Weekend Avg Burn</div>
              <div className="mt-1 font-mono text-lg font-bold text-cyan-400 tabular-nums">
                ${Number(burnPattern.weekendAvg || 0).toFixed(2)}/d
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">Sat–Sun baseline comparison</div>
            </div>
          </div>

          <div className="mt-3 space-y-1.5">
            {anomalies.length === 0 ? (
              <div className="cp-subcard rounded-xl px-3 py-2.5 text-xs text-zinc-400">
                No significant daily spend spikes above rolling baseline detected this month.
              </div>
            ) : (
              anomalies.slice(0, 2).map((a) => (
                <div
                  key={a.date}
                  className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-mono font-semibold text-rose-300">{a.date}</span>
                    <span className="ml-2 text-zinc-300">+{a.pctAbove}% ({a.topService})</span>
                  </div>
                  <span className="ml-2 shrink-0 font-mono font-semibold text-rose-300">
                    ${a.amount.toFixed(2)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

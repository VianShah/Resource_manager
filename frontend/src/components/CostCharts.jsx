import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

const SERVICE_COLORS = ['#6366f1', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

function mapAwsServiceToPluginId(awsServiceName = '') {
  const lower = awsServiceName.toLowerCase();
  if (lower.includes('ec2')) return 'ec2';
  if (lower.includes('s3')) return 's3';
  if (lower.includes('rds')) return 'rds';
  if (lower.includes('lambda')) return 'lambda';
  return null;
}

function DailySpendTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  const entries = Object.entries(row?.services || {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-950/95 p-3 text-xs shadow-2xl">
      <div className="mb-2 flex items-center justify-between gap-4 border-b border-slate-800 pb-1.5">
        <span className="font-mono font-semibold text-slate-200">{row?.date || label}</span>
        <span className="font-mono font-bold text-cyan-300">${Number(row?.total || 0).toFixed(2)}</span>
      </div>
      <div className="space-y-1">
        {entries.slice(0, 5).map(([svc, amt]) => (
          <div key={svc} className="flex items-center justify-between gap-4 text-slate-300">
            <span className="truncate">{svc}</span>
            <span className="font-mono tabular-nums text-slate-100">${Number(amt).toFixed(2)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CostCharts({ costs, activeServiceFilter, onSelectServiceFilter }) {
  const serviceBreakdown = costs?.serviceBreakdown || [];
  const dailySpend = costs?.dailySpend || [];
  const dailyAverage = costs?.dailyAverage || 0;

  // Flatten top 4 services + Other into stacked bar chart rows
  const { barKeys, chartData } = useMemo(() => {
    const topServices = serviceBreakdown.slice(0, 4).map((s) => s.service);
    const hasOther = serviceBreakdown.length > 4;
    const keys = hasOther ? [...topServices, 'Other'] : topServices;

    const rows = dailySpend.map((day) => {
      const flat = { ...day };
      let otherSum = 0;
      for (const [svc, amt] of Object.entries(day.services || {})) {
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

    return { barKeys: keys, chartData: rows };
  }, [dailySpend, serviceBreakdown]);

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Daily Spend Bar Chart */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 lg:col-span-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Daily Spend Breakdown (MTD)</h2>
            <p className="text-xs text-slate-400">
              {costs?.periodStart} to {costs?.periodEnd} · Dashed line shows daily average ($
              {dailyAverage.toFixed(2)})
            </p>
          </div>
          <span className="rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-slate-300">
            Unblended USD
          </span>
        </div>

        <div className="h-[270px] w-full">
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  axisLine={{ stroke: '#1e293b' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `$${v}`}
                />
                <Tooltip content={<DailySpendTooltip />} cursor={{ fill: 'rgba(99, 102, 241, 0.08)' }} />
                {dailyAverage > 0 && (
                  <ReferenceLine
                    y={dailyAverage}
                    stroke="#22d3ee"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                  />
                )}
                {barKeys.map((key, idx) => (
                  <Bar
                    key={key}
                    dataKey={key}
                    stackId="spend"
                    fill={SERVICE_COLORS[idx % SERVICE_COLORS.length]}
                    radius={idx === barKeys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              No daily cost data available for this period.
            </div>
          )}
        </div>
      </div>

      {/* Service-Level Cost Breakdown */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 lg:col-span-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Service Cost Breakdown</h2>
            <p className="text-xs text-slate-400">Click a service to filter inventory below</p>
          </div>
          {activeServiceFilter !== 'all' && (
            <button
              type="button"
              onClick={() => onSelectServiceFilter('all')}
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              Reset Filter
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
          <div className="h-[210px] sm:col-span-5">
            {serviceBreakdown.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={serviceBreakdown}
                    dataKey="cost"
                    nameKey="service"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {serviceBreakdown.map((entry, idx) => (
                      <Cell
                        key={entry.service}
                        fill={SERVICE_COLORS[idx % SERVICE_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value) => [`$${Number(value).toFixed(2)}`, 'MTD Spend']}
                    contentStyle={{
                      backgroundColor: '#020617',
                      borderColor: '#334155',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                      color: '#f1f5f9',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                No spend data
              </div>
            )}
          </div>

          <div className="space-y-2 sm:col-span-7">
            {serviceBreakdown.slice(0, 6).map((item, idx) => {
              const pluginId = mapAwsServiceToPluginId(item.service);
              const isSelected = pluginId && activeServiceFilter === pluginId;
              const color = SERVICE_COLORS[idx % SERVICE_COLORS.length];

              return (
                <button
                  key={item.service}
                  type="button"
                  disabled={!pluginId}
                  onClick={() => {
                    if (!pluginId) return;
                    onSelectServiceFilter(isSelected ? 'all' : pluginId);
                  }}
                  className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                    isSelected
                      ? 'border-indigo-500/60 bg-indigo-500/10'
                      : 'border-slate-800/80 bg-slate-950/50 hover:border-slate-700'
                  } ${!pluginId ? 'cursor-default' : 'cursor-pointer'}`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 truncate font-medium text-slate-200">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="truncate">{item.service}</span>
                    </span>
                    <span className="ml-2 font-mono text-slate-100 tabular-nums">
                      ${item.cost.toFixed(2)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(2, item.sharePercent))}%`,
                          backgroundColor: color,
                        }}
                      />
                    </div>
                    <span className="w-10 text-right font-mono text-[10px] text-slate-400 tabular-nums">
                      {item.sharePercent}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

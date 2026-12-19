import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fetchAwsDrill } from '../api/client.js';

const usd = (n) => `$${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const isoDay = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * Consumption of one AWS service or one resource, by day or by hour.
 * Shows highest and lowest use, the model/usage-type split and, if AWS has them, project/repository tags.
 */
export default function ConsumptionPanel({ service, serviceName = '', resource = null }) {
  const [granularity, setGranularity] = useState('DAILY');
  const [days, setDays] = useState(14);
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const maxDays = granularity === 'HOURLY' || resource ? 14 : 90;
  const span = Math.min(days, maxDays);

  useEffect(() => {
    let live = true;
    setState({ loading: true, data: null, error: null });
    // The last complete UTC day: AWS posts today's cost late.
    fetchAwsDrill({
      service,
      serviceName,
      resourceId: resource?.id || '',
      resourceName: resource?.name || '',
      granularity,
      from: isoDay(-span),
      to: isoDay(-1),
    })
      .then((data) => live && setState({ loading: false, data, error: null }))
      .catch((error) => live && setState({ loading: false, data: null, error }));
    return () => {
      live = false;
    };
  }, [service, serviceName, resource?.id, resource?.name, granularity, span]);

  const { data } = state;
  const chart = useMemo(
    () =>
      (data?.points || []).map((p) => ({
        label: granularity === 'HOURLY' ? `${p.istDay.slice(5)} ${String(p.istHour).padStart(2, '0')}h` : p.istDay.slice(5),
        usd: p.usd,
      })),
    [data, granularity]
  );
  const hourBars = (data?.summary?.byHour || []).map((h) => ({ label: `${String(h.hourIst).padStart(2, '0')}h`, usd: h.avgUsd }));

  return (
    <div className="cp-subcard space-y-3 rounded-lg p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Consumption</span>
        <select value={granularity} onChange={(e) => setGranularity(e.target.value)} className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-zinc-200" aria-label="Day or hour view">
          <option value="DAILY">By day</option>
          <option value="HOURLY">By hour (IST)</option>
        </select>
        <select value={span} onChange={(e) => setDays(Number(e.target.value))} className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-zinc-200" aria-label="Range in days">
          {[2, 7, 14, 30, 60, 90].filter((d) => d <= maxDays).map((d) => (
            <option key={d} value={d}>Last {d} days</option>
          ))}
        </select>
        <span className="text-[11px] text-zinc-500">Today excluded: AWS posts it late. Days are UTC, hours are IST.</span>
      </div>

      {state.loading && <div className="py-4 text-zinc-400">Loading from AWS…</div>}
      {state.error && <div className="rounded border border-rose-500/30 bg-rose-500/10 p-2 text-rose-300">{state.error.message}</div>}

      {data && (
        <>
          {data.summary?.peak ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded border border-zinc-800 p-2"><div className="text-zinc-400">Highest</div><div className="font-mono text-zinc-100">{usd(data.summary.peak.usd)}</div><div className="text-[11px] text-zinc-400">{data.summary.peak.at}</div></div>
              <div className="rounded border border-zinc-800 p-2"><div className="text-zinc-400">Lowest (non-zero)</div><div className="font-mono text-zinc-100">{data.summary.low ? usd(data.summary.low.usd) : 'n/a'}</div><div className="text-[11px] text-zinc-400">{data.summary.low?.at || ''}</div></div>
              <div className="rounded border border-zinc-800 p-2"><div className="text-zinc-400">Zero-cost {granularity === 'HOURLY' ? 'hours' : 'days'}</div><div className="font-mono text-zinc-100">{data.summary.zeroBuckets}</div></div>
            </div>
          ) : (
            <div className="text-zinc-400">No cost points returned.</div>
          )}

          {chart.length > 0 && (
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#a1a1aa' }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 10, fill: '#a1a1aa' }} width={44} tickFormatter={(v) => `$${v}`} />
                  <Tooltip formatter={(v) => usd(v)} contentStyle={{ background: '#111114', border: '1px solid #3f3f46', fontSize: 11 }} />
                  <Bar dataKey="usd" name="Cost" fill="#FF9900" radius={[2, 2, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {granularity === 'HOURLY' && hourBars.length > 0 && (
            <div>
              <div className="mb-1 text-zinc-400">Average by hour of day (IST)</div>
              <div className="h-28">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hourBars} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                    <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#a1a1aa' }} interval={2} />
                    <YAxis tick={{ fontSize: 10, fill: '#a1a1aa' }} width={44} tickFormatter={(v) => `$${v}`} />
                    <Tooltip formatter={(v) => usd(v)} contentStyle={{ background: '#111114', border: '1px solid #3f3f46', fontSize: 11 }} />
                    <Bar dataKey="usd" fill="#38bdf8" radius={[2, 2, 0, 0]} maxBarSize={14} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {data.summary?.byWeekday?.length > 0 && (
            <div className="text-zinc-300">
              <span className="text-zinc-400">By weekday (avg): </span>
              {data.summary.byWeekday.map((w) => `${w.weekday} ${usd(w.avgUsd)}`).join(' · ')}
            </div>
          )}

          {data.parts?.length > 0 && (
            <div>
              <div className="mb-1 text-zinc-400">{service === 'bedrock' ? 'By model / usage type' : 'By usage type'}</div>
              <ul className="space-y-0.5">
                {data.parts.map((p) => (
                  <li key={p.usageType} className="flex justify-between gap-2 font-mono"><span className="truncate text-zinc-300" title={p.usageType}>{p.usageType}</span><span className="text-zinc-100">{usd(p.usd)}</span></li>
                ))}
              </ul>
            </div>
          )}

          {data.tags?.map((t) => (
            <div key={t.key}>
              <div className="mb-1 text-zinc-400">By tag “{t.key}” (project / repository)</div>
              <ul className="space-y-0.5">
                {t.values.map((v) => (
                  <li key={v.value} className="flex justify-between gap-2 font-mono"><span className="truncate text-zinc-300">{v.value}</span><span className="text-zinc-100">{usd(v.usd)}</span></li>
                ))}
              </ul>
            </div>
          ))}

          {data.notes?.map((n, i) => (
            <div key={i} className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-amber-300">{n}</div>
          ))}
        </>
      )}
    </div>
  );
}

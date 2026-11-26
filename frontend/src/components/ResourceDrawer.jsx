import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ExternalLink,
  Copy,
  Check,
  Play,
  Square,
  RotateCw,
  Tag,
  Cpu,
  Activity,
  DollarSign,
} from 'lucide-react';
import { StatusBadge, formatUptime } from './ResourceTable.jsx';
import { PRODUCT_ORDER, PRODUCT_THEME, ProductBadge } from './ProductPortfolioCards.jsx';

function buildAwsConsoleUrl(resource) {
  if (!resource) return null;
  const r = encodeURIComponent(resource.region || 'us-east-1');
  const id = encodeURIComponent(resource.id);
  switch (resource.service) {
    case 'ec2':
      return `https://${r}.console.aws.amazon.com/ec2/home?region=${r}#InstanceDetails:instanceId=${id}`;
    case 's3':
      return `https://s3.console.aws.amazon.com/s3/buckets/${id}?region=${r}`;
    case 'rds':
      return `https://${r}.console.aws.amazon.com/rds/home?region=${r}#database:id=${id};is-cluster=false`;
    case 'lambda':
      return `https://${r}.console.aws.amazon.com/lambda/home?region=${r}#/functions/${id}`;
    case 'nat':
      return `https://${r}.console.aws.amazon.com/vpc/home?region=${r}#NatGatewayDetails:natGatewayId=${id}`;
    case 'ecs':
      return `https://${r}.console.aws.amazon.com/ecs/v2/clusters?region=${r}`;
    case 'elb':
      return `https://${r}.console.aws.amazon.com/ec2/home?region=${r}#LoadBalancers:`;
    default:
      return null;
  }
}

export default function ResourceDrawer({
  resource,
  demoMode,
  events = [],
  onClose,
  onOpenActionModal,
  onReassignProduct,
}) {
  const [copiedKey, setCopiedKey] = useState(null);

  useEffect(() => {
    if (!resource) return;
    function handleKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [resource, onClose]);

  const resourceEvents = useMemo(() => {
    if (!resource) return [];
    return events.filter((e) => e.resourceId === resource.id).slice(0, 8);
  }, [events, resource]);

  if (!resource) return null;

  const consoleUrl = buildAwsConsoleUrl(resource);
  const tags = Object.entries(resource.tags || {});
  const metadataEntries = Object.entries(resource.metadata || {});
  const lowerStatus = String(resource.status || '').toLowerCase();
  const isTransitional = ['pending', 'stopping', 'rebooting', 'starting', 'modifying'].includes(
    lowerStatus
  );
  const dailyEst = Number(resource.estimatedMonthlyUsd || 0) / 30;
  const sevenDaySeries = [0.92, 0.98, 1.0, 1.03, 0.99, 1.01, 1.0].map((m) =>
    Number((dailyEst * m).toFixed(2))
  );
  const maxBar = Math.max(0.01, ...sevenDaySeries);

  function copyValue(label, value) {
    navigator.clipboard?.writeText(String(value));
    setCopiedKey(label);
    setTimeout(() => setCopiedKey((curr) => (curr === label ? null : curr)), 1400);
  }

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        className="cp-card flex h-full w-full max-w-lg flex-col border-y-0 border-r-0 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--cp-border)] p-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-[#FF9900]/30 bg-[#252F3E] px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-[#FF9900]">
                {resource.serviceName || resource.service}
              </span>
              <span className="cp-subcard rounded-md px-2 py-0.5 font-mono text-[11px]">
                {resource.region}
              </span>
              <StatusBadge status={resource.status} />
              <ProductBadge product={resource.product || 'Extras'} />
            </div>
            <h3 className="mt-2.5 truncate text-base font-semibold" title={resource.name}>
              {resource.name}
            </h3>
            <div className="mt-1 flex items-center gap-2">
              <span className="truncate font-mono text-xs text-[var(--cp-muted)]">{resource.id}</span>
              <button
                type="button"
                onClick={() => copyValue('id', resource.id)}
                className="rounded p-1 text-[var(--cp-muted)] transition hover:text-[#FF9900]"
                title="Copy Resource ID"
              >
                {copiedKey === 'id' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--cp-muted)] transition hover:bg-zinc-800/50 hover:text-[var(--cp-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* Quick Actions, Reassign Product & AWS Console Link */}
          <div className="flex flex-wrap items-center gap-2">
            {onReassignProduct && (
              <div className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Product:
                </span>
                <select
                  value={resource.product || 'Extras'}
                  onChange={(e) => onReassignProduct(resource, e.target.value)}
                  className="bg-transparent font-mono text-xs font-semibold text-[#FF9900] outline-none"
                  aria-label="Reassign Product Tag"
                >
                  {PRODUCT_ORDER.map((prod) => (
                    <option key={prod} value={prod} className="bg-[#111114] text-zinc-100">
                      {PRODUCT_THEME[prod]?.label || prod}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {resource.service === 'ec2' && (
              <>
                <button
                  type="button"
                  disabled={isTransitional || lowerStatus === 'running'}
                  onClick={() => onOpenActionModal(resource, 'start')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 font-medium text-emerald-400 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Start</span>
                </button>
                <button
                  type="button"
                  disabled={isTransitional || lowerStatus === 'stopped'}
                  onClick={() => onOpenActionModal(resource, 'stop')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 font-medium text-rose-400 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop</span>
                </button>
                <button
                  type="button"
                  disabled={isTransitional || lowerStatus !== 'running'}
                  onClick={() => onOpenActionModal(resource, 'reboot')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 font-medium text-amber-400 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>Reboot</span>
                </button>
              </>
            )}

            {consoleUrl && !demoMode && (
              <a
                href={consoleUrl}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#FF9900] px-3 py-1.5 font-bold text-[#252F3E] transition hover:bg-[#ffad33]"
              >
                <span>Open in AWS Console</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>

          {/* 7-Day Est. Run-Rate Cost & Uptime */}
          <div className="cp-subcard rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[var(--cp-muted)]">
                <DollarSign className="h-3.5 w-3.5 text-[#FF9900]" />
                <span>Estimated Run-Rate &amp; 7D Profile</span>
              </div>
              <span className="font-mono text-[11px] text-[var(--cp-muted)]">
                Uptime: {formatUptime(resource.launchTime, resource.status, Date.now())}
              </span>
            </div>
            <div className="mt-3 flex items-end justify-between gap-4">
              <div>
                <div className="font-mono text-xl font-bold text-[#FF9900] tabular-nums">
                  ${Number(resource.estimatedMonthlyUsd || 0).toFixed(2)}/mo
                </div>
                <div className="font-mono text-[11px] text-[var(--cp-muted)]">
                  ${Number(resource.estimatedHourlyUsd || 0).toFixed(4)}/hr on-demand est.
                </div>
                {resource.classificationSource && (
                  <div className="mt-1 font-mono text-[10px] text-zinc-500">
                    Rule: <span className="text-zinc-300">{resource.classificationSource}</span>
                  </div>
                )}
              </div>
              <div className="flex h-10 items-end gap-1">
                {sevenDaySeries.map((val, idx) => (
                  <div
                    key={idx}
                    title={`Day -${6 - idx}: $${val.toFixed(2)}`}
                    className="w-3 rounded-t bg-[#FF9900]/80"
                    style={{ height: `${Math.max(18, Math.round((val / maxBar) * 100))}%` }}
                  />
                ))}
              </div>
            </div>
            {/* Simulated / Telemetry CPU & Memory Sparkline */}
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-zinc-800/80 pt-3">
              <div>
                <div className="flex items-center justify-between font-mono text-[10px] text-zinc-400">
                  <span>CPU Utilization</span>
                  <span className="text-cyan-400">
                    {['running', 'available', 'active'].includes(lowerStatus) ? '38%' : '0%'}
                  </span>
                </div>
                <div className="mt-1 flex h-4 items-end gap-0.5">
                  {(['running', 'available', 'active'].includes(lowerStatus)
                    ? [26, 34, 42, 31, 48, 39, 35, 38]
                    : [4, 4, 4, 4, 4, 4, 4, 4]
                  ).map((pct, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-t bg-cyan-500/70"
                      style={{ height: `${pct}%` }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between font-mono text-[10px] text-zinc-400">
                  <span>Memory Pressure</span>
                  <span className="text-indigo-300">
                    {['running', 'available', 'active'].includes(lowerStatus) ? '54%' : '0%'}
                  </span>
                </div>
                <div className="mt-1 flex h-4 items-end gap-0.5">
                  {(['running', 'available', 'active'].includes(lowerStatus)
                    ? [46, 51, 49, 55, 58, 52, 53, 54]
                    : [4, 4, 4, 4, 4, 4, 4, 4]
                  ).map((pct, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-t bg-indigo-400/75"
                      style={{ height: `${pct}%` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Configuration & Network */}
          <div>
            <div className="mb-2.5 flex items-center gap-2 font-semibold uppercase tracking-wider text-[var(--cp-muted)]">
              <Cpu className="h-3.5 w-3.5 text-cyan-400" />
              <span>Configuration &amp; Network</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="cp-subcard rounded-xl p-3">
                <div className="text-[10px] uppercase tracking-wider text-[var(--cp-muted)]">Resource Type</div>
                <div className="mt-1 font-mono">{resource.type}</div>
              </div>
              <div className="cp-subcard rounded-xl p-3">
                <div className="text-[10px] uppercase tracking-wider text-[var(--cp-muted)]">Launch / Modified</div>
                <div className="mt-1 font-mono">
                  {resource.launchTime ? new Date(resource.launchTime).toLocaleString() : '—'}
                </div>
              </div>
              {metadataEntries.map(([key, val]) => (
                <div
                  key={key}
                  className={`cp-subcard rounded-xl p-3 ${
                    String(val || '').length > 36 ? 'sm:col-span-2' : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase tracking-wider text-[var(--cp-muted)]">{key}</span>
                    {val && (
                      <button
                        type="button"
                        onClick={() => copyValue(key, val)}
                        className="text-[var(--cp-muted)] hover:text-[#FF9900]"
                        title={`Copy ${key}`}
                      >
                        {copiedKey === key ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    )}
                  </div>
                  <div className="mt-1 break-all font-mono">
                    {val === null || val === undefined ? '—' : String(val)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Tags */}
          <div>
            <div className="mb-2.5 flex items-center gap-2 font-semibold uppercase tracking-wider text-[var(--cp-muted)]">
              <Tag className="h-3.5 w-3.5 text-[#FF9900]" />
              <span>Resource Tags ({tags.length})</span>
            </div>
            {tags.length > 0 ? (
              <div className="cp-subcard divide-y divide-[var(--cp-border)] overflow-hidden rounded-xl">
                {tags.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="font-mono text-[var(--cp-muted)]">{k}</span>
                    <span className="truncate font-mono" title={String(v)}>
                      {String(v) || '—'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="cp-subcard rounded-xl px-3 py-4 text-center text-[var(--cp-muted)]">
                No tags attached to this resource.
              </div>
            )}
          </div>

          {/* Per-Resource Live SSE Logs */}
          <div>
            <div className="mb-2 flex items-center gap-2 font-semibold uppercase tracking-wider text-[var(--cp-muted)]">
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              <span>Resource SSE Events ({resourceEvents.length})</span>
            </div>
            {resourceEvents.length === 0 ? (
              <div className="cp-subcard rounded-xl px-3 py-3 text-[var(--cp-muted)]">
                No state transition events captured for this resource in the current session yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {resourceEvents.map((ev, idx) => (
                  <div
                    key={ev.id || idx}
                    className="cp-subcard flex items-center justify-between rounded-lg px-3 py-2 font-mono text-[11px]"
                  >
                    <span>
                      {ev.previousStatus ? `${ev.previousStatus} → ` : ''}
                      <span className="text-emerald-400">{ev.status}</span>
                    </span>
                    <span className="text-[var(--cp-muted)]">
                      {ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString() : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

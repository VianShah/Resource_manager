import React, { useMemo, useState } from 'react';
import {
  Search,
  Play,
  Square,
  RotateCw,
  Copy,
  Check,
  ChevronRight,
  ChevronDown,
  Server,
  HardDrive,
  Database,
  Zap,
  Loader2,
  X,
} from 'lucide-react';

const SERVICE_META = {
  ec2: { label: 'EC2', icon: Server, badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  s3: { label: 'S3', icon: HardDrive, badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  rds: { label: 'RDS', icon: Database, badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  lambda: { label: 'Lambda', icon: Zap, badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
};

const TRANSITIONAL_STATES = new Set([
  'pending',
  'stopping',
  'rebooting',
  'starting',
  'modifying',
  'shutting-down',
]);

export function StatusBadge({ status }) {
  const normalized = String(status || 'unknown').toLowerCase();
  const isTransitional = TRANSITIONAL_STATES.has(normalized);
  const isHealthy = ['running', 'available', 'active'].includes(normalized);
  const isStopped = ['stopped', 'inactive'].includes(normalized);

  let style = 'border-slate-700 bg-slate-800/80 text-slate-300';
  let dot = 'bg-slate-400';

  if (isHealthy) {
    style = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
    dot = 'bg-emerald-400';
  } else if (isTransitional) {
    style = 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    dot = 'bg-amber-400';
  } else if (isStopped) {
    style = 'border-slate-700 bg-slate-800/90 text-slate-300';
    dot = 'bg-slate-500';
  } else {
    style = 'border-rose-500/30 bg-rose-500/10 text-rose-300';
    dot = 'bg-rose-400';
  }

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style}`}>
      {isTransitional ? (
        <Loader2 className="h-3 w-3 animate-spin text-amber-300" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      )}
      <span className="capitalize">{status}</span>
    </span>
  );
}

function formatLaunchTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ResourceTable({
  resources,
  loading,
  searchQuery,
  onSearchChange,
  serviceFilter,
  onServiceFilterChange,
  statusFilter,
  onStatusFilterChange,
  regionFilter,
  onRegionFilterChange,
  onOpenActionModal,
}) {
  const [copiedId, setCopiedId] = useState(null);
  const [expandedIds, setExpandedIds] = useState({});

  const serviceCounts = useMemo(() => {
    const counts = { all: resources.length, ec2: 0, s3: 0, rds: 0, lambda: 0 };
    for (const r of resources) {
      counts[r.service] = (counts[r.service] || 0) + 1;
    }
    return counts;
  }, [resources]);

  const discoveredRegions = useMemo(() => {
    return Array.from(new Set(resources.map((r) => r.region))).sort();
  }, [resources]);

  const filteredResources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resources.filter((item) => {
      if (serviceFilter !== 'all' && item.service !== serviceFilter) return false;
      if (regionFilter !== 'all' && item.region !== regionFilter) return false;

      if (statusFilter !== 'all') {
        const st = String(item.status || '').toLowerCase();
        if (statusFilter === 'running' && !['running', 'available', 'active'].includes(st)) {
          return false;
        }
        if (statusFilter === 'stopped' && !['stopped', 'inactive'].includes(st)) {
          return false;
        }
        if (statusFilter === 'transitional' && !TRANSITIONAL_STATES.has(st)) {
          return false;
        }
      }

      if (!q) return true;
      const tagHit = Object.entries(item.tags || {}).some(
        ([k, v]) => `${k}=${v}`.toLowerCase().includes(q) || k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q)
      );
      return (
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.region.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q) ||
        item.service.toLowerCase().includes(q) ||
        tagHit
      );
    });
  }, [resources, searchQuery, serviceFilter, statusFilter, regionFilter]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    serviceFilter !== 'all' ||
    statusFilter !== 'all' ||
    regionFilter !== 'all';

  function handleCopyId(id) {
    navigator.clipboard?.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1500);
  }

  function toggleExpand(id) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function resetAllFilters() {
    onSearchChange('');
    onServiceFilterChange('all');
    onStatusFilterChange('all');
    onRegionFilterChange('all');
  }

  return (
    <section className="rounded-2xl border border-slate-800/80 bg-slate-900/70 shadow-sm">
      {/* Toolbar: Search + Multi-Filter Pills */}
      <div className="space-y-3.5 border-b border-slate-800/80 p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Live Resource Inventory
              <span className="ml-2 rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
                {filteredResources.length} / {resources.length}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Auto-discovered across EC2, S3, RDS, and Lambda plugins
            </p>
          </div>

          {/* Global Search Bar */}
          <div className="relative w-full md:w-96">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search name, ID, region, type, or tag (Environment=production)..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pl-9 pr-8 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Filter Pill Rows */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Service Type Pills */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/90 bg-slate-950/60 p-1">
            {['all', 'ec2', 's3', 'rds', 'lambda'].map((svc) => {
              const active = serviceFilter === svc;
              const label = svc === 'all' ? 'All Services' : SERVICE_META[svc]?.label || svc.toUpperCase();
              return (
                <button
                  key={svc}
                  type="button"
                  onClick={() => onServiceFilterChange(svc)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`font-mono text-[10px] ${
                      active ? 'text-indigo-100' : 'text-slate-500'
                    }`}
                  >
                    {serviceCounts[svc] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          {/* State Pills */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/90 bg-slate-950/60 p-1">
            {[
              { id: 'all', label: 'Any State' },
              { id: 'running', label: 'Running / Active' },
              { id: 'stopped', label: 'Stopped' },
              { id: 'transitional', label: 'Transitional' },
            ].map((st) => {
              const active = statusFilter === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onStatusFilterChange(st.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-cyan-600/80 text-white shadow-sm'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>

          {/* Region Pills */}
          {discoveredRegions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/90 bg-slate-950/60 p-1">
              <button
                type="button"
                onClick={() => onRegionFilterChange('all')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  regionFilter === 'all'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                All Regions
              </button>
              {discoveredRegions.map((reg) => {
                const active = regionFilter === reg;
                return (
                  <button
                    key={reg}
                    type="button"
                    onClick={() => onRegionFilterChange(active ? 'all' : reg)}
                    className={`rounded-lg px-2 py-1 font-mono text-[11px] transition ${
                      active
                        ? 'bg-slate-700 text-cyan-300'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {reg}
                  </button>
                );
              })}
            </div>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <X className="h-3 w-3" />
              <span>Clear filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800/80 bg-slate-950/40 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <th className="px-4 py-3">Resource / ID</th>
              <th className="px-4 py-3">Service</th>
              <th className="px-4 py-3">Region</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Launch / Modified</th>
              <th className="px-4 py-3">Tags</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {loading && resources.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                  <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-indigo-400" />
                  Discovering AWS resources across selected regions...
                </td>
              </tr>
            ) : filteredResources.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                  No resources match the current search and filter criteria.
                </td>
              </tr>
            ) : (
              filteredResources.map((item) => {
                const svcMeta = SERVICE_META[item.service] || SERVICE_META.ec2;
                const Icon = svcMeta.icon;
                const rowKey = `${item.service}:${item.region}:${item.id}`;
                const expanded = Boolean(expandedIds[rowKey]);
                const tagEntries = Object.entries(item.tags || {});
                const lowerStatus = String(item.status || '').toLowerCase();
                const isTransitional = TRANSITIONAL_STATES.has(lowerStatus);
                const isEc2 = item.service === 'ec2';

                return (
                  <React.Fragment key={rowKey}>
                    <tr className="group transition hover:bg-slate-800/30">
                      <td className="px-4 py-3.5">
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => toggleExpand(rowKey)}
                            className="mt-0.5 rounded p-0.5 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                            title="Inspect resource metadata"
                          >
                            {expanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <div className="font-medium text-slate-100">{item.name}</div>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <span className="font-mono text-[11px] text-slate-400">
                                {item.id}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyId(item.id)}
                                className="rounded p-0.5 text-slate-500 opacity-0 transition hover:text-slate-200 group-hover:opacity-100"
                                title="Copy Resource ID"
                              >
                                {copiedId === item.id ? (
                                  <Check className="h-3 w-3 text-emerald-400" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">{item.type}</div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${svcMeta.badge}`}
                        >
                          <Icon className="h-3 w-3" />
                          {svcMeta.label}
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        <span className="rounded-md bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-300 ring-1 ring-slate-800">
                          {item.region}
                        </span>
                      </td>

                      <td className="px-4 py-3.5">
                        <StatusBadge status={item.status} />
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] text-slate-400">
                        {formatLaunchTime(item.launchTime)}
                      </td>

                      <td className="px-4 py-3.5">
                        {tagEntries.length > 0 ? (
                          <div className="flex max-w-[240px] flex-wrap gap-1">
                            {tagEntries.slice(0, 3).map(([k, v]) => (
                              <span
                                key={k}
                                className="inline-flex items-center rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                              >
                                <span className="text-slate-400">{k}:</span>
                                <span className="ml-0.5 text-slate-100">{v}</span>
                              </span>
                            ))}
                            {tagEntries.length > 3 && (
                              <span className="rounded bg-slate-800/60 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                                +{tagEntries.length - 3}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right">
                        {isEc2 ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isTransitional || lowerStatus === 'running'}
                              onClick={() => onOpenActionModal(item, 'start')}
                              title="Start EC2 Instance"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <Play className="h-3 w-3" />
                              <span>Start</span>
                            </button>
                            <button
                              type="button"
                              disabled={isTransitional || lowerStatus === 'stopped'}
                              onClick={() => onOpenActionModal(item, 'stop')}
                              title="Stop EC2 Instance"
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <Square className="h-3 w-3" />
                              <span>Stop</span>
                            </button>
                            <button
                              type="button"
                              disabled={isTransitional || lowerStatus !== 'running'}
                              onClick={() => onOpenActionModal(item, 'reboot')}
                              title="Reboot EC2 Instance"
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <RotateCw className="h-3 w-3" />
                              <span>Reboot</span>
                            </button>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] text-slate-600">Read-only</span>
                        )}
                      </td>
                    </tr>

                    {expanded && (
                      <tr className="bg-slate-950/60">
                        <td colSpan={7} className="px-10 py-3">
                          <div className="grid grid-cols-2 gap-3 text-[11px] sm:grid-cols-4">
                            {Object.entries(item.metadata || {}).map(([key, val]) => (
                              <div key={key} className="rounded-lg border border-slate-800/80 bg-slate-900/70 px-3 py-2">
                                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                                  {key}
                                </div>
                                <div className="mt-0.5 truncate font-mono text-slate-200" title={String(val ?? '—')}>
                                  {val === null || val === undefined ? '—' : String(val)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

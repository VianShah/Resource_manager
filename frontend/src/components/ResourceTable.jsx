import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Play,
  Square,
  RotateCw,
  Copy,
  Check,
  Server,
  HardDrive,
  Database,
  Zap,
  Loader2,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  PanelRightOpen,
  Layers,
} from 'lucide-react';

const SERVICE_META = {
  ec2: { label: 'EC2', icon: Server, badge: 'bg-[#FF9900]/15 text-[#FF9900] border-[#FF9900]/30' },
  s3: { label: 'S3', icon: HardDrive, badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  rds: { label: 'RDS', icon: Database, badge: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30' },
  lambda: { label: 'Lambda', icon: Zap, badge: 'bg-violet-500/15 text-violet-400 border-violet-500/30' },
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

  let style = 'border-zinc-700 bg-zinc-800/80 text-zinc-300';
  let dot = 'bg-zinc-400';

  if (isHealthy) {
    style = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400';
    dot = 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.75)]';
  } else if (isTransitional) {
    style = 'border-amber-500/40 bg-amber-500/15 text-amber-400';
    dot = 'bg-amber-400';
  } else if (isStopped) {
    style = 'border-zinc-700 bg-zinc-800/80 text-zinc-400';
    dot = 'bg-zinc-500';
  } else {
    style = 'border-rose-500/30 bg-rose-500/10 text-rose-400';
    dot = 'bg-rose-400';
  }

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${style}`}>
      {isTransitional ? (
        <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${isHealthy ? 'animate-pulse' : ''} ${dot}`} />
      )}
      <span className="capitalize">{status}</span>
    </span>
  );
}

export function formatUptime(launchTime, status, nowMs) {
  const st = String(status || '').toLowerCase();
  if (!launchTime || ['stopped', 'inactive', 'terminated'].includes(st)) return '—';
  const startMs = new Date(launchTime).getTime();
  if (Number.isNaN(startMs)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
  return `${mins}m`;
}

function SortHeader({ label, column, sortBy, sortDir, onSort }) {
  const active = sortBy === column;
  const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider transition ${
        active ? 'text-[#FF9900]' : 'text-[var(--cp-muted)] hover:text-[var(--cp-text)]'
      }`}
    >
      <span>{label}</span>
      <Icon className="h-3 w-3 opacity-75" />
    </button>
  );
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
  quickFilter,
  onQuickFilterChange,
  onOpenActionModal,
  onInspectResource,
}) {
  const [copiedId, setCopiedId] = useState(null);
  const [sortBy, setSortBy] = useState('estimatedMonthlyUsd');
  const [sortDir, setSortDir] = useState('desc');
  const [groupBy, setGroupBy] = useState('flat'); // 'flat' | 'service' | 'region' | 'status'
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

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
    const filtered = resources.filter((item) => {
      if (serviceFilter !== 'all' && item.service !== serviceFilter) return false;
      if (regionFilter !== 'all' && item.region !== regionFilter) return false;

      const st = String(item.status || '').toLowerCase();
      if (statusFilter !== 'all') {
        if (statusFilter === 'running' && !['running', 'available', 'active'].includes(st)) return false;
        if (statusFilter === 'stopped' && !['stopped', 'inactive'].includes(st)) return false;
        if (statusFilter === 'transitional' && !TRANSITIONAL_STATES.has(st)) return false;
      }

      if (quickFilter === 'high-cost' && Number(item.estimatedMonthlyUsd || 0) < 30) return false;
      if (quickFilter === 'untagged' && !item.untagged) return false;

      if (!q) return true;
      const tagHit = Object.entries(item.tags || {}).some(
        ([k, v]) =>
          `${k}=${v}`.toLowerCase().includes(q) ||
          k.toLowerCase().includes(q) ||
          String(v).toLowerCase().includes(q)
      );
      return (
        String(item.name || '').toLowerCase().includes(q) ||
        String(item.id || '').toLowerCase().includes(q) ||
        String(item.region || '').toLowerCase().includes(q) ||
        String(item.type || '').toLowerCase().includes(q) ||
        String(item.service || '').toLowerCase().includes(q) ||
        tagHit
      );
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
      if (sortBy === 'estimatedMonthlyUsd') {
        return (Number(a.estimatedMonthlyUsd || 0) - Number(b.estimatedMonthlyUsd || 0)) * mult;
      }
      if (sortBy === 'launchTime') {
        const ta = a.launchTime ? new Date(a.launchTime).getTime() : 0;
        const tb = b.launchTime ? new Date(b.launchTime).getTime() : 0;
        return (ta - tb) * mult;
      }
      const va = String(a[sortBy] || '').toLowerCase();
      const vb = String(b[sortBy] || '').toLowerCase();
      return va.localeCompare(vb) * mult || String(a.name || '').localeCompare(String(b.name || ''));
    });
  }, [resources, searchQuery, serviceFilter, statusFilter, regionFilter, quickFilter, sortBy, sortDir]);

  const maxMonthlyCost = useMemo(() => {
    return Math.max(10, ...filteredResources.map((r) => Number(r.estimatedMonthlyUsd || 0)));
  }, [filteredResources]);

  const groupedRows = useMemo(() => {
    if (groupBy === 'flat') return [{ key: 'all', label: null, items: filteredResources }];
    const map = new Map();
    for (const item of filteredResources) {
      const k =
        groupBy === 'service'
          ? item.serviceName || item.service.toUpperCase()
          : groupBy === 'region'
            ? item.region
            : String(item.status || 'unknown');
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(item);
    }
    return Array.from(map.entries()).map(([key, items]) => ({ key, label: key, items }));
  }, [filteredResources, groupBy]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    serviceFilter !== 'all' ||
    statusFilter !== 'all' ||
    regionFilter !== 'all' ||
    quickFilter !== 'all';

  function handleSort(column) {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'estimatedMonthlyUsd' ? 'desc' : 'asc');
    }
  }

  function handleCopyId(e, id) {
    e.stopPropagation();
    navigator.clipboard?.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1500);
  }

  function resetAllFilters() {
    onSearchChange('');
    onServiceFilterChange('all');
    onStatusFilterChange('all');
    onRegionFilterChange('all');
    onQuickFilterChange('all');
  }

  return (
    <section className="cp-card overflow-hidden rounded-2xl shadow-sm">
      {/* Smart Filter Bar */}
      <div className="space-y-3 border-b border-[var(--cp-border)] p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-sm font-semibold">
              Resource &amp; Instance Inventory
              <span className="cp-subcard ml-2 rounded-md px-2 py-0.5 font-mono text-xs">
                {filteredResources.length} / {resources.length}
              </span>
            </h2>
            <p className="text-xs text-[var(--cp-muted)]">
              Live AWS fleet with estimated run-rate cost, uptime, and lifecycle controls · Click any row to inspect
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--cp-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter name, ID, spec, tag..."
                className="cp-subcard w-full rounded-xl py-2 pl-9 pr-8 text-xs outline-none transition focus:border-[#FF9900]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--cp-muted)] hover:text-[var(--cp-text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Group By Selector */}
            <div className="cp-subcard inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs">
              <Layers className="h-3.5 w-3.5 text-[#FF9900]" />
              <select
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value)}
                className="bg-transparent text-xs outline-none"
                aria-label="Group resources by"
              >
                <option value="flat" className="bg-[#111114]">Flat List</option>
                <option value="service" className="bg-[#111114]">Group by Service</option>
                <option value="region" className="bg-[#111114]">Group by Region</option>
                <option value="status" className="bg-[#111114]">Group by Status</option>
              </select>
            </div>
          </div>
        </div>

        {/* Multi-Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="cp-subcard flex flex-wrap items-center gap-1 rounded-xl p-1">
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
                      ? 'bg-[#FF9900] font-semibold text-[#252F3E]'
                      : 'text-[var(--cp-muted)] hover:text-[var(--cp-text)]'
                  }`}
                >
                  <span>{label}</span>
                  <span className="font-mono text-[10px] opacity-80">{serviceCounts[svc] ?? 0}</span>
                </button>
              );
            })}
          </div>

          <div className="cp-subcard flex flex-wrap items-center gap-1 rounded-xl p-1">
            {[
              { id: 'all', label: 'Any State' },
              { id: 'running', label: 'Running Only' },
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
                      ? 'bg-[#252F3E] text-[#FF9900] ring-1 ring-[#FF9900]/40'
                      : 'text-[var(--cp-muted)] hover:text-[var(--cp-text)]'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>

          <div className="cp-subcard flex flex-wrap items-center gap-1 rounded-xl p-1">
            {[
              { id: 'all', label: 'All Tiers' },
              { id: 'high-cost', label: 'High Cost (>$30/mo)' },
              { id: 'untagged', label: 'Untagged' },
            ].map((qf) => {
              const active = quickFilter === qf.id;
              return (
                <button
                  key={qf.id}
                  type="button"
                  onClick={() => onQuickFilterChange(qf.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-rose-500/20 text-rose-400 ring-1 ring-rose-500/40'
                      : 'text-[var(--cp-muted)] hover:text-[var(--cp-text)]'
                  }`}
                >
                  {qf.label}
                </button>
              );
            })}
          </div>

          {discoveredRegions.length > 1 && (
            <div className="cp-subcard flex flex-wrap items-center gap-1 rounded-xl p-1">
              {discoveredRegions.map((reg) => {
                const active = regionFilter === reg;
                return (
                  <button
                    key={reg}
                    type="button"
                    onClick={() => onRegionFilterChange(active ? 'all' : reg)}
                    className={`rounded-lg px-2 py-1 font-mono text-[11px] transition ${
                      active
                        ? 'bg-zinc-700 text-cyan-300'
                        : 'text-[var(--cp-muted)] hover:text-[var(--cp-text)]'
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
              className="cp-subcard ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs transition hover:border-[#FF9900]/50"
            >
              <X className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* High-Density Data Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--cp-border)] bg-[var(--cp-bg)]/50">
              <th className="px-4 py-3">
                <SortHeader label="Status & Service" column="status" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Resource Name & ID" column="name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Spec / Tier" column="type" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Region & Env" column="region" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Uptime" column="launchTime" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Est. Hourly / Monthly" column="estimatedMonthlyUsd" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3 text-right">Quick Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cp-border)]">
            {loading && resources.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-[var(--cp-muted)]">
                  <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[#FF9900]" />
                  Discovering live AWS resources across selected regions...
                </td>
              </tr>
            ) : filteredResources.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-[var(--cp-muted)]">
                  No resources match the current search and filter criteria.
                </td>
              </tr>
            ) : (
              groupedRows.map((group) => (
                <React.Fragment key={group.key}>
                  {group.label && (
                    <tr className="bg-[#252F3E]/40">
                      <td colSpan={7} className="px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#FF9900]">
                        {group.label} ({group.items.length})
                      </td>
                    </tr>
                  )}
                  {group.items.map((item) => {
                    const svcMeta = SERVICE_META[item.service] || SERVICE_META.ec2;
                    const Icon = svcMeta.icon;
                    const rowKey = `${item.service}:${item.region}:${item.id}`;
                    const lowerStatus = String(item.status || '').toLowerCase();
                    const isTransitional = TRANSITIONAL_STATES.has(lowerStatus);
                    const isEc2 = item.service === 'ec2';
                    const envTag = item.tags?.Environment || item.tags?.Env || item.tags?.Stage || null;
                    const monthly = Number(item.estimatedMonthlyUsd || 0);
                    const hourly = Number(item.estimatedHourlyUsd || 0);
                    const intensityPct = Math.min(100, Math.round((monthly / maxMonthlyCost) * 100));

                    return (
                      <tr
                        key={rowKey}
                        onClick={() => onInspectResource(item)}
                        className="group cursor-pointer transition hover:bg-[#FF9900]/[0.04]"
                      >
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1.5">
                            <StatusBadge status={item.status} />
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${svcMeta.badge}`}
                            >
                              <Icon className="h-3 w-3" />
                              {svcMeta.label}
                            </span>
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-semibold group-hover:text-[#FF9900]">
                              <span className="truncate">{item.name}</span>
                              <PanelRightOpen className="h-3.5 w-3.5 shrink-0 text-[var(--cp-muted)] opacity-0 transition group-hover:opacity-100" />
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <span className="font-mono text-[11px] text-[var(--cp-muted)]">
                                {item.id}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => handleCopyId(e, item.id)}
                                className="rounded p-0.5 text-[var(--cp-muted)] opacity-0 transition hover:text-[#FF9900] group-hover:opacity-100"
                                title="Copy Resource ID"
                              >
                                {copiedId === item.id ? (
                                  <Check className="h-3 w-3 text-emerald-400" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            </div>
                            {item.untagged && (
                              <span className="mt-1 inline-block rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] text-amber-400">
                                Untagged
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 font-mono text-[11px] text-[var(--cp-muted)]">
                          {item.type}
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="cp-subcard rounded-md px-2 py-0.5 font-mono text-[11px]">
                              {item.region}
                            </span>
                            {envTag && (
                              <span className="rounded-md bg-[#252F3E] px-1.5 py-0.5 font-mono text-[10px] text-[#FF9900]">
                                {envTag}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-[var(--cp-muted)] tabular-nums">
                          {formatUptime(item.launchTime, item.status, nowMs)}
                        </td>

                        <td className="px-4 py-3">
                          <div className="w-36">
                            <div className="flex items-baseline justify-between font-mono tabular-nums">
                              <span className="text-[11px] text-[var(--cp-muted)]">
                                ${hourly.toFixed(3)}/hr
                              </span>
                              <span className="font-semibold">
                                ${monthly.toFixed(2)}/mo
                              </span>
                            </div>
                            <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800">
                              <div
                                className="h-full rounded-full bg-[#FF9900]"
                                style={{ width: `${Math.max(4, intensityPct)}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          {isEc2 ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isTransitional || lowerStatus === 'running'}
                                onClick={() => onOpenActionModal(item, 'start')}
                                title="Start EC2 Instance"
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-400 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <Play className="h-3 w-3" />
                                <span>Start</span>
                              </button>
                              <button
                                type="button"
                                disabled={isTransitional || lowerStatus === 'stopped'}
                                onClick={() => onOpenActionModal(item, 'stop')}
                                title="Stop EC2 Instance"
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-400 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <Square className="h-3 w-3" />
                                <span>Stop</span>
                              </button>
                              <button
                                type="button"
                                disabled={isTransitional || lowerStatus !== 'running'}
                                onClick={() => onOpenActionModal(item, 'reboot')}
                                title="Reboot EC2 Instance"
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-400 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <RotateCw className="h-3 w-3" />
                                <span>Reboot</span>
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onInspectResource(item)}
                              className="cp-subcard rounded-lg px-2.5 py-1 font-mono text-[11px] text-[var(--cp-muted)] transition hover:border-[#FF9900]/50 hover:text-[var(--cp-text)]"
                            >
                              Inspect
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Play,
  Square,
  RotateCw,
  Copy,
  Check,
  Loader2,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  PanelRightOpen,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { ASSIGNABLE_PRODUCTS, PRODUCT_THEME, ProductBadge } from './ProductPortfolioCards.jsx';

const SERVICE_LABELS = {
  ec2: 'EC2',
  ecs: 'ECS',
  s3: 'S3',
  rds: 'RDS',
  lambda: 'Lambda',
  elb: 'ELB',
  nat: 'NAT',
  elasticache: 'ElastiCache',
  dynamodb: 'DynamoDB',
  ebs: 'EBS',
  bedrock: 'Bedrock',
  codepipeline: 'Pipeline',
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

  let dot = 'bg-zinc-400';
  let text = 'text-zinc-300';

  if (isHealthy) {
    dot = 'bg-emerald-400';
    text = 'text-emerald-400';
  } else if (isTransitional) {
    dot = 'bg-amber-400';
    text = 'text-amber-300';
  } else if (isStopped) {
    dot = 'bg-zinc-500';
    text = 'text-zinc-400';
  } else {
    dot = 'bg-rose-400';
    text = 'text-rose-400';
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${text}`}>
      {isTransitional ? (
        <Loader2 className="h-3 w-3 animate-spin text-amber-300" aria-hidden="true" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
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
  if (days > 0) return `${days}d ${String(hours).padStart(2, '0')}h`;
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
        active ? 'text-[#087A66]' : 'text-zinc-400 hover:text-zinc-100'
      }`}
    >
      <span>{label}</span>
      <Icon className="h-3 w-3 opacity-75" aria-hidden="true" />
    </button>
  );
}

export default function ResourceTable({
  resources,
  loading,
  searchQuery,
  onSearchChange,
  productFilter = 'all',
  onProductFilterChange,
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
  onReassignProduct,
}) {
  const [copiedId, setCopiedId] = useState(null);
  const [sortBy, setSortBy] = useState('estimatedMonthlyUsd');
  const [sortDir, setSortDir] = useState('desc');
  const [groupBy, setGroupBy] = useState('product'); // 'product' | 'flat' | 'service' | 'region' | 'status'
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [reassigningKey, setReassigningKey] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const availableServices = useMemo(() => {
    const set = new Set(resources.map((r) => r.service));
    return Array.from(set).sort();
  }, [resources]);

  const discoveredRegions = useMemo(() => {
    return Array.from(new Set(resources.map((r) => r.region))).sort();
  }, [resources]);

  const filteredResources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = resources.filter((item) => {
      const itemProduct = item.product || 'Extras';
      if (productFilter !== 'all' && itemProduct !== productFilter) return false;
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
        itemProduct.toLowerCase().includes(q) ||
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
  }, [resources, searchQuery, productFilter, serviceFilter, statusFilter, regionFilter, quickFilter, sortBy, sortDir]);

  const groupedRows = useMemo(() => {
    if (groupBy === 'flat') {
      return [{ key: 'all', label: null, subtotalMonthly: 0, runningCount: 0, items: filteredResources }];
    }
    const map = new Map();
    if (groupBy === 'product') {
      for (const p of ASSIGNABLE_PRODUCTS) {
        if (productFilter === 'all' || productFilter === p) map.set(p, []);
      }
    }
    for (const item of filteredResources) {
      const k =
        groupBy === 'product'
          ? item.product || 'Extras'
          : groupBy === 'service'
            ? item.serviceName || item.service.toUpperCase()
            : groupBy === 'region'
              ? item.region
              : String(item.status || 'unknown');
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(item);
    }
    return Array.from(map.entries())
      .filter(([, items]) => items.length > 0)
      .map(([key, items]) => {
        const subtotalMonthly = items.reduce((s, r) => s + Number(r.estimatedMonthlyUsd || 0), 0);
        const runningCount = items.filter((r) =>
          ['running', 'available', 'active'].includes(String(r.status || '').toLowerCase())
        ).length;
        return {
          key,
          label: key,
          subtotalMonthly: Number(subtotalMonthly.toFixed(2)),
          runningCount,
          items,
        };
      });
  }, [filteredResources, groupBy, productFilter]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    productFilter !== 'all' ||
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
    onProductFilterChange?.('all');
    onServiceFilterChange('all');
    onStatusFilterChange('all');
    onRegionFilterChange('all');
    onQuickFilterChange('all');
  }

  function toggleGroupCollapse(groupKey) {
    setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  }

  async function handleInlineReassign(item, nextProduct) {
    if (!onReassignProduct || nextProduct === (item.product || 'Extras')) return;
    const rowKey = `${item.service}:${item.region}:${item.id}`;
    setReassigningKey(rowKey);
    try {
      await onReassignProduct(item, nextProduct);
    } finally {
      setReassigningKey((curr) => (curr === rowKey ? null : curr));
    }
  }

  const selectClass =
    'cp-subcard rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 outline-none transition hover:border-zinc-600 focus:border-[#0B9E84]';

  return (
    <section id="resource-inventory" className="cp-card overflow-hidden rounded-2xl" aria-label="Resource Inventory">
      {/* Compact Single-Row Filter Toolbar */}
      <div className="space-y-3 border-b border-[var(--cp-border)] p-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-sm font-semibold text-zinc-100">Resource Inventory</h2>
            <span className="font-mono text-xs text-zinc-400 tabular-nums">
              {filteredResources.length} of {resources.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter name, ID, tag..."
                aria-label="Filter resources by name, ID, or tag"
                className="cp-subcard w-full rounded-lg py-1.5 pl-8 pr-7 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-[#0B9E84]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {onProductFilterChange && (
              <select
                value={productFilter}
                onChange={(e) => onProductFilterChange(e.target.value)}
                aria-label="Filter by product"
                className={selectClass}
              >
                <option value="all">All Products</option>
                {ASSIGNABLE_PRODUCTS.map((prod) => (
                  <option key={prod} value={prod}>
                    {PRODUCT_THEME[prod]?.label || prod}
                  </option>
                ))}
              </select>
            )}

            <select
              value={serviceFilter}
              onChange={(e) => onServiceFilterChange(e.target.value)}
              aria-label="Filter by service"
              className={selectClass}
            >
              <option value="all">All Services</option>
              {availableServices.map((svc) => (
                <option key={svc} value={svc}>
                  {SERVICE_LABELS[svc] || svc.toUpperCase()}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              aria-label="Filter by state"
              className={selectClass}
            >
              <option value="all">Any State</option>
              <option value="running">Running / Active</option>
              <option value="stopped">Stopped</option>
              <option value="transitional">Transitional</option>
            </select>

            <select
              value={quickFilter}
              onChange={(e) => onQuickFilterChange(e.target.value)}
              aria-label="Filter by cost or tags"
              className={selectClass}
            >
              <option value="all">All Tiers</option>
              <option value="high-cost">High Cost (&gt;$30/mo)</option>
              <option value="untagged">Untagged Only</option>
            </select>

            {discoveredRegions.length > 1 && (
              <select
                value={regionFilter}
                onChange={(e) => onRegionFilterChange(e.target.value)}
                aria-label="Filter by region"
                className={selectClass}
              >
                <option value="all">All Regions</option>
                {discoveredRegions.map((reg) => (
                  <option key={reg} value={reg}>
                    {reg}
                  </option>
                ))}
              </select>
            )}

            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value)}
              aria-label="Group resources by"
              className={selectClass}
            >
              <option value="product">Group: Product</option>
              <option value="service">Group: Service</option>
              <option value="region">Group: Region</option>
              <option value="status">Group: State</option>
              <option value="flat">Flat List</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
              >
                <X className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Data Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-800 bg-[var(--cp-surface-2)]">
              <th className="px-4 py-3">
                <SortHeader label="Product" column="product" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="State" column="status" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Service" column="service" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Resource" column="name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Spec / Tier" column="type" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Region" column="region" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3">
                <SortHeader label="Uptime" column="launchTime" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3 text-right">
                <SortHeader label="Est. Cost" column="estimatedMonthlyUsd" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </th>
              <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80">
            {loading && resources.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-12 text-center text-zinc-400">
                  <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[#087A66]" />
                  Discovering AWS resources across selected regions...
                </td>
              </tr>
            ) : filteredResources.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-12 text-center text-zinc-400">
                  No resources match the current search and filter criteria.
                </td>
              </tr>
            ) : (
              groupedRows.map((group) => {
                const isCollapsed = Boolean(group.label && collapsedGroups[group.key]);
                return (
                  <React.Fragment key={group.key}>
                    {group.label && (
                      <tr
                        onClick={() => toggleGroupCollapse(group.key)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleGroupCollapse(group.key);
                          }
                        }}
                        tabIndex={0}
                        aria-expanded={!isCollapsed}
                        className="cursor-pointer bg-zinc-900/80 transition hover:bg-zinc-900"
                      >
                        <td colSpan={9} className="px-4 py-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                              {isCollapsed ? (
                                <ChevronRight className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                              )}
                              <span>
                                {groupBy === 'product'
                                  ? PRODUCT_THEME[group.key]?.label || group.label
                                  : group.label}
                              </span>
                              <span className="font-mono font-normal text-zinc-400">
                                {group.items.length} ({group.runningCount} active)
                              </span>
                            </div>
                            <div className="font-mono text-xs font-medium text-zinc-200 tabular-nums">
                              ${Number(group.subtotalMonthly || 0).toFixed(2)}/mo
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    {!isCollapsed &&
                      group.items.map((item) => {
                        const rowKey = `${item.service}:${item.region}:${item.id}`;
                        const lowerStatus = String(item.status || '').toLowerCase();
                        const isTransitional = TRANSITIONAL_STATES.has(lowerStatus);
                        const isEc2 = item.service === 'ec2';
                        const envTag = item.tags?.Environment || item.tags?.Env || item.tags?.Stage || null;
                        const itemProduct = item.product || 'Extras';
                        const monthly = Number(item.estimatedMonthlyUsd || 0);
                        const hourly = Number(item.estimatedHourlyUsd || 0);

                        return (
                          <tr
                            key={rowKey}
                            onClick={() => onInspectResource(item)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onInspectResource(item);
                              }
                            }}
                            tabIndex={0}
                            className="group cursor-pointer transition hover:bg-zinc-900/60"
                          >
                            <td className="px-4 py-3">
                              <ProductBadge product={itemProduct} size="xs" />
                            </td>

                            <td className="px-4 py-3 whitespace-nowrap">
                              <StatusBadge status={item.status} />
                            </td>

                            <td className="px-4 py-3 font-mono text-xs text-zinc-300">
                              {SERVICE_LABELS[item.service] || item.service.toUpperCase()}
                            </td>

                            <td className="px-4 py-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 font-medium text-zinc-100 group-hover:text-[#087A66]">
                                  <span className="truncate">{item.name}</span>
                                  <PanelRightOpen
                                    className="h-3.5 w-3.5 shrink-0 text-zinc-500 opacity-0 transition group-hover:opacity-100"
                                    aria-hidden="true"
                                  />
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5">
                                  <span className="font-mono text-[11px] text-zinc-400">{item.id}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => handleCopyId(e, item.id)}
                                    className="rounded p-0.5 text-zinc-500 opacity-0 transition hover:text-zinc-200 group-hover:opacity-100 focus:opacity-100"
                                    title="Copy Resource ID"
                                    aria-label={`Copy ID ${item.id}`}
                                  >
                                    {copiedId === item.id ? (
                                      <Check className="h-3 w-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                  {item.untagged && (
                                    <span className="rounded border border-zinc-700 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                                      Untagged
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="px-4 py-3 font-mono text-xs text-zinc-300">{item.type}</td>

                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5 font-mono text-xs">
                                <span className="text-zinc-300">{item.region}</span>
                                {envTag && <span className="text-zinc-500">· {envTag}</span>}
                              </div>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-zinc-400 tabular-nums">
                              {formatUptime(item.launchTime, item.status, nowMs)}
                            </td>

                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">
                              <div className="font-medium text-zinc-100">${monthly.toFixed(2)}/mo</div>
                              <div className="text-[11px] text-zinc-400">${hourly.toFixed(3)}/hr</div>
                            </td>

                            <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {isEc2 && (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={isTransitional || lowerStatus === 'running'}
                                      onClick={() => onOpenActionModal(item, 'start')}
                                      title="Start EC2 Instance"
                                      aria-label={`Start ${item.name}`}
                                      className="rounded-md border border-zinc-700 p-1.5 text-zinc-300 transition hover:border-emerald-500/50 hover:text-emerald-400 disabled:cursor-not-allowed disabled:opacity-30"
                                    >
                                      <Play className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isTransitional || lowerStatus === 'stopped'}
                                      onClick={() => onOpenActionModal(item, 'stop')}
                                      title="Stop EC2 Instance"
                                      aria-label={`Stop ${item.name}`}
                                      className="rounded-md border border-zinc-700 p-1.5 text-zinc-300 transition hover:border-rose-500/50 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-30"
                                    >
                                      <Square className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isTransitional || lowerStatus !== 'running'}
                                      onClick={() => onOpenActionModal(item, 'reboot')}
                                      title="Reboot EC2 Instance"
                                      aria-label={`Reboot ${item.name}`}
                                      className="rounded-md border border-zinc-700 p-1.5 text-zinc-300 transition hover:border-[#0B9E84]/50 hover:text-[#087A66] disabled:cursor-not-allowed disabled:opacity-30"
                                    >
                                      <RotateCw className="h-3 w-3" />
                                    </button>
                                  </div>
                                )}

                                {onReassignProduct && (
                                  <select
                                    value={itemProduct}
                                    disabled={reassigningKey === rowKey}
                                    onChange={(e) => handleInlineReassign(item, e.target.value)}
                                    aria-label={`Reassign product for ${item.name}`}
                                    className="cp-subcard rounded-md px-2 py-1 font-mono text-[11px] text-zinc-300 outline-none hover:border-zinc-500"
                                  >
                                    {ASSIGNABLE_PRODUCTS.map((prod) => (
                                      <option key={prod} value={prod} className="bg-[var(--cp-surface)] text-zinc-100">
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

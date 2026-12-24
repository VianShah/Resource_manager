import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Server,
  HardDrive,
  Database,
  Zap,
  Download,
  RefreshCw,
  FlaskConical,
  ShieldCheck,
  Sparkles,
  GraduationCap,
  X,
  ArrowRight,
} from 'lucide-react';

const SERVICE_ICONS = {
  ec2: Server,
  s3: HardDrive,
  rds: Database,
  lambda: Zap,
};

export default function CommandPalette({
  open,
  onClose,
  resources,
  demoMode,
  onInspectResource,
  onFilterService,
  onToggleMode,
  onRefresh,
  onExport,
  onJumpToAi,
  onOpenLearningCenter,
  onSelectProduct,
}) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    function onKeyDown(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const quickCommands = useMemo(
    () => [
      {
        id: 'cmd-learning',
        label: 'Open AWS Learning Center (Search & AWS-Only LLM Tutor)',
        hint: 'Search AWS concepts & ask doubts powered by .env LLM API key',
        icon: GraduationCap,
        run: () => onOpenLearningCenter?.(),
      },
      {
        id: 'cmd-ai',
        label: 'Open AI FinOps Predictor & Copilot',
        hint: 'Ask about forecasts, anomalies, or savings',
        icon: Sparkles,
        run: () => onJumpToAi?.(),
      },
      {
        id: 'cmd-refresh',
        label: 'Sync Live AWS Inventory',
        hint: 'Refresh resources across active regions',
        icon: RefreshCw,
        run: () => onRefresh(),
      },
      {
        id: 'cmd-mode',
        label: demoMode ? 'Switch to Live AWS Mode' : 'Switch to Demo Mode',
        hint: demoMode ? 'Connect using local AWS SDK chain' : 'Preview simulated dataset',
        icon: demoMode ? ShieldCheck : FlaskConical,
        run: () => onToggleMode(!demoMode),
      },
      {
        id: 'cmd-csv',
        label: 'Export Filtered Inventory as CSV',
        hint: 'Download RFC 4180 CSV + cost summary',
        icon: Download,
        run: () => onExport('csv'),
      },
      {
        id: 'cmd-json',
        label: 'Export Filtered Inventory as JSON',
        hint: 'Download full JSON snapshot',
        icon: Download,
        run: () => onExport('json'),
      },
    ],
    [demoMode, onJumpToAi, onOpenLearningCenter, onRefresh, onToggleMode, onExport]
  );

  const matchingResources = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? resources.filter((r) => {
          const tagMatch = Object.entries(r.tags || {}).some(
            ([k, v]) => `${k}=${v}`.toLowerCase().includes(q)
          );
          return (
            String(r.name || '').toLowerCase().includes(q) ||
            String(r.id || '').toLowerCase().includes(q) ||
            String(r.service || '').toLowerCase().includes(q) ||
            String(r.product || '').toLowerCase().includes(q) ||
            String(r.region || '').toLowerCase().includes(q) ||
            String(r.type || '').toLowerCase().includes(q) ||
            tagMatch
          );
        })
      : resources;
    return list.slice(0, 8);
  }, [resources, query]);

  const matchingCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return quickCommands;
    return quickCommands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)
    );
  }, [quickCommands, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-20 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-zinc-800 bg-[var(--cp-surface)] text-zinc-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3">
          <Search className="h-4 w-4 text-[#087A66]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to Instance ID, resource name, tag (Environment=prod), or command..."
            className="w-full bg-transparent text-sm text-zinc-100 placeholder-zinc-500 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-2 text-xs">
          {matchingCommands.length > 0 && (
            <div className="mb-3">
              <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Quick Commands
              </div>
              <div className="space-y-0.5">
                {matchingCommands.map((cmd) => {
                  const Icon = cmd.icon;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      onClick={() => {
                        cmd.run();
                        onClose();
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition hover:bg-zinc-800/80"
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 text-[#087A66]" />
                        <div>
                          <div className="font-medium text-zinc-100">{cmd.label}</div>
                          <div className="text-[11px] text-zinc-500">{cmd.hint}</div>
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!query && (
            <div className="mb-3 space-y-2.5">
              {onSelectProduct && (
                <div>
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Focus by Predixion AI Product
                  </div>
                  <div className="flex flex-wrap gap-1.5 px-2.5">
                    {[
                      { id: 'all', label: 'All Products' },
                      { id: 'LeadX', label: 'LEADX' },
                      { id: 'Voiz', label: 'VOIZ' },
                      { id: 'Kollect', label: 'KOLLECT' },
                      { id: 'Extras', label: 'EXTRAS' },
                    ].map((prod) => (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => {
                          onSelectProduct(prod.id);
                          onClose();
                        }}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-300 transition hover:border-[#0B9E84]/50 hover:text-[#087A66]"
                      >
                        {prod.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Filter Inventory by Service
                </div>
                <div className="flex flex-wrap gap-1.5 px-2.5">
                  {['all', 'ec2', 's3', 'rds', 'lambda', 'ecs', 'nat', 'elb'].map((svc) => (
                    <button
                      key={svc}
                      type="button"
                      onClick={() => {
                        onFilterService(svc);
                        onClose();
                      }}
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] uppercase text-zinc-300 transition hover:border-[#0B9E84]/50 hover:text-[#087A66]"
                    >
                      {svc === 'all' ? 'All Services' : svc}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div>
            <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Resources ({matchingResources.length})
            </div>
            {matchingResources.length === 0 ? (
              <div className="px-3 py-6 text-center text-zinc-500">No matching AWS resources.</div>
            ) : (
              <div className="space-y-0.5">
                {matchingResources.map((res) => {
                  const Icon = SERVICE_ICONS[res.service] || Server;
                  return (
                    <button
                      key={`${res.service}:${res.region}:${res.id}`}
                      type="button"
                      onClick={() => {
                        onInspectResource(res);
                        onClose();
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-zinc-800/80"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-zinc-100">{res.name}</div>
                          <div className="truncate font-mono text-[11px] text-zinc-500">
                            {res.id} · {res.type}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          {res.region}
                        </span>
                        <span className="font-mono text-[11px] text-[#087A66] tabular-nums">
                          ${Number(res.estimatedMonthlyUsd || 0).toFixed(2)}/mo
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

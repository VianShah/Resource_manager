import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  RefreshCw,
  Download,
  Globe,
  Check,
  ShieldCheck,
  FlaskConical,
  ChevronDown,
  Radio,
} from 'lucide-react';

export default function HeaderBar({
  demoMode,
  credentials,
  modeSwitching,
  onToggleMode,
  sseStatus,
  lastSyncedAt,
  availableRegions,
  selectedRegions,
  onChangeRegions,
  refreshing,
  onRefresh,
  exporting,
  onExport,
}) {
  const [regionOpen, setRegionOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const regionRef = useRef(null);
  const exportRef = useRef(null);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (regionRef.current && !regionRef.current.contains(e.target)) {
        setRegionOpen(false);
      }
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  function toggleRegion(region) {
    if (selectedRegions.includes(region)) {
      if (selectedRegions.length === 1) return; // keep at least 1 region active
      onChangeRegions(selectedRegions.filter((r) => r !== region));
    } else {
      onChangeRegions([...selectedRegions, region]);
    }
  }

  const sseIndicator = {
    connected: {
      dot: 'bg-emerald-400',
      ping: true,
      text: 'Live Sync',
      ring: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    },
    connecting: {
      dot: 'bg-amber-400',
      ping: true,
      text: 'Connecting',
      ring: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    },
    reconnecting: {
      dot: 'bg-rose-400',
      ping: false,
      text: 'Reconnecting',
      ring: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    },
  }[sseStatus] || {
    dot: 'bg-slate-400',
    ping: false,
    text: 'Offline',
    ring: 'border-slate-700 bg-slate-800 text-slate-300',
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        {/* Brand & Identity */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-blue-500 to-cyan-400 shadow-lg shadow-indigo-500/20">
            <Cloud className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-base font-semibold tracking-tight text-white sm:text-lg">
                CloudPulse
              </h1>
              <span className="hidden rounded-md border border-slate-700/80 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-400 sm:inline-block">
                AWS SDK v3
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Interactive Resource &amp; FinOps Cost Manager
              {lastSyncedAt && (
                <span className="ml-2 hidden text-slate-500 md:inline">
                  · Synced {new Date(lastSyncedAt).toLocaleTimeString()}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Live Sync SSE Status Pill */}
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${sseIndicator.ring}`}
            title="Server-Sent Events real-time stream"
          >
            <span className="relative flex h-2 w-2">
              {sseIndicator.ping && (
                <span
                  className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${sseIndicator.dot}`}
                />
              )}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${sseIndicator.dot}`} />
            </span>
            <Radio className="h-3.5 w-3.5 opacity-80" />
            <span>{sseIndicator.text}</span>
          </div>

          {/* Demo / Live AWS Mode Toggle */}
          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5">
            <button
              type="button"
              disabled={modeSwitching}
              onClick={() => onToggleMode(true)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                demoMode
                  ? 'bg-amber-500/20 text-amber-300 shadow-sm ring-1 ring-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Simulated AWS inventory and Cost Explorer data"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>Demo</span>
            </button>
            <button
              type="button"
              disabled={modeSwitching}
              onClick={() => onToggleMode(false)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                !demoMode
                  ? 'bg-emerald-500/20 text-emerald-300 shadow-sm ring-1 ring-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title={
                credentials?.detected
                  ? `Connected: Account ${credentials.accountId} (${credentials.source})`
                  : 'Requires local AWS credentials (~/.aws/credentials, env vars, or IAM role)'
              }
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{modeSwitching ? 'Checking...' : 'Live AWS'}</span>
            </button>
          </div>

          {/* Region Multi-Select */}
          <div className="relative" ref={regionRef}>
            <button
              type="button"
              onClick={() => setRegionOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-700 hover:bg-slate-800"
            >
              <Globe className="h-3.5 w-3.5 text-cyan-400" />
              <span>
                Regions ({selectedRegions.length}/{availableRegions.length})
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {regionOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-800 bg-slate-900 p-2 shadow-2xl">
                <div className="mb-2 flex items-center justify-between border-b border-slate-800 px-2 pb-2">
                  <span className="text-xs font-semibold text-slate-300">Active AWS Regions</span>
                  <button
                    type="button"
                    onClick={() => onChangeRegions(availableRegions)}
                    className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    Select All
                  </button>
                </div>
                <div className="space-y-1">
                  {availableRegions.map((region) => {
                    const active = selectedRegions.includes(region);
                    return (
                      <button
                        key={region}
                        type="button"
                        onClick={() => toggleRegion(region)}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-slate-800"
                      >
                        <span className="font-mono text-slate-200">{region}</span>
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            active
                              ? 'border-indigo-500 bg-indigo-500 text-white'
                              : 'border-slate-700 bg-slate-950'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Manual Refresh */}
          <button
            type="button"
            disabled={refreshing}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-700 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-indigo-400 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Syncing...' : 'Refresh'}</span>
          </button>

          {/* Export CSV / JSON */}
          <div className="relative" ref={exportRef}>
            <button
              type="button"
              disabled={exporting}
              onClick={() => setExportOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-500/25 transition hover:bg-indigo-500 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-80" />
            </button>

            {exportOpen && (
              <div className="absolute right-0 mt-2 w-44 rounded-xl border border-slate-800 bg-slate-900 p-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    onExport('csv');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition hover:bg-slate-800"
                >
                  <span>Export as CSV</span>
                  <span className="font-mono text-[10px] text-slate-400">.csv</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    onExport('json');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition hover:bg-slate-800"
                >
                  <span>Export as JSON</span>
                  <span className="font-mono text-[10px] text-slate-400">.json</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

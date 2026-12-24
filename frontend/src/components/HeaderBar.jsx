import React, { useEffect, useRef, useState } from 'react';
import {
  Menu,
  RefreshCw,
  Download,
  Globe,
  Check,
  ShieldCheck,
  FlaskConical,
  ChevronDown,
  Search,
  Building2,
  Settings,
} from 'lucide-react';

export default function HeaderBar({
  demoMode,
  credentials,
  modeSwitching,
  onToggleMode,
  sseStatus,
  availableRegions,
  selectedRegions,
  onChangeRegions,
  accountFilter,
  onChangeAccountFilter,
  availableEnvs,
  refreshing,
  onRefresh,
  exporting,
  onExport,
  onOpenCommandPalette,
  showActions = true,
  pageLabel,
  onOpenSidebar,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const menuRef = useRef(null);
  const exportRef = useRef(null);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
      if (exportRef.current && !exportRef.current.contains(e.target)) setExportOpen(false);
    }
    function handleEsc(e) {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setExportOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  function toggleRegion(region) {
    if (selectedRegions.includes(region)) {
      if (selectedRegions.length === 1) return;
      onChangeRegions(selectedRegions.filter((r) => r !== region));
    } else {
      onChangeRegions([...selectedRegions, region]);
    }
  }

  const activeAccountLabel = demoMode
    ? 'Demo'
    : `AWS ${credentials?.accountId || 'Live'}`;
  const regionLabel =
    selectedRegions.length === 1
      ? selectedRegions[0]
      : `${selectedRegions.length} regions`;

  const isStreamDegraded = sseStatus === 'reconnecting' || sseStatus === 'offline';

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--cp-border)] bg-white">
      <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
        {/* Left: open navigation (small screens) + where you are */}
        <div className="flex min-w-0 items-center gap-2.5 text-[13px]">
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label="Open navigation"
            className="cp-subcard inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-200 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="hidden text-zinc-400 sm:inline">CloudPulse</span>
          <span className="hidden text-zinc-600 sm:inline" aria-hidden="true">›</span>
          <span className="truncate font-semibold text-zinc-100">{pageLabel}</span>
          <span className={`ml-1 hidden items-center gap-1.5 rounded-lg border border-[var(--cp-border)] px-2 py-1 font-mono text-[11px] xl:inline-flex ${demoMode ? 'text-amber-300' : 'text-zinc-400'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${demoMode ? 'bg-amber-400' : 'bg-emerald-500'}`} />
            {activeAccountLabel} · {regionLabel}
            {accountFilter !== 'all' ? ` · ${accountFilter}` : ''}
          </span>
        </div>

        {/* Right: Search, Refresh, Export */}
        <div className="flex items-center gap-2">
          {isStreamDegraded && (
            <span
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-amber-300"
              role="status"
            >
              Stream {sseStatus}
            </span>
          )}

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="cp-subcard inline-flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200 sm:w-56"
            title="Open Command Palette (Ctrl+K)"
            aria-label="Search resources, IDs, or commands"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
              <span className="hidden truncate sm:inline">Search resources...</span>
            </span>
            <kbd className="hidden shrink-0 rounded border border-zinc-700 bg-[var(--cp-surface-2)] px-1.5 py-0.5 font-mono text-[11px] text-zinc-400 sm:inline">
              Ctrl+K
            </kbd>
          </button>

          {showActions && (
            <>
              <button
                type="button"
                disabled={refreshing}
                onClick={onRefresh}
                aria-label="Refresh AWS inventory and costs"
                className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-zinc-300 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">{refreshing ? 'Syncing...' : 'Refresh'}</span>
              </button>

              <div className={`relative ${exportOpen ? 'z-50' : 'z-10'}`} ref={exportRef}>
                <button
                  type="button"
                  disabled={exporting}
                  aria-expanded={exportOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    setMenuOpen(false);
                    setExportOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#18181b] px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-[#3f3f46] disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Export</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                </button>

                {exportOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 z-50 mt-1.5 w-44 rounded-xl border border-zinc-700 bg-[var(--cp-surface)] p-1.5 shadow-xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportOpen(false);
                        onExport('csv');
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-zinc-200 transition hover:bg-zinc-800"
                    >
                      <span>Export CSV</span>
                      <span className="font-mono text-[11px] text-zinc-400">.csv</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportOpen(false);
                        onExport('json');
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-zinc-200 transition hover:bg-zinc-800"
                    >
                      <span>Export JSON</span>
                      <span className="font-mono text-[11px] text-zinc-400">.json</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => {
                setExportOpen(false);
                setMenuOpen((v) => !v);
              }}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label="Settings: data source, environment and regions"
              className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-600"
            >
              <Settings className="h-3.5 w-3.5 text-zinc-300" aria-hidden="true" />
              <span className="hidden sm:inline">Settings</span>
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 z-50 mt-2 w-80 rounded-2xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] p-3 shadow-xl"
              >
                {/* Data Source Mode */}
                <div className="mb-3">
                  <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Data Source
                  </div>
                  <div className="cp-subcard grid grid-cols-2 gap-1 rounded-lg p-1">
                    <button
                      type="button"
                      disabled={modeSwitching}
                      onClick={() => onToggleMode(true)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                        demoMode
                          ? 'bg-zinc-800 text-zinc-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Demo</span>
                    </button>
                    <button
                      type="button"
                      disabled={modeSwitching}
                      onClick={() => onToggleMode(false)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                        !demoMode
                          ? 'bg-[#18181b] font-semibold text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{modeSwitching ? 'Checking...' : 'Live'}</span>
                    </button>
                  </div>
                  <div className="mt-1.5 px-2 font-mono text-[11px] text-zinc-400">
                    {demoMode
                      ? 'Simulated Organization'
                      : credentials?.accountId
                        ? `Acct ${credentials.accountId}`
                        : credentials?.source || 'SDK Default Chain'}
                  </div>
                </div>

                {/* Environment Scope */}
                <div className="mb-3 border-t border-zinc-800 pt-3">
                  <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Environment Scope</span>
                  </div>
                  <select
                    value={accountFilter}
                    onChange={(e) => onChangeAccountFilter(e.target.value)}
                    aria-label="Filter by environment"
                    className="cp-subcard w-full rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-[#0B9E84]"
                  >
                    <option value="all">All Environments</option>
                    {availableEnvs.map((envName) => (
                      <option key={envName} value={envName}>
                        {envName}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Active Regions */}
                <div className="border-t border-zinc-800 pt-3">
                  <div className="mb-1.5 flex items-center justify-between px-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>AWS Regions</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeRegions(availableRegions)}
                      className="text-[11px] font-medium text-[#087A66] hover:underline"
                    >
                      Select All
                    </button>
                  </div>
                  <div className="max-h-40 space-y-0.5 overflow-y-auto">
                    {availableRegions.map((region) => {
                      const active = selectedRegions.includes(region);
                      return (
                        <button
                          key={region}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={active}
                          onClick={() => toggleRegion(region)}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-200 transition hover:bg-zinc-800"
                        >
                          <span className="font-mono">{region}</span>
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded border ${
                              active
                                ? 'border-[#0B9E84] bg-[#18181b] text-zinc-950'
                                : 'border-zinc-600'
                            }`}
                          >
                            {active && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

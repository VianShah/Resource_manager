import React, { useEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  Download,
  Globe,
  Check,
  ShieldCheck,
  FlaskConical,
  ChevronDown,
  Search,
  Building2,
  Sparkles,
  LayoutDashboard,
  GraduationCap,
} from 'lucide-react';

function CloudPulseAwsLogo() {
  return (
    <svg
      viewBox="0 0 36 36"
      className="h-6 w-6"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M9.5 20.5h17a4.2 4.2 0 0 0 .6-8.35A6.3 6.3 0 0 0 13.8 10a4.8 4.8 0 0 0-4.3 10.5Z"
        stroke="#FF9900"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12.5 16h2.8l1.6-3.2 2.2 5.6 1.7-2.4h2.7"
        stroke="#34D399"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 25.2c5.3 3.2 11.7 3.2 17 0"
        stroke="#FF9900"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <path
        d="M24.2 24.4l2.7.5-.7 2.6"
        stroke="#FF9900"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function HeaderBar({
  demoMode,
  credentials,
  modeSwitching,
  onToggleMode,
  sseStatus,
  secondsAgo,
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
  activeView = 'command-center',
  onChangeView,
  learningStatus = null,
  onJumpToAi,
}) {
  const [regionOpen, setRegionOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const regionRef = useRef(null);
  const exportRef = useRef(null);
  const accountRef = useRef(null);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (regionRef.current && !regionRef.current.contains(e.target)) setRegionOpen(false);
      if (exportRef.current && !exportRef.current.contains(e.target)) setExportOpen(false);
      if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  function toggleRegion(region) {
    if (selectedRegions.includes(region)) {
      if (selectedRegions.length === 1) return;
      onChangeRegions(selectedRegions.filter((r) => r !== region));
    } else {
      onChangeRegions([...selectedRegions, region]);
    }
  }

  const sseIndicator = {
    connected: {
      dot: 'bg-emerald-400',
      ping: true,
      shortLabel: secondsAgo <= 2 ? 'Live' : `Live · ${secondsAgo}s`,
      label: secondsAgo <= 2 ? 'Live • Updated just now' : `Live • Updated ${secondsAgo}s ago`,
      ring: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
    },
    connecting: {
      dot: 'bg-amber-400',
      ping: true,
      shortLabel: 'Connecting',
      label: 'Connecting...',
      ring: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
    },
    reconnecting: {
      dot: 'bg-rose-400',
      ping: false,
      shortLabel: 'Retry...',
      label: 'Reconnecting...',
      ring: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
    },
  }[sseStatus] || {
    dot: 'bg-zinc-400',
    ping: false,
    shortLabel: 'Offline',
    label: 'Offline',
    ring: 'border-zinc-700 bg-zinc-800 text-zinc-300',
  };

  const activeAccountLabel = demoMode
    ? 'Demo Organization'
    : `Acct ${credentials?.accountId || 'AWS Live'}`;

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--cp-border)] bg-[#09090B]/95 backdrop-blur-md">
      <div className="h-[2px] w-full bg-gradient-to-r from-[#FF9900] via-[#FFB84D] to-[#252F3E]" />
      <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6 min-[1380px]:flex-nowrap">
        {/* Left: CloudPulse AWS Brand + Account/Env Switcher + Regions */}
        <div className="flex flex-wrap items-center gap-2 min-[1380px]:shrink-0 min-[1380px]:flex-nowrap">
          <button
            type="button"
            onClick={() => onChangeView?.('command-center')}
            className="flex items-center gap-2.5 text-left transition hover:opacity-95"
            title="CloudPulse AWS Home"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FF9900]/50 bg-[#252F3E] shadow-lg shadow-[#FF9900]/10">
              <CloudPulseAwsLogo />
            </div>
            <div className="shrink-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-base font-extrabold tracking-tight text-white sm:text-lg">
                  Cloud<span className="text-[#FF9900]">Pulse</span>
                </h1>
                <span className="inline-flex items-center gap-1 rounded border border-[#FF9900]/45 bg-[#252F3E] px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#FF9900]">
                  AWS
                </span>
                <span className="hidden rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-300 sm:inline-block">
                  Predixion AI
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                cloudpulse-org · AWS FinOps
              </p>
            </div>
          </button>

          <div className={`relative hidden sm:block ${accountOpen ? 'z-50' : 'z-10'}`} ref={accountRef}>
            <button
              type="button"
              onClick={() => {
                setRegionOpen(false);
                setExportOpen(false);
                setAccountOpen((v) => !v);
              }}
              className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-[#FF9900]/50"
            >
              <Building2 className="h-3.5 w-3.5 text-[#FF9900]" />
              <span className="font-mono text-[11px]">{activeAccountLabel}</span>
              {accountFilter !== 'all' && (
                <span className="rounded bg-[#FF9900]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#FF9900]">
                  {accountFilter}
                </span>
              )}
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            </button>

            {accountOpen && (
              <div className="absolute left-0 z-50 mt-2 w-72 rounded-xl border border-zinc-700/90 bg-[#111114] p-2 shadow-[0_20px_50px_rgba(0,0,0,0.85)]">
                <div className="border-b border-zinc-800 px-2 py-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Account / Environment Scope
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-zinc-400">
                    {demoMode
                      ? 'Simulated Organization Sandbox'
                      : credentials?.source || 'SDK Default Credential Chain'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onChangeAccountFilter('all');
                    setAccountOpen(false);
                  }}
                  className={`mt-1 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-zinc-800/60 ${
                    accountFilter === 'all' ? 'text-[#FF9900]' : 'text-zinc-200'
                  }`}
                >
                  <span>All Environments ({activeAccountLabel})</span>
                  {accountFilter === 'all' && <Check className="h-3.5 w-3.5" />}
                </button>
                {availableEnvs.map((envName) => (
                  <button
                    key={envName}
                    type="button"
                    onClick={() => {
                      onChangeAccountFilter(envName);
                      setAccountOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-zinc-800/60 ${
                      accountFilter === envName ? 'text-[#FF9900]' : 'text-zinc-200'
                    }`}
                  >
                    <span className="font-mono">{envName}</span>
                    {accountFilter === envName && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className={`relative ${regionOpen ? 'z-50' : 'z-10'}`} ref={regionRef}>
            <button
              type="button"
              onClick={() => {
                setAccountOpen(false);
                setExportOpen(false);
                setRegionOpen((v) => !v);
              }}
              className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-[#FF9900]/50"
            >
              <Globe className="h-3.5 w-3.5 text-cyan-400" />
              <span className="font-mono text-[11px]">
                {selectedRegions.length === 1
                  ? selectedRegions[0]
                  : `Regions (${selectedRegions.length}/${availableRegions.length})`}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            </button>

            {regionOpen && (
              <div className="absolute left-0 z-50 mt-2 w-64 rounded-xl border border-zinc-700/90 bg-[#111114] p-2 shadow-[0_20px_50px_rgba(0,0,0,0.85)]">
                <div className="mb-2 flex items-center justify-between border-b border-zinc-800 px-2 pb-2">
                  <span className="text-xs font-semibold text-zinc-200">Active AWS Regions</span>
                  <button
                    type="button"
                    onClick={() => onChangeRegions(availableRegions)}
                    className="text-[11px] font-medium text-[#FF9900] hover:underline"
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
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-200 transition hover:bg-zinc-800/50"
                      >
                        <span className="font-mono">{region}</span>
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            active
                              ? 'border-[#FF9900] bg-[#FF9900] text-[#252F3E]'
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
            )}
          </div>
        </div>

        {/* Center: Command Palette Trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="cp-subcard inline-flex shrink-0 items-center justify-between gap-2 overflow-hidden rounded-xl px-3 py-1.5 text-xs text-zinc-400 transition hover:border-[#FF9900]/50 hover:text-zinc-100 lg:w-[196px] 2xl:w-[240px]"
          title="Open Command Palette (Ctrl+K)"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#FF9900]" />
            <span className="hidden truncate 2xl:inline">Search resources, IDs...</span>
            <span className="hidden truncate lg:inline 2xl:hidden">Search AWS...</span>
            <span className="truncate lg:hidden">Search</span>
          </span>
          <kbd className="shrink-0 rounded border border-zinc-700 bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
            Ctrl+K
          </kbd>
        </button>

        {/* Right: SSE Live Indicator, AI Jump, Demo/Live Mode, Refresh, Export */}
        <div className="flex flex-wrap items-center gap-1.5 min-[1380px]:shrink-0 min-[1380px]:flex-nowrap">
          <div
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-medium ${sseIndicator.ring}`}
            title={`Server-Sent Events real-time stream · ${sseIndicator.label}`}
          >
            <span className="relative flex h-2 w-2 shrink-0">
              {sseIndicator.ping && (
                <span
                  className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${sseIndicator.dot}`}
                />
              )}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${sseIndicator.dot}`} />
            </span>
            <span className="whitespace-nowrap font-mono tabular-nums">{sseIndicator.shortLabel}</span>
          </div>

          <button
            type="button"
            onClick={() => onJumpToAi?.()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1.5 text-xs font-medium text-violet-300 transition hover:bg-violet-500/20"
            title="Jump to AI FinOps Predictor & Copilot"
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-400" />
            <span className="hidden md:inline">AI FinOps</span>
          </button>

          <div className="cp-subcard inline-flex items-center rounded-lg p-0.5">
            <button
              type="button"
              disabled={modeSwitching}
              onClick={() => onToggleMode(true)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                demoMode
                  ? 'bg-[#FF9900]/20 text-[#FF9900] ring-1 ring-[#FF9900]/40'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>Demo</span>
            </button>
            <button
              type="button"
              disabled={modeSwitching}
              onClick={() => onToggleMode(false)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                !demoMode
                  ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
              title={
                credentials?.detected
                  ? `Connected: Account ${credentials.accountId} (${credentials.source})`
                  : 'Requires local AWS credentials'
              }
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{modeSwitching ? 'Checking...' : 'Live AWS'}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={onRefresh}
            className="cp-subcard inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-[#FF9900]/50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#FF9900] ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{refreshing ? 'Syncing...' : 'Refresh'}</span>
          </button>

          <div className={`relative ${exportOpen ? 'z-50' : 'z-10'}`} ref={exportRef}>
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                setAccountOpen(false);
                setRegionOpen(false);
                setExportOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF9900] px-3 py-1.5 text-xs font-bold text-[#252F3E] shadow-sm transition hover:bg-[#ffad33] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-80" />
            </button>

            {exportOpen && (
              <div className="absolute right-0 z-50 mt-2 w-44 rounded-xl border border-zinc-700/90 bg-[#111114] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.85)]">
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    onExport('csv');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-zinc-200 transition hover:bg-zinc-800/50"
                >
                  <span>Export as CSV</span>
                  <span className="font-mono text-[10px] text-zinc-400">.csv</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    onExport('json');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-zinc-200 transition hover:bg-zinc-800/50"
                >
                  <span>Export as JSON</span>
                  <span className="font-mono text-[10px] text-zinc-400">.json</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* AWS Navigation Strip: Switch seamlessly between Command Center and AWS Learning Center */}
      <div className="border-t border-zinc-800/80 bg-[#252F3E]/30">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-2 px-4 py-1.5 sm:px-6">
          <nav className="flex items-center gap-1.5" aria-label="CloudPulse Views">
            <button
              type="button"
              onClick={() => onChangeView?.('command-center')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                activeView === 'command-center'
                  ? 'border border-[#FF9900]/50 bg-[#252F3E] text-[#FF9900] shadow-sm'
                  : 'border border-transparent text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100'
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              <span>AWS Command Center</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeView?.('learning-center')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                activeView === 'learning-center'
                  ? 'border border-[#FF9900]/50 bg-[#252F3E] text-[#FF9900] shadow-sm'
                  : 'border border-transparent text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100'
              }`}
            >
              <GraduationCap className="h-3.5 w-3.5" />
              <span>AWS Learning Center</span>
              <span
                className={`ml-0.5 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                  learningStatus?.enabled
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {learningStatus?.enabled ? 'LLM Ready' : 'Search'}
              </span>
            </button>
          </nav>

          <div className="hidden items-center gap-2.5 font-mono text-[10px] text-zinc-400 md:flex">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold ${
                demoMode
                  ? 'bg-[#FF9900]/15 text-[#FF9900] ring-1 ring-[#FF9900]/30'
                  : 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30'
              }`}
              title={
                demoMode
                  ? 'Simulated AWS Organization preview. Switch to Live AWS above to connect local credentials.'
                  : `Account ${credentials?.accountId || 'Connected'} · ${credentials?.source || 'SDK Default Chain'}`
              }
            >
              {demoMode
                ? 'DEMO_MODE'
                : `LIVE AWS · ${credentials?.accountId || 'Connected'}`}
            </span>
            {credentials && !demoMode && (
              <span className="hidden lg:inline text-zinc-400">
                {credentials.detected ? 'SDK Verified' : 'No Local Credentials'}
              </span>
            )}
            <span className="text-zinc-700">|</span>
            <span>
              Learning AI:{' '}
              <strong className={learningStatus?.enabled ? 'text-emerald-400' : 'text-amber-300'}>
                {learningStatus?.enabled
                  ? `${learningStatus.provider} (${learningStatus.model})`
                  : 'Search Mode'}
              </strong>
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}

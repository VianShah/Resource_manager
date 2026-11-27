import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  Info,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';

import {
  fetchHealth,
  fetchResources,
  fetchCosts,
  fetchBilling,
  fetchDeployments,
  fetchInsights,
  fetchProducts,
  fetchRecentEvents,
  fetchLearningStatus,
  triggerResourceAction,
  reassignResourceProduct,
  setAppMode,
} from './api/client.js';
import { downloadExport } from './utils/exportUtils.js';
import { useCloudPulseStream } from './hooks/useCloudPulseStream.js';

import HeaderBar from './components/HeaderBar.jsx';
import KpiCards from './components/KpiCards.jsx';
import CostCharts from './components/CostCharts.jsx';
import AiInsightsPanel from './components/AiInsightsPanel.jsx';
import ResourceTable from './components/ResourceTable.jsx';
import ResourceDrawer from './components/ResourceDrawer.jsx';
import ActionModal from './components/ActionModal.jsx';
import EventStream from './components/EventStream.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import AwsLearningCenter from './components/AwsLearningCenter.jsx';
import ProductPortfolioCards from './components/ProductPortfolioCards.jsx';
import VendorsPanel from './components/VendorsPanel.jsx';
import { timeAgo, istStamp } from './utils/timeAgo.js';

const SSO_ERROR_RE =
  /token is expired|sso session|expiredtoken|invalidclienttokenid|credentialsprovidererror|unable to load credentials|could not load credentials/i;

function getSsoLoginCommand(credentials) {
  const source = String(credentials?.source || '');
  const match =
    source.match(/AWS_PROFILE=([A-Za-z0-9._-]+)/i) ||
    source.match(/profile[:\s(]+([A-Za-z0-9._-]+-\d{12})/i) ||
    source.match(/\(([^)]+)\)/);
  const profile = match?.[1]?.trim();
  if (profile && !/default chain|sdk|environment/i.test(profile)) {
    return `aws sso login --profile ${profile}`;
  }
  return 'aws sso login';
}

function buildAwsErrorBanner(errors, credentials) {
  const normalized = (errors || []).filter((e) => e && e.message);
  if (normalized.length === 0) return null;

  const ssoErrors = normalized.filter((e) => SSO_ERROR_RE.test(String(e.message)));
  const otherErrors = normalized.filter((e) => !SSO_ERROR_RE.test(String(e.message)));

  if (ssoErrors.length > 0) {
    const affectedServices = Array.from(
      new Set(ssoErrors.map((e) => String(e.service || 'AWS').toUpperCase()))
    );
    const cliCommand = getSsoLoginCommand(credentials);
    const extraNote =
      otherErrors.length > 0
        ? ` Additional warnings: ${otherErrors
            .slice(0, 2)
            .map((e) => `${String(e.service || '').toUpperCase()}: ${e.message}`)
            .join(' · ')}`
        : '';
    return {
      type: 'warning',
      ssoExpired: true,
      services: affectedServices,
      cliCommand,
      title: 'AWS SSO Session Expired',
      message: `Your local AWS SSO token has expired for ${affectedServices.join(', ')}. Refresh your session in a terminal and click Retry, or switch to Demo Mode to explore CloudPulse right away.${extraNote}`,
    };
  }

  const deduped = [];
  const seenMsg = new Set();
  for (const e of otherErrors) {
    const key = `${e.service || ''}:${e.message}`;
    if (!seenMsg.has(key)) {
      seenMsg.add(key);
      deduped.push(`${String(e.service || 'AWS').toUpperCase()}: ${e.message}`);
    }
  }
  return {
    type: 'warning',
    message: `Partial discovery warning (${deduped.length}): ${deduped.slice(0, 3).join(' · ')}${
      deduped.length > 3 ? ` (+${deduped.length - 3} more)` : ''
    }`,
  };
}

export default function App() {
  const [activeView, setActiveView] = useState('command-center');
  const [learningStatus, setLearningStatus] = useState(null);
  const [productSummary, setProductSummary] = useState(null);
  const [productFilter, setProductFilter] = useState('all');
  const [demoMode, setDemoMode] = useState(true);
  const [credentials, setCredentials] = useState(null);
  const [snapshots, setSnapshots] = useState(null); // when each kind of live data was last captured (demo mode replays these)
  const [availableRegions, setAvailableRegions] = useState([
    'ap-south-1',
    'us-east-1',
    'us-west-2',
    'eu-west-1',
  ]);
  const [selectedRegions, setSelectedRegions] = useState(['ap-south-1']);

  const [resources, setResources] = useState([]);
  const [costs, setCosts] = useState(null);
  const [billing, setBilling] = useState(null);
  const [deployments, setDeployments] = useState([]);
  const [insights, setInsights] = useState(null);
  const [excludeCredits, setExcludeCredits] = useState(true);
  const [events, setEvents] = useState([]);

  const [loadingResources, setLoadingResources] = useState(true);
  const [refreshingCosts, setRefreshingCosts] = useState(false);
  const [modeSwitching, setModeSwitching] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Filter states
  const [accountFilter, setAccountFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [quickFilter, setQuickFilter] = useState('all');

  // Modals, drawers, palette & toasts
  const [commandOpen, setCommandOpen] = useState(false);
  const [modalState, setModalState] = useState(null);
  const [inspectedResource, setInspectedResource] = useState(null);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [banner, setBanner] = useState(null);
  const [copiedCli, setCopiedCli] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Global Cmd+K / Ctrl+K shortcut opens Command Palette
  useEffect(() => {
    function handleKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const pushEvent = useCallback((evt) => {
    setEvents((prev) => [evt, ...prev].slice(0, 40));
  }, []);

  const pushToast = useCallback((toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, ...toast }].slice(-4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadInsights = useCallback(
    async ({ regions = selectedRegions, nextExcludeCredits = excludeCredits } = {}) => {
      try {
        const data = await fetchInsights({ regions, excludeCredits: nextExcludeCredits });
        setInsights(data);
      } catch {
        // Non-fatal if insights endpoint is still initializing
      }
    },
    [selectedRegions, excludeCredits]
  );

  const loadProducts = useCallback(
    async ({ regions = selectedRegions, nextExcludeCredits = excludeCredits } = {}) => {
      try {
        const data = await fetchProducts({ regions, excludeCredits: nextExcludeCredits });
        setProductSummary(data);
      } catch {
        // Non-fatal if product summary is initializing
      }
    },
    [selectedRegions, excludeCredits]
  );

  const loadBilling = useCallback(async ({ forceRefresh = false } = {}) => {
    try {
      const data = await fetchBilling({ forceRefresh });
      setBilling(data);
    } catch {
      // Non-fatal if billing endpoint fails
    }
  }, []);

  const loadDeployments = useCallback(
    async ({ regions = selectedRegions } = {}) => {
      try {
        const data = await fetchDeployments({ regions });
        setDeployments(data.deployments || []);
      } catch {
        // Non-fatal if deployments endpoint fails
      }
    },
    [selectedRegions]
  );

  const loadResources = useCallback(
    async ({ regions = selectedRegions, notify = false, creds = credentials } = {}) => {
      setLoadingResources(true);
      try {
        const data = await fetchResources({ regions, notify });
        setResources(data.resources || []);
        if (data.productSummary) {
          setProductSummary((prev) => prev || data.productSummary);
        }
        if (data.meta?.errors?.length > 0) {
          setBanner(buildAwsErrorBanner(data.meta.errors, creds));
        } else {
          setBanner((prev) => (prev?.ssoExpired ? null : prev));
        }
      } catch (err) {
        setBanner(
          SSO_ERROR_RE.test(String(err.message))
            ? buildAwsErrorBanner([{ service: 'AWS', message: err.message }], creds)
            : { type: 'error', message: err.message }
        );
      } finally {
        setLoadingResources(false);
      }
    },
    [selectedRegions, credentials]
  );

  const loadCosts = useCallback(
    async ({ forceRefresh = false, nextExcludeCredits = excludeCredits, creds = credentials } = {}) => {
      setRefreshingCosts(true);
      try {
        const data = await fetchCosts({
          forceRefresh,
          excludeCredits: nextExcludeCredits,
        });
        setCosts(data);
      } catch (err) {
        if (SSO_ERROR_RE.test(String(err.message))) {
          setBanner((prev) => {
            if (prev?.ssoExpired) {
              const services = Array.from(new Set([...(prev.services || []), 'Cost Explorer']));
              return {
                ...prev,
                services,
                message: `Your local AWS SSO token has expired for ${services.join(', ')}. Refresh your session in a terminal and click Retry, or switch to Demo Mode to explore CloudPulse right away.`,
              };
            }
            return buildAwsErrorBanner(
              [{ service: 'Cost Explorer', message: err.message }],
              creds
            );
          });
        } else {
          setBanner({ type: 'error', message: `Cost Explorer: ${err.message}` });
        }
      } finally {
        setRefreshingCosts(false);
      }
    },
    [excludeCredits, credentials]
  );

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const health = await fetchHealth();
        if (!active) return;
        setDemoMode(Boolean(health.demoMode));
        setCredentials(health.credentials || null);
        setSnapshots(health.snapshots || null);
        if (health.learningCenterLlm) {
          setLearningStatus(health.learningCenterLlm);
        } else {
          fetchLearningStatus().then((st) => active && setLearningStatus(st)).catch(() => {});
        }
        if (health.availableRegions?.length) {
          setAvailableRegions(health.availableRegions);
        }
        const initialRegions = health.defaultRegions?.length
          ? health.defaultRegions
          : ['us-east-1', 'us-west-2', 'eu-west-1', 'ap-south-1'];
        setSelectedRegions(initialRegions);

        const [recentResp] = await Promise.all([
          fetchRecentEvents().catch(() => ({ events: [] })),
          loadResources({ regions: initialRegions, creds: health.credentials || null }),
          loadCosts({ forceRefresh: false, creds: health.credentials || null }),
          loadBilling({ forceRefresh: false }),
          loadDeployments({ regions: initialRegions }),
          loadInsights({ regions: initialRegions }),
          loadProducts({ regions: initialRegions }),
        ]);
        if (active && recentResp?.events) {
          setEvents(recentResp.events);
        }
      } catch (err) {
        if (active) {
          setBanner({ type: 'error', message: `Failed to connect to backend: ${err.message}` });
          setLoadingResources(false);
        }
      }
    }
    bootstrap();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResourceUpdated = useCallback(
    (payload) => {
      pushEvent(payload);
      setResources((prev) =>
        prev.map((item) => {
          if (item.id === payload.resourceId && item.service === payload.service) {
            return {
              ...item,
              status: payload.status,
              ...(payload.resource || {}),
            };
          }
          return item;
        })
      );
      setInspectedResource((curr) => {
        if (curr && curr.id === payload.resourceId && curr.service === payload.service) {
          return { ...curr, status: payload.status, ...(payload.resource || {}) };
        }
        return curr;
      });
      if (payload.action === 'reassign-product' && payload.product) {
        pushToast({
          title: `${payload.resourceId} assigned to ${payload.product}`,
          detail: `${payload.region || ''} · Live SSE update`,
        });
      } else if (['running', 'stopped'].includes(String(payload.status || '').toLowerCase())) {
        pushToast({
          title: `${payload.resourceId} is now ${payload.status}`,
          detail: `${payload.region || ''} · Live SSE update`,
        });
      }
    },
    [pushEvent, pushToast]
  );

  const handleModeChanged = useCallback(
    (payload) => {
      pushEvent(payload);
      setDemoMode(Boolean(payload.demoMode));
    },
    [pushEvent]
  );

  const { sseStatus, secondsAgo } = useCloudPulseStream({
    onConnected: pushEvent,
    onResourceUpdated: handleResourceUpdated,
    onInventorySynced: pushEvent,
    onModeChanged: handleModeChanged,
  });

  const availableEnvs = useMemo(() => {
    const envs = new Set();
    for (const r of resources) {
      const val = r.tags?.Environment || r.tags?.Env || r.tags?.Stage;
      if (val) envs.add(val);
    }
    return Array.from(envs).sort();
  }, [resources]);

  const scopedResources = useMemo(() => {
    if (accountFilter === 'all') return resources;
    return resources.filter(
      (r) => (r.tags?.Environment || r.tags?.Env || r.tags?.Stage) === accountFilter
    );
  }, [resources, accountFilter]);

  async function handleToggleMode(targetDemoMode) {
    if (targetDemoMode === demoMode) return;
    setModeSwitching(true);
    setBanner(null);
    try {
      const result = await setAppMode(targetDemoMode);
      setDemoMode(Boolean(result.demoMode));
      setCredentials(result.credentials);
      setSnapshots(result.snapshots || null);
      setAccountFilter('all');
      setProductFilter('all');
      setBanner({
        type: 'success',
        message: result.demoMode
          ? 'Switched to Demo Mode (simulated AWS resources & Cost Explorer).'
          : `Connected to Live AWS Account ${result.credentials.accountId} via ${result.credentials.source}.`,
      });
      await Promise.all([
        loadResources({ regions: selectedRegions, notify: true }),
        loadCosts({ forceRefresh: false }),
        loadBilling({ forceRefresh: false }),
        loadDeployments({ regions: selectedRegions }),
        loadInsights({ regions: selectedRegions }),
        loadProducts({ regions: selectedRegions }),
      ]);
    } catch (err) {
      setBanner({ type: 'error', message: err.message });
    } finally {
      setModeSwitching(false);
    }
  }

  async function handleChangeRegions(nextRegions) {
    setSelectedRegions(nextRegions);
    setRegionFilter('all');
    await Promise.all([
      loadResources({ regions: nextRegions, notify: true }),
      loadDeployments({ regions: nextRegions }),
      loadInsights({ regions: nextRegions }),
      loadProducts({ regions: nextRegions }),
    ]);
  }

  function handleToggleExcludeCredits(nextValue) {
    setExcludeCredits(nextValue);
    loadCosts({ forceRefresh: false, nextExcludeCredits: nextValue });
    loadInsights({ regions: selectedRegions, nextExcludeCredits: nextValue });
    loadProducts({ regions: selectedRegions, nextExcludeCredits: nextValue });
  }

  async function handleReassignProduct(resource, nextProduct) {
    try {
      const resp = await reassignResourceProduct({
        service: resource.service,
        id: resource.id,
        product: nextProduct,
        region: resource.region,
      });
      if (resp?.resource) {
        setResources((prev) =>
          prev.map((item) =>
            item.service === resource.service && item.id === resource.id ? resp.resource : item
          )
        );
        setInspectedResource((curr) =>
          curr && curr.service === resource.service && curr.id === resource.id ? resp.resource : curr
        );
      }
      await loadProducts({ regions: selectedRegions });
      if (resp?.awsTagWarning) {
        setBanner({ type: 'info', message: resp.awsTagWarning });
      }
    } catch (err) {
      setBanner({ type: 'error', message: err.message });
    }
  }

  async function handleConfirmAction(resource, action) {
    setActionSubmitting(true);
    try {
      await triggerResourceAction({
        service: resource.service,
        id: resource.id,
        action,
        region: resource.region,
      });
      setModalState(null);
      setBanner({
        type: 'info',
        message: `Triggered "${action}" on ${resource.name} (${resource.id}). Streaming live state via SSE...`,
      });
    } catch (err) {
      setBanner({ type: 'error', message: err.message });
    } finally {
      setActionSubmitting(false);
    }
  }

  async function handleExport(format) {
    setExporting(true);
    try {
      await downloadExport({
        format,
        regions: regionFilter !== 'all' ? [regionFilter] : selectedRegions,
        services: serviceFilter !== 'all' ? [serviceFilter] : [],
        product: productFilter,
        search: searchQuery,
        status: statusFilter,
      });
    } catch (err) {
      setBanner({ type: 'error', message: err.message });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="min-h-screen text-zinc-100">
      <HeaderBar
        demoMode={demoMode}
        credentials={credentials}
        modeSwitching={modeSwitching}
        onToggleMode={handleToggleMode}
        sseStatus={sseStatus}
        secondsAgo={secondsAgo}
        availableRegions={availableRegions}
        selectedRegions={selectedRegions}
        onChangeRegions={handleChangeRegions}
        accountFilter={accountFilter}
        onChangeAccountFilter={setAccountFilter}
        availableEnvs={availableEnvs}
        refreshing={loadingResources}
        onRefresh={() =>
          Promise.all([
            loadResources({ regions: selectedRegions, notify: true }),
            loadCosts({ forceRefresh: false }),
            loadBilling({ forceRefresh: false }),
            loadDeployments({ regions: selectedRegions }),
            loadInsights({ regions: selectedRegions }),
            loadProducts({ regions: selectedRegions }),
          ])
        }
        exporting={exporting}
        onExport={handleExport}
        onOpenCommandPalette={() => setCommandOpen(true)}
        activeView={activeView}
        onChangeView={setActiveView}
        learningStatus={learningStatus}
        onJumpToAi={() => {
          setActiveView('command-center');
          setTimeout(() => document.getElementById('ai-copilot')?.scrollIntoView({ behavior: 'smooth' }), 60);
        }}
      />

      <main className="mx-auto max-w-[1520px] space-y-5 px-4 py-4 sm:px-6">
        {demoMode && (
          <div
            role="status"
            data-testid="demo-banner"
            className="flex flex-wrap items-start gap-2.5 rounded-xl border border-[#E8A838]/40 bg-[#E8A838]/10 px-4 py-3 text-xs leading-relaxed text-amber-100"
          >
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-[#E8A838]" />
            <div>
              <span className="font-semibold text-white">Demo mode: showing your last live numbers, not simulated ones.</span>{' '}
              {[
                ['AWS costs', costs?.fromSnapshot ? costs.snapshotAt : null],
                ['AWS inventory', snapshots?.inventory],
                ['Company services', snapshots?.vendors],
              ]
                .map(([label, at]) => (at ? `${label} captured ${timeAgo(at)}` : `${label}: no live capture yet`))
                .join(' · ')}
              . Live data is saved every time Live AWS is on; switch to Live AWS to refresh it. Start, stop and retag are disabled while replaying.
              {costs && !costs.fromSnapshot && (
                <span className="mt-1 block text-amber-200">
                  No live AWS costs have been captured yet, so the AWS numbers below are the built-in simulation. Switch to Live AWS once to capture real ones.
                </span>
              )}
              {costs?.snapshotAt && (
                <span className="ml-1 text-amber-200/70" title={istStamp(costs.snapshotAt)}>(AWS costs at {istStamp(costs.snapshotAt)})</span>
              )}
            </div>
          </div>
        )}
        {banner && (
          <div
            className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              banner.type === 'error'
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                : banner.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : banner.type === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                    : 'border-[#FF9900]/30 bg-[#FF9900]/10 text-[#FF9900]'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              {banner.type === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : banner.type === 'info' ? (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#FF9900]" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                {banner.title && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">{banner.title}</span>
                    {banner.services?.length > 0 && (
                      <span className="rounded border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        {banner.services.join(' · ')}
                      </span>
                    )}
                  </div>
                )}
                <p className="leading-relaxed">{banner.message}</p>
                {banner.ssoExpired && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(banner.cliCommand);
                        setCopiedCli(true);
                        setTimeout(() => setCopiedCli(false), 1800);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#09090B] px-2.5 py-1 font-mono text-[11px] text-zinc-200 transition hover:border-[#FF9900]/60"
                      title="Copy AWS SSO login command"
                    >
                      <Terminal className="h-3 w-3 text-[#FF9900]" />
                      <span>{banner.cliCommand}</span>
                      {copiedCli ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3 text-zinc-400" />
                      )}
                    </button>
                    {!demoMode && (
                      <button
                        type="button"
                        disabled={modeSwitching}
                        onClick={() => handleToggleMode(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF9900] px-2.5 py-1 text-[11px] font-bold text-[#252F3E] transition hover:bg-[#ffad33] disabled:opacity-50"
                      >
                        <FlaskConical className="h-3 w-3" />
                        <span>Switch to Demo Mode</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={loadingResources}
                      onClick={() =>
                        Promise.all([
                          loadResources({ regions: selectedRegions, notify: true }),
                          loadCosts({ forceRefresh: false }),
                          loadInsights({ regions: selectedRegions }),
                          loadProducts({ regions: selectedRegions }),
                        ])
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-zinc-500 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingResources ? 'animate-spin' : ''}`} />
                      <span>Retry</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="rounded p-0.5 opacity-75 hover:opacity-100"
              aria-label="Dismiss alert"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {activeView === 'vendors' ? (
          <VendorsPanel costs={costs} demoMode={demoMode} />
        ) : activeView === 'learning-center' ? (
          <AwsLearningCenter
            initialStatus={learningStatus}
            onStatusChange={setLearningStatus}
          />
        ) : (
          <>
            <ProductPortfolioCards
              productSummary={productSummary}
              costs={costs}
              resources={scopedResources}
              selectedProduct={productFilter}
              onSelectProduct={setProductFilter}
              onInspectResource={(resource) => setInspectedResource(resource)}
              onOpenActionModal={(resource, action) => setModalState({ resource, action })}
              onReassignProduct={handleReassignProduct}
            />

            <KpiCards
              costs={costs}
              resources={
                productFilter === 'all'
                  ? scopedResources
                  : scopedResources.filter((r) => (r.product || 'Extras') === productFilter)
              }
              selectedRegions={selectedRegions}
              refreshingCosts={refreshingCosts}
              onForceRefreshCosts={() => {
                loadCosts({ forceRefresh: true });
                loadBilling({ forceRefresh: true });
                loadInsights({ regions: selectedRegions });
                loadProducts({ regions: selectedRegions });
              }}
            />

            <CostCharts
              costs={costs}
              billing={billing}
              insights={insights}
              resources={scopedResources}
              productSummary={productSummary}
              selectedProduct={productFilter}
              onSelectProduct={setProductFilter}
              excludeCredits={excludeCredits}
              onToggleExcludeCredits={handleToggleExcludeCredits}
              activeServiceFilter={serviceFilter}
              onSelectServiceFilter={setServiceFilter}
            />

            <AiInsightsPanel
              insights={insights}
              resources={scopedResources}
              selectedRegions={selectedRegions}
              excludeCredits={excludeCredits}
              onInspectResource={(resource) => setInspectedResource(resource)}
            />

            <ResourceTable
              resources={scopedResources}
              loading={loadingResources}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              productFilter={productFilter}
              onProductFilterChange={setProductFilter}
              serviceFilter={serviceFilter}
              onServiceFilterChange={setServiceFilter}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              regionFilter={regionFilter}
              onRegionFilterChange={setRegionFilter}
              quickFilter={quickFilter}
              onQuickFilterChange={setQuickFilter}
              onOpenActionModal={(resource, action) => setModalState({ resource, action })}
              onInspectResource={(resource) => setInspectedResource(resource)}
              onReassignProduct={handleReassignProduct}
            />

            <EventStream events={events} deployments={deployments} onClear={() => setEvents([])} />
          </>
        )}
      </main>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        resources={scopedResources}
        demoMode={demoMode}
        onInspectResource={(resource) => {
          setActiveView('command-center');
          setInspectedResource(resource);
        }}
        onFilterService={(svc) => {
          setActiveView('command-center');
          setServiceFilter(svc);
        }}
        onSelectProduct={(prod) => {
          setActiveView('command-center');
          setProductFilter(prod);
        }}
        onToggleMode={handleToggleMode}
        onRefresh={() =>
          Promise.all([
            loadResources({ regions: selectedRegions, notify: true }),
            loadCosts({ forceRefresh: false }),
            loadBilling({ forceRefresh: false }),
            loadDeployments({ regions: selectedRegions }),
            loadInsights({ regions: selectedRegions }),
            loadProducts({ regions: selectedRegions }),
          ])
        }
        onExport={handleExport}
        onJumpToAi={() => {
          setActiveView('command-center');
          setTimeout(() => document.getElementById('ai-copilot')?.scrollIntoView({ behavior: 'smooth' }), 60);
        }}
        onOpenLearningCenter={() => setActiveView('learning-center')}
      />

      <ResourceDrawer
        resource={inspectedResource}
        demoMode={demoMode}
        events={events}
        onClose={() => setInspectedResource(null)}
        onOpenActionModal={(resource, action) => setModalState({ resource, action })}
        onReassignProduct={handleReassignProduct}
      />

      <ActionModal
        modalState={modalState}
        demoMode={demoMode}
        submitting={actionSubmitting}
        onClose={() => setModalState(null)}
        onConfirm={handleConfirmAction}
      />

      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="cp-card flex items-start justify-between gap-2 rounded-xl border-emerald-500/40 px-3.5 py-2.5 text-xs shadow-2xl"
            >
              <div>
                <div className="font-semibold text-emerald-400">{t.title}</div>
                <div className="mt-0.5 font-mono text-[11px] text-zinc-400">{t.detail}</div>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                className="text-zinc-400 hover:text-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

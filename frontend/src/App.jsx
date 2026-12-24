import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  triggerResourceAction,
  reassignResourceProduct,
  setAppMode,
  fetchTenants,
  fetchClients,
  fetchVendors,
  preloadTenants,
  clearCache,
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
import ProductPortfolioCards from './components/ProductPortfolioCards.jsx';
import VendorsPanel from './components/VendorsPanel.jsx';
import ClientBurnPanel from './components/ClientBurnPanel.jsx';
import TenantPanel, { defaultRange } from './components/TenantPanel.jsx';
import Sidebar from './components/Sidebar.jsx';
import ClientTabs from './components/ClientTabs.jsx';
import DateRange from './components/DateRange.jsx';
import MonthSwitch from './components/MonthSwitch.jsx';
import { monthChoices } from './utils/months.js';
import { timeAgo, istStamp } from './utils/timeAgo.js';
import { SSO_ERROR_RE, buildAwsErrorBanner, describeAwsError } from './utils/awsErrors.js';

const PAGES = {
  overview: { label: 'Overview', sub: 'Spend across every client, product and AWS service.' },
  clients: { label: 'Clients', sub: 'Every client side by side. Pick one for its costs, collections and campaigns.' },
  products: { label: 'Products', sub: 'AWS cost per product, day by day.' },
  aws: { label: 'AWS & Fleet', sub: 'Account-wide AWS spend, running resources and controls.' },
  services: { label: 'Individual services', sub: 'Sarvam, Vobiz, Voiz, LiveKit and the rest, one by one.' },
};
/** The page lives in the address (#client/<id>), so a client page can be bookmarked and Back works. */
const pageFromHash = () => {
  const id = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
  return PAGES[id] || /^client\/[\w-]+$/.test(id) ? id : 'overview';
};

export default function App() {
  const [page, setPageState] = useState(pageFromHash);
  const setPage = useCallback((id) => {
    window.location.hash = id;
    setPageState(id);
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const onHash = () => setPageState(pageFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [tenants, setTenants] = useState([]);
  const [tenantsNote, setTenantsNote] = useState('Loading clients…');
  const [clientRange, setClientRange] = useState(defaultRange);
  const [refreshKey, setRefreshKey] = useState(0); // Refresh: forget kept answers and load every page's data again
  const forgetKept = () => {
    clearCache();
    setRefreshKey((n) => n + 1);
  };
  const [ready, setReady] = useState(false); // the server has said whether this is live or demo
  const [demoDetailsOpen, setDemoDetailsOpen] = useState(false);
  const [productSummary, setProductSummary] = useState(null);
  const [month, setMonth] = useState(() => monthChoices().current);
  const [day, setDay] = useState(null); // YYYY-MM-DD (IST) when one day is picked (or the first day of a range)
  const [dayTo, setDayTo] = useState(null); // last day of a range (included); null = one day
  const [productFilter, setProductFilter] = useState('all');
  const [demoMode, setDemoMode] = useState(true);
  const [credentials, setCredentials] = useState(null);
  const [setupMissing, setSetupMissing] = useState([]); // hosted: settings that are missing, so empty numbers are explained
  const [snapshots, setSnapshots] = useState(null); // when each kind of live data was last captured (demo mode replays these)
  // Hosted (Render) vs a developer laptop: decides whether AWS problems are explained as "add keys in Render" or "run aws sso login".
  const hostedRef = useRef(false);
  const [hosted, setHosted] = useState(false);
  const [awsCostError, setAwsCostError] = useState(null);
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

  // Client list for the sidebar, with each client's cost in the chosen dates.
  useEffect(() => {
    if (!ready) return undefined;
    if (demoMode) {
      setTenants([]);
      setTenantsNote('Client pages need live data. Open Settings and choose Live.');
      return undefined;
    }
    let live = true;
    setTenantsNote((prev) => (prev === null ? null : 'Loading clients…'));
    // Everything the other pages need is asked for now, so clicking a tab does not wait.
    fetchClients({ month: monthChoices().current }).catch(() => {});
    fetchClients({ date: clientRange.from, to: clientRange.to === clientRange.from ? null : clientRange.to }).catch(() => {});
    fetchVendors().catch(() => {});
    fetchTenants(clientRange)
      .then((r) => {
        if (!live) return;
        setTenants(r.tenants || []);
        preloadTenants((r.tenants || []).map((t) => t.id), clientRange);
        setTenantsNote(r.tenants?.length ? null : 'No clients set up yet.');
      })
      .catch((e) => live && setTenantsNote(`Clients could not be loaded: ${e.message}`));
    return () => { live = false; };
  }, [ready, demoMode, clientRange, refreshKey]);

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
    async ({ regions = selectedRegions, nextExcludeCredits = excludeCredits, targetMonth = month } = {}) => {
      try {
        const pastMonth = targetMonth && targetMonth !== monthChoices().current ? targetMonth : null;
        const data = await fetchProducts({ regions, excludeCredits: nextExcludeCredits, month: pastMonth });
        setProductSummary(data);
      } catch {
        // Non-fatal if product summary is initializing
      }
    },
    [selectedRegions, excludeCredits, month]
  );

  function handleChangeDay(nextDay, nextTo = null) {
    setDay(nextDay || null);
    setDayTo(nextDay && nextTo && nextTo > nextDay ? nextTo : null);
    if (nextDay && nextDay.slice(0, 7) !== month) {
      setMonth(nextDay.slice(0, 7));
      loadProducts({ regions: selectedRegions, nextExcludeCredits: excludeCredits, targetMonth: nextDay.slice(0, 7) });
    }
  }

  function handleChangeMonth(nextMonth) {
    setDay(null);
    setDayTo(null);
    setMonth(nextMonth);
    loadProducts({ regions: selectedRegions, nextExcludeCredits: excludeCredits, targetMonth: nextMonth });
  }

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
          setBanner(buildAwsErrorBanner(data.meta.errors, creds, { hosted: hostedRef.current }));
        } else {
          setBanner((prev) => (prev?.ssoExpired || prev?.hostedAws ? null : prev));
        }
      } catch (err) {
        setBanner(
          SSO_ERROR_RE.test(String(err.message))
            ? buildAwsErrorBanner([{ service: 'AWS', message: err.message }], creds, { hosted: hostedRef.current })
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
        setAwsCostError(null);
      } catch (err) {
        setAwsCostError(describeAwsError(err.message, { hosted: hostedRef.current }));
        if (SSO_ERROR_RE.test(String(err.message)) && hostedRef.current) {
          setBanner(buildAwsErrorBanner([{ service: 'Cost Explorer', message: err.message }], creds, { hosted: true }));
        } else if (SSO_ERROR_RE.test(String(err.message))) {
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
        setReady(true);
        hostedRef.current = Boolean(health.hosted); // set before the data loads below so their errors are explained correctly
        setHosted(Boolean(health.hosted));
        setCredentials(health.credentials || null);
        setSnapshots(health.snapshots || null);
        setSetupMissing(health.hosted ? health.setup?.missing || [] : []);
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
      clearCache();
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
      forgetKept();
      setDemoMode(Boolean(result.demoMode));
      setCredentials(result.credentials);
      setSnapshots(result.snapshots || null);
      setAccountFilter('all');
      setProductFilter('all');
      setBanner({
        type: 'success',
        message: result.demoMode
          ? 'Switched to Demo Mode (simulated AWS resources & Cost Explorer).'
          : result.credentials?.detected
            ? `Connected to Live AWS Account ${result.credentials.accountId} via ${result.credentials.source}.`
            : 'Live data is on for Sarvam, Voiz and Vobiz. AWS is missing until you sign in to AWS again.',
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

  const clientId = page.startsWith('client/') ? page.slice(7) : null;
  const pageInfo = clientId
    ? { label: tenants.find((t) => t.id === clientId)?.name || 'Client', sub: 'What this client cost, what it was billed and what was collected.' }
    : PAGES[page];
  const openClient = (id, range) => {
    setClientRange(range);
    setPage(`client/${id}`);
  };
  const isHome = ['overview', 'clients', 'products', 'aws'].includes(page);

  return (
    <div className="min-h-screen text-zinc-100 lg:pl-60">
      <Sidebar
        page={page}
        onNavigate={setPage}
        tenants={tenants}
        tenantsNote={tenantsNote}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        account={demoMode ? 'Demo replay' : 'Live data'}
      />
      <HeaderBar
        pageLabel={pageInfo.label}
        onOpenSidebar={() => setSidebarOpen(true)}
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
        onRefresh={() => {
          forgetKept();
          return Promise.all([
            loadResources({ regions: selectedRegions, notify: true }),
            loadCosts({ forceRefresh: false }),
            loadBilling({ forceRefresh: false }),
            loadDeployments({ regions: selectedRegions }),
            loadInsights({ regions: selectedRegions }),
            loadProducts({ regions: selectedRegions }),
          ]);
        }}
        exporting={exporting}
        onExport={handleExport}
        onOpenCommandPalette={() => setCommandOpen(true)}
        showActions={isHome}
      />

      <main className="mx-auto max-w-[1520px] space-y-6 px-4 py-7 sm:px-6">
        <div>
          <h1 className="text-2xl font-bold text-zinc-100">{pageInfo.label}</h1>
          <p className="mt-1 text-sm text-zinc-400">{pageInfo.sub}</p>
        </div>
        {demoMode && (
          <div
            role="status"
            data-testid="demo-banner"
            className="rounded-xl border border-[#E8A838]/30 bg-[#E8A838]/[0.06] px-3.5 py-2 text-xs text-amber-100"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <FlaskConical className="h-3.5 w-3.5 shrink-0 text-[#8A5A00]" />
                <span className="font-medium text-amber-100">
                  Demo replay
                </span>
                <span className="hidden text-amber-200/70 sm:inline">·</span>
                <span className="truncate text-[11px] text-amber-200/80">
                  {costs?.fromSnapshot && costs?.snapshotAt
                    ? `Last live AWS costs ${timeAgo(costs.snapshotAt)}`
                    : costs && !costs.fromSnapshot
                      ? 'Built-in AWS simulation (switch to Live AWS once to capture real data)'
                      : 'Replaying saved live snapshots'}
                  {snapshots?.vendors ? ` · Services ${timeAgo(snapshots.vendors)}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDemoDetailsOpen((v) => !v)}
                aria-expanded={demoDetailsOpen}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-amber-200 transition hover:bg-[#E8A838]/15"
              >
                <span>{demoDetailsOpen ? 'Hide details' : 'Snapshot details'}</span>
                {demoDetailsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>
            {demoDetailsOpen && (
              <div className="mt-2 border-t border-[#E8A838]/20 pt-2 text-[11px] leading-relaxed text-amber-100/85">
                {[
                  ['AWS costs', costs?.fromSnapshot ? costs.snapshotAt : null],
                  ['AWS inventory', snapshots?.inventory],
                  ['Company services', snapshots?.vendors],
                ]
                  .map(([label, at]) => (at ? `${label} captured ${timeAgo(at)}` : `${label}: no live capture yet`))
                  .join(' · ')}
                . Live data is saved every time Live AWS is on; switch to Live AWS to refresh it. Start, stop and retag are disabled while replaying.
                {costs?.snapshotAt && (
                  <span className="ml-1 text-amber-200/70" title={istStamp(costs.snapshotAt)}>
                    (AWS costs at {istStamp(costs.snapshotAt)})
                  </span>
                )}
              </div>
            )}
          </div>
        )}
        {setupMissing.length > 0 && (
          <div data-testid="setup-missing" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
              Some numbers are empty because this deployment is missing settings
            </div>
            <ul className="ml-6 list-disc space-y-0.5">
              {setupMissing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <p className="ml-6 mt-1 text-amber-200/80">Add them in Vercel, Settings, Environment Variables, then redeploy.</p>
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
                    : 'border-[#0B9E84]/30 bg-[#0B9E84]/10 text-[#087A66]'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              {banner.type === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : banner.type === 'info' ? (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#087A66]" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                {banner.title && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-zinc-50">{banner.title}</span>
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-[var(--cp-surface-2)] px-2.5 py-1 font-mono text-[11px] text-zinc-200 transition hover:border-[#0B9E84]/60"
                      title="Copy AWS SSO login command"
                    >
                      <Terminal className="h-3 w-3 text-[#087A66]" />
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
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#18181b] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-[#3f3f46] disabled:opacity-50"
                      >
                        <FlaskConical className="h-3 w-3" />
                        <span>Switch to Demo Mode</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={loadingResources}
                      onClick={() => {
                        forgetKept();
                        return Promise.all([
                          loadResources({ regions: selectedRegions, notify: true }),
                          loadCosts({ forceRefresh: false }),
                          loadInsights({ regions: selectedRegions }),
                          loadProducts({ regions: selectedRegions }),
                        ]);
                      }}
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

        {(clientId || page === 'clients') && !demoMode && <ClientTabs page={page} tenants={tenants} onNavigate={setPage} />}

        {clientId ? (
          demoMode ? (
            <p className="text-sm text-zinc-400">{tenantsNote}</p>
          ) : (
            <TenantPanel key={refreshKey} clientId={clientId} range={clientRange} onRangeChange={setClientRange} />
          )
        ) : page === 'services' ? (
          <VendorsPanel key={refreshKey} costs={costs} demoMode={demoMode} awsError={awsCostError} hosted={hosted} />
        ) : (
          <>
            {/* The Clients page and each client's page share one date range. Demo replay only has saved months. */}
            {page === 'clients' && !demoMode ? (
              <DateRange from={clientRange.from} to={clientRange.to} onChange={setClientRange} />
            ) : (
              <MonthSwitch month={month} day={day} dayTo={dayTo} onChange={handleChangeMonth} onDay={handleChangeDay} />
            )}

            {page === 'clients' && !demoMode && (
              <ClientBurnPanel
                key={refreshKey}
                demoMode={demoMode}
                month={clientRange.to.slice(0, 7)}
                date={clientRange.from}
                dateTo={clientRange.to === clientRange.from ? null : clientRange.to}
                onRange={setClientRange}
                onOpenClient={openClient}
              />
            )}
            {(page === 'overview' || (page === 'clients' && demoMode)) && (
              <ClientBurnPanel
                key={refreshKey}
                demoMode={demoMode}
                month={month}
                date={day}
                dateTo={dayTo}
                onRange={({ from, to }) => handleChangeDay(from, to)}
                onOpenClient={demoMode ? null : openClient}
              />
            )}

            {(page === 'overview' || page === 'products') && (
              <ProductPortfolioCards
                month={month === monthChoices().current ? null : month}
                day={day}
                dayTo={dayTo}
                productSummary={productSummary}
                costs={costs}
                resources={scopedResources}
                selectedProduct={productFilter}
                onSelectProduct={setProductFilter}
                onInspectResource={(resource) => setInspectedResource(resource)}
                onOpenActionModal={(resource, action) => setModalState({ resource, action })}
                onReassignProduct={handleReassignProduct}
              />
            )}

            {(page === 'overview' || page === 'aws') && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      AWS Consumption &amp; Infrastructure
                    </h2>
                    <span className="text-xs text-zinc-400">
                      {productFilter !== 'all'
                        ? `Filtered to ${productFilter} resources & services`
                        : 'Account-wide daily spend, active fleet, and resource controls'}
                    </span>
                  </div>
                </div>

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
                  awsError={awsCostError}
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
              </div>
            )}
          </>
        )}
      </main>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        resources={scopedResources}
        demoMode={demoMode}
        onInspectResource={(resource) => {
          setPage('aws');
          setInspectedResource(resource);
        }}
        onFilterService={(svc) => {
          setPage('aws');
          setServiceFilter(svc);
        }}
        onSelectProduct={(prod) => {
          setPage('aws');
          setProductFilter(prod);
        }}
        onToggleMode={handleToggleMode}
        onRefresh={() => {
          forgetKept();
          return Promise.all([
            loadResources({ regions: selectedRegions, notify: true }),
            loadCosts({ forceRefresh: false }),
            loadBilling({ forceRefresh: false }),
            loadDeployments({ regions: selectedRegions }),
            loadInsights({ regions: selectedRegions }),
            loadProducts({ regions: selectedRegions }),
          ]);
        }}
        onExport={handleExport}
        onJumpToAi={() => {
          setPage('aws');
          setTimeout(() => document.getElementById('ai-copilot')?.scrollIntoView({ behavior: 'smooth' }), 60);
        }}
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

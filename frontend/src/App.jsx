import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

import {
  fetchHealth,
  fetchResources,
  fetchCosts,
  fetchRecentEvents,
  triggerResourceAction,
  setAppMode,
  subscribeToEvents,
} from './api/client.js';
import { downloadExport } from './utils/exportUtils.js';

import HeaderBar from './components/HeaderBar.jsx';
import KpiCards from './components/KpiCards.jsx';
import CostCharts from './components/CostCharts.jsx';
import ResourceTable from './components/ResourceTable.jsx';
import ActionModal from './components/ActionModal.jsx';
import EventStream from './components/EventStream.jsx';

export default function App() {
  const [demoMode, setDemoMode] = useState(true);
  const [credentials, setCredentials] = useState(null);
  const [availableRegions, setAvailableRegions] = useState([
    'us-east-1',
    'us-west-2',
    'eu-west-1',
    'ap-south-1',
  ]);
  const [selectedRegions, setSelectedRegions] = useState([
    'us-east-1',
    'us-west-2',
    'eu-west-1',
    'ap-south-1',
  ]);

  const [resources, setResources] = useState([]);
  const [costs, setCosts] = useState(null);
  const [events, setEvents] = useState([]);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);

  const [loadingResources, setLoadingResources] = useState(true);
  const [refreshingCosts, setRefreshingCosts] = useState(false);
  const [modeSwitching, setModeSwitching] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sseStatus, setSseStatus] = useState('connecting');

  // Filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');

  // Confirmation modal & toast notifications
  const [modalState, setModalState] = useState(null);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [banner, setBanner] = useState(null);

  const pushEvent = useCallback((evt) => {
    setEvents((prev) => [evt, ...prev].slice(0, 30));
  }, []);

  const loadResources = useCallback(
    async ({ regions = selectedRegions, notify = false } = {}) => {
      setLoadingResources(true);
      try {
        const data = await fetchResources({ regions, notify });
        setResources(data.resources || []);
        setLastSyncedAt(data.meta?.syncedAt || new Date().toISOString());
        if (data.meta?.errors?.length > 0) {
          setBanner({
            type: 'warning',
            message: `Partial discovery warning: ${data.meta.errors
              .map((e) => `${e.service}: ${e.message}`)
              .join(' | ')}`,
          });
        }
      } catch (err) {
        setBanner({ type: 'error', message: err.message });
      } finally {
        setLoadingResources(false);
      }
    },
    [selectedRegions]
  );

  const loadCosts = useCallback(async ({ forceRefresh = false } = {}) => {
    setRefreshingCosts(true);
    try {
      const data = await fetchCosts({ forceRefresh });
      setCosts(data);
    } catch (err) {
      setBanner({ type: 'error', message: `Cost Explorer: ${err.message}` });
    } finally {
      setRefreshingCosts(false);
    }
  }, []);

  // Initial bootstrap
  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const health = await fetchHealth();
        if (!active) return;
        setDemoMode(Boolean(health.demoMode));
        setCredentials(health.credentials || null);
        if (health.availableRegions?.length) {
          setAvailableRegions(health.availableRegions);
        }
        const initialRegions = health.defaultRegions?.length
          ? health.defaultRegions
          : ['us-east-1', 'us-west-2', 'eu-west-1', 'ap-south-1'];
        setSelectedRegions(initialRegions);

        const [recentResp] = await Promise.all([
          fetchRecentEvents().catch(() => ({ events: [] })),
          loadResources({ regions: initialRegions }),
          loadCosts({ forceRefresh: false }),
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

  // Subscribe to Server-Sent Events (SSE) for real-time state transitions
  useEffect(() => {
    const unsubscribe = subscribeToEvents({
      onOpen: () => setSseStatus('connected'),
      onError: () => setSseStatus('reconnecting'),
      onConnected: (payload) => {
        setSseStatus('connected');
        pushEvent(payload);
      },
      onResourceUpdated: (payload) => {
        pushEvent(payload);
        setLastSyncedAt(payload.timestamp || new Date().toISOString());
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
      },
      onInventorySynced: (payload) => {
        pushEvent(payload);
        setLastSyncedAt(payload.syncedAt || payload.timestamp);
      },
      onModeChanged: (payload) => {
        pushEvent(payload);
        setDemoMode(Boolean(payload.demoMode));
      },
      onHeartbeat: () => {
        setSseStatus('connected');
      },
    });

    return unsubscribe;
  }, [pushEvent]);

  async function handleToggleMode(targetDemoMode) {
    if (targetDemoMode === demoMode) return;
    setModeSwitching(true);
    setBanner(null);
    try {
      const result = await setAppMode(targetDemoMode);
      setDemoMode(Boolean(result.demoMode));
      setCredentials(result.credentials);
      setBanner({
        type: 'success',
        message: result.demoMode
          ? 'Switched to Demo Mode (simulated AWS resources & Cost Explorer).'
          : `Connected to Live AWS Account ${result.credentials.accountId} via ${result.credentials.source}.`,
      });
      await Promise.all([
        loadResources({ regions: selectedRegions, notify: true }),
        loadCosts({ forceRefresh: false }),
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
    await loadResources({ regions: nextRegions, notify: true });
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
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <HeaderBar
        demoMode={demoMode}
        credentials={credentials}
        modeSwitching={modeSwitching}
        onToggleMode={handleToggleMode}
        sseStatus={sseStatus}
        lastSyncedAt={lastSyncedAt}
        availableRegions={availableRegions}
        selectedRegions={selectedRegions}
        onChangeRegions={handleChangeRegions}
        refreshing={loadingResources}
        onRefresh={() => loadResources({ regions: selectedRegions, notify: true })}
        exporting={exporting}
        onExport={handleExport}
      />

      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
        {/* Mode / Credential Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900/50 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                demoMode
                  ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                  : 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
              }`}
            >
              {demoMode ? 'DEMO_MODE=true' : 'LIVE AWS'}
            </span>
            <span className="text-slate-300">
              {demoMode
                ? 'Serving simulated AWS inventory and Cost Explorer analytics. Toggle "Live AWS" above once local credentials are configured.'
                : `Account ${credentials?.accountId || 'Connected'} · ${credentials?.source || 'SDK Default Chain'}`}
            </span>
          </div>
          {credentials && (
            <span className="font-mono text-[11px] text-slate-400">
              SDK Chain:{' '}
              {credentials.detected
                ? `Detected (${credentials.accountId})`
                : 'No local AWS credentials detected'}
            </span>
          )}
        </div>

        {/* Dismissible Notification Banner */}
        {banner && (
          <div
            className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              banner.type === 'error'
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                : banner.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : banner.type === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                    : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : banner.type === 'info' ? (
                <Info className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{banner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="rounded p-0.5 opacity-75 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <KpiCards
          costs={costs}
          resources={resources}
          selectedRegions={selectedRegions}
          refreshingCosts={refreshingCosts}
          onForceRefreshCosts={() => loadCosts({ forceRefresh: true })}
        />

        <CostCharts
          costs={costs}
          activeServiceFilter={serviceFilter}
          onSelectServiceFilter={setServiceFilter}
        />

        <ResourceTable
          resources={resources}
          loading={loadingResources}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          serviceFilter={serviceFilter}
          onServiceFilterChange={setServiceFilter}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          regionFilter={regionFilter}
          onRegionFilterChange={setRegionFilter}
          onOpenActionModal={(resource, action) => setModalState({ resource, action })}
        />

        <EventStream events={events} />
      </main>

      <ActionModal
        modalState={modalState}
        submitting={actionSubmitting}
        onClose={() => setModalState(null)}
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}

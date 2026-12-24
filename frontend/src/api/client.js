import { cachedLoad, clearCache, peek } from './cache.js';

export { clearCache };

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || `Request failed with status ${response.status}`);
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}

/** A read that is kept for the visit. `force` asks the server again (path may carry its own forceRefresh flag). */
const keep = (path, { force = false, request = path } = {}) => cachedLoad(path, () => requestJson(request), { force });

export function fetchHealth() {
  return requestJson('/api/health');
}

export function fetchResources({ regions = [], services = [], product = '', search = '', status = '', notify = false } = {}) {
  const params = new URLSearchParams();
  if (regions.length > 0) params.set('regions', regions.join(','));
  if (services.length > 0) params.set('services', services.join(','));
  if (product && product !== 'all') params.set('product', product);
  if (search) params.set('search', search);
  if (status && status !== 'all') params.set('status', status);
  if (notify) params.set('notify', 'true');
  const qs = params.toString();
  return requestJson(`/api/resources${qs ? `?${qs}` : ''}`);
}

export function fetchProducts({ regions = [], excludeCredits = true, month = null } = {}) {
  const params = new URLSearchParams();
  if (month) params.set('month', month);
  if (regions.length > 0) params.set('regions', regions.join(','));
  params.set('excludeCredits', String(Boolean(excludeCredits)));
  const qs = params.toString();
  return requestJson(`/api/products${qs ? `?${qs}` : ''}`);
}

export function reassignResourceProduct({ service, id, product, region }) {
  return requestJson(`/api/resources/${encodeURIComponent(service)}/${encodeURIComponent(id)}/product`, {
    method: 'POST',
    body: JSON.stringify({ product, region }),
  });
}

export function fetchCosts({ forceRefresh = false, excludeCredits = true } = {}) {
  const params = new URLSearchParams();
  if (forceRefresh) params.set('forceRefresh', 'true');
  params.set('excludeCredits', String(Boolean(excludeCredits)));
  const qs = params.toString();
  return requestJson(`/api/costs${qs ? `?${qs}` : ''}`);
}

export function fetchBilling({ forceRefresh = false } = {}) {
  const params = new URLSearchParams();
  if (forceRefresh) params.set('forceRefresh', 'true');
  const qs = params.toString();
  return requestJson(`/api/billing${qs ? `?${qs}` : ''}`);
}

export function fetchVendors({ forceRefresh = false } = {}) {
  return keep('/api/vendors', { force: forceRefresh, request: `/api/vendors${forceRefresh ? '?forceRefresh=true' : ''}` });
}

function clientsPath({ month = null, date = null, to = null } = {}) {
  const params = new URLSearchParams();
  if (date && to && to !== date) {
    params.set('from', date);
    params.set('to', to);
  } else if (date) params.set('date', date);
  else if (month) params.set('month', month);
  const qs = params.toString();
  return `/api/clients${qs ? `?${qs}` : ''}`;
}

export function fetchClients({ forceRefresh = false, ...when } = {}) {
  const path = clientsPath(when);
  return keep(path, { force: forceRefresh, request: forceRefresh ? `${path}${path.includes('?') ? '&' : '?'}forceRefresh=true` : path });
}
export const peekClients = (when) => peek(clientsPath(when));
export const peekVendors = () => peek('/api/vendors');

export function fetchVendorDetail(id, { forceRefresh = false } = {}) {
  const path = `/api/vendors/${encodeURIComponent(id)}/detail`;
  return keep(path, { force: forceRefresh, request: `${path}${forceRefresh ? '?forceRefresh=true' : ''}` });
}

export function fetchDeployments({ regions = [] } = {}) {
  const params = new URLSearchParams();
  if (regions.length > 0) params.set('regions', regions.join(','));
  const qs = params.toString();
  return requestJson(`/api/deployments${qs ? `?${qs}` : ''}`);
}

export function fetchInsights({ regions = [], excludeCredits = true } = {}) {
  const params = new URLSearchParams();
  if (regions.length > 0) params.set('regions', regions.join(','));
  params.set('excludeCredits', String(Boolean(excludeCredits)));
  const qs = params.toString();
  return requestJson(`/api/insights${qs ? `?${qs}` : ''}`);
}

export function askFinOpsAi({ prompt, regions = [], excludeCredits = true }) {
  return requestJson('/api/ai/ask', {
    method: 'POST',
    body: JSON.stringify({ prompt, regions, excludeCredits }),
  });
}

export function triggerResourceAction({ service, id, action, region }) {
  return requestJson(`/api/resources/${encodeURIComponent(service)}/${encodeURIComponent(id)}/action`, {
    method: 'POST',
    body: JSON.stringify({ action, region }),
  });
}

export function setAppMode(demoMode) {
  return requestJson('/api/mode', {
    method: 'POST',
    body: JSON.stringify({ demoMode }),
  });
}

export function fetchRecentEvents() {
  return requestJson('/api/events/recent');
}

export function buildExportUrl({ format = 'csv', regions = [], services = [], product = '', search = '', status = '' } = {}) {
  const params = new URLSearchParams({ format });
  if (regions.length > 0) params.set('regions', regions.join(','));
  if (services.length > 0) params.set('services', services.join(','));
  if (product && product !== 'all') params.set('product', product);
  if (search) params.set('search', search);
  if (status && status !== 'all') params.set('status', status);
  return `${API_BASE}/api/export?${params.toString()}`;
}

export function subscribeToEvents({ onOpen, onError, onConnected, onResourceUpdated, onInventorySynced, onModeChanged, onHeartbeat }) {
  const source = new EventSource(`${API_BASE}/api/events`);

  source.onopen = () => onOpen?.();
  source.onerror = (err) => onError?.(err);

  const parseHandler = (cb) => (event) => {
    try {
      const payload = JSON.parse(event.data);
      cb?.(payload);
    } catch {
      // Ignore malformed SSE payload
    }
  };

  source.addEventListener('connected', parseHandler(onConnected));
  source.addEventListener('resource:updated', parseHandler(onResourceUpdated));
  source.addEventListener('inventory:synced', parseHandler(onInventorySynced));
  source.addEventListener('mode:changed', parseHandler(onModeChanged));
  source.addEventListener('heartbeat', parseHandler(onHeartbeat));

  return () => {
    source.close();
  };
}

export function fetchAwsDrill({ service, serviceName = '', resourceId = '', resourceName = '', granularity = 'DAILY', from = '', to = '' }) {
  const params = new URLSearchParams({ service, granularity });
  if (serviceName) params.set('serviceName', serviceName);
  if (resourceId) params.set('resource', resourceId);
  if (resourceName) params.set('name', resourceName);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return keep(`/api/aws/drill?${params.toString()}`);
}

export function fetchTenants({ from = '', to = '' } = {}) {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return keep(`/api/tenants?${params.toString()}`);
}

const tenantPath = (id, { from, to }) => `/api/tenants/${encodeURIComponent(id)}?${new URLSearchParams({ from, to })}`;
export const fetchTenant = (id, range, { force = false } = {}) => keep(tenantPath(id, range), { force });
export const peekTenant = (id, range) => peek(tenantPath(id, range));

const ctcPath = (id, { from, to }) => `/api/tenants/${encodeURIComponent(id)}/cost-to-collect?${new URLSearchParams({ from, to })}`;
export const fetchCostToCollect = (id, range) => keep(ctcPath(id, range));
export const peekCostToCollect = (id, range) => peek(ctcPath(id, range));

/** Loads every client's page in the background, so opening one is instant. Failures show when the page is opened. */
export const preloadTenants = (ids, range) =>
  Promise.allSettled(ids.flatMap((id) => [fetchTenant(id, range), fetchCostToCollect(id, range)]));

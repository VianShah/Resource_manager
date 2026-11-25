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

export function fetchHealth() {
  return requestJson('/api/health');
}

export function fetchResources({ regions = [], services = [], search = '', status = '', notify = false } = {}) {
  const params = new URLSearchParams();
  if (regions.length > 0) params.set('regions', regions.join(','));
  if (services.length > 0) params.set('services', services.join(','));
  if (search) params.set('search', search);
  if (status && status !== 'all') params.set('status', status);
  if (notify) params.set('notify', 'true');
  const qs = params.toString();
  return requestJson(`/api/resources${qs ? `?${qs}` : ''}`);
}

export function fetchCosts({ forceRefresh = false } = {}) {
  const qs = forceRefresh ? '?forceRefresh=true' : '';
  return requestJson(`/api/costs${qs}`);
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

export function buildExportUrl({ format = 'csv', regions = [], services = [], search = '', status = '' } = {}) {
  const params = new URLSearchParams({ format });
  if (regions.length > 0) params.set('regions', regions.join(','));
  if (services.length > 0) params.set('services', services.join(','));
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

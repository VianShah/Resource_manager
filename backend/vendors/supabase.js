/**
 * Supabase: usage request counts per project (Management API) and the organisation plan.
 * The documented public API has NO spend, egress, DB size, storage, MAU or invoice endpoint
 * (checked 26-Nov-2026 against supabase.com/docs/reference/api). Spend therefore comes from a
 * manual entry (POST /api/vendors/supabase/manual) until Supabase publishes one.
 * Source: https://supabase.com/docs/reference/api/v1-get-project-usage-api-count
 */
const BASE = 'https://api.supabase.com';

function listRefs(env) {
  return String(env.SUPABASE_PROJECT_REFS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function getJson(fetchFn, url, token) {
  const resp = await fetchFn(url, { headers: { Authorization: `Bearer ${token}` } });
  if (resp.status === 429) throw new Error('Supabase rate limit hit (429); will retry on next refresh');
  if (!resp.ok) throw new Error(`Supabase API ${resp.status} on ${new URL(url).pathname.replace(/\/projects\/[^/]+/, '/projects/<ref>')}`);
  return resp.json();
}

export default {
  id: 'supabase',
  name: 'Supabase',
  category: 'Database & Auth',
  mode: 'api',
  envKeys: ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_PROJECT_REFS'],
  setup:
    'Create a fine-grained access token with analytics_usage_read (and organization read), then set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REFS (comma-separated project refs) in .env.',

  async collect({ env, fetch, manual }) {
    const token = env.SUPABASE_ACCESS_TOKEN;
    const refs = listRefs(env);
    const totals = { rest: 0, auth: 0, realtime: 0, storage: 0 };
    const perProject = [];

    for (const ref of refs) {
      const data = await getJson(fetch, `${BASE}/v1/projects/${encodeURIComponent(ref)}/analytics/endpoints/usage.api-counts`, token);
      if (data?.error) throw new Error('Supabase usage endpoint returned an error object');
      const rows = Array.isArray(data?.result) ? data.result : [];
      const sum = { rest: 0, auth: 0, realtime: 0, storage: 0 };
      for (const r of rows) {
        sum.rest += Number(r.total_rest_requests) || 0;
        sum.auth += Number(r.total_auth_requests) || 0;
        sum.realtime += Number(r.total_realtime_requests) || 0;
        sum.storage += Number(r.total_storage_requests) || 0;
      }
      for (const k of Object.keys(totals)) totals[k] += sum[k];
      perProject.push({ ref: `${ref.slice(0, 4)}…`, ...sum });
    }

    let plan = null;
    if (env.SUPABASE_ORG_SLUG) {
      const org = await getJson(fetch, `${BASE}/v1/organizations/${encodeURIComponent(env.SUPABASE_ORG_SLUG)}`, token);
      plan = org?.plan || null;
    }

    const usage = [
      { label: 'REST requests', value: totals.rest, unit: 'requests' },
      { label: 'Auth requests', value: totals.auth, unit: 'requests' },
      { label: 'Realtime requests', value: totals.realtime, unit: 'requests' },
      { label: 'Storage requests', value: totals.storage, unit: 'requests' },
      { label: 'Projects tracked', value: refs.length, unit: '' },
    ];
    if (plan) usage.push({ label: 'Plan', value: plan, unit: '' });

    return {
      spendInr: manual?.spendMtdInr ?? null,
      spendBasis: manual?.spendMtdInr !== undefined ? 'manual' : null,
      usage,
      notes: [
        'Supabase has no public spend, egress, storage or invoice API. Enter this month’s invoice figure by hand to include it in totals.',
      ],
      unverified: [
        'Accepted "interval" values for the usage endpoint are not documented, so the default window is used.',
        'Usage counts are API requests, not billed units.',
      ],
      freshness: 'API request counts, near real-time; spend is manual',
    };
  },
};

import crypto from 'node:crypto';

/**
 * LiveKit Cloud. There is NO billing or cost API (checked 26-Nov-2026). What exists:
 *  - Analytics API (Scale plan or higher, ~last 7 days): sessions, bandwidth, participants
 *  - Server API ListRooms: live rooms and participants right now
 * Agent-session minutes (the largest voice-agent cost) have no confirmed API, so agents push
 * them to /api/vendors/livekit/usage; spend otherwise comes from the invoice, entered by hand.
 * Docs: https://docs.livekit.io/deploy/admin/analytics-api.md
 *       https://docs.livekit.io/reference/server/server-apis/
 */
const b64url = (input) => Buffer.from(input).toString('base64url');

/** Minimal HS256 access token carrying the roomList grant (no extra dependency). */
export function signLivekitToken({ apiKey, apiSecret, now = Date.now(), ttlSec = 300 }) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const iat = Math.floor(now / 1000);
  const payload = b64url(JSON.stringify({ iss: apiKey, sub: 'cloudpulse', nbf: iat, exp: iat + ttlSec, video: { roomList: true } }));
  const sig = crypto.createHmac('sha256', apiSecret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function dayString(date) {
  return date.toISOString().slice(0, 10);
}

export default {
  id: 'livekit',
  name: 'LiveKit',
  category: 'Voice infrastructure',
  mode: 'api',
  envKeys: ['LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
  secretKeys: [],
  setup: 'Set LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL (https://<project>.livekit.cloud) and optionally LIVEKIT_PROJECT_ID (needed for the Analytics API, Scale plan or higher).',

  async collect({ env, fetch, now, store, manual }) {
    const token = signLivekitToken({ apiKey: env.LIVEKIT_API_KEY, apiSecret: env.LIVEKIT_API_SECRET, now: now.getTime() });
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const usage = [];
    const notes = [];
    const unverified = [
      'LiveKit has no billing/cost API: spend is invoice (manual) or agent-pushed estimates.',
      'Analytics API retention is ~7 days; we only show what it returns now. Its rate limit is undocumented.',
      'Pricing is USD, plan-dependent and not on this page as rupees or with GST. FOR FOUNDER REVIEW.',
    ];

    // Live concurrency right now (Server API).
    if (env.LIVEKIT_URL) {
      const resp = await fetch(`${env.LIVEKIT_URL.replace(/\/$/, '')}/twirp/livekit.RoomService/ListRooms`, { method: 'POST', headers: auth, body: '{}' });
      if (!resp.ok) throw new Error(`LiveKit ListRooms ${resp.status}`);
      const data = await resp.json();
      const rooms = Array.isArray(data.rooms) ? data.rooms : [];
      usage.push({ label: 'Live rooms now', value: rooms.length, unit: 'rooms' });
      usage.push({ label: 'Live participants now', value: rooms.reduce((s, r) => s + (Number(r.num_participants ?? r.numParticipants) || 0), 0), unit: '' });
    } else {
      notes.push('Set LIVEKIT_URL to show live rooms and participants.');
    }

    // Recent sessions (Analytics API, Scale plan or higher).
    if (env.LIVEKIT_PROJECT_ID) {
      const start = dayString(new Date(now.getTime() - 6 * 86_400_000));
      const resp = await fetch(
        `https://cloud-api.livekit.io/api/project/${encodeURIComponent(env.LIVEKIT_PROJECT_ID)}/sessions?start=${start}&limit=100&page=0`,
        { headers: auth }
      );
      if (resp.ok) {
        const data = await resp.json();
        const sessions = Array.isArray(data.sessions) ? data.sessions : [];
        const outBytes = sessions.reduce((s, x) => s + (Number(x.bandwidthOut) || 0), 0);
        usage.push({ label: 'Sessions, last 7 days (first 100)', value: sessions.length, unit: 'sessions' });
        usage.push({ label: 'Bandwidth out, same sessions', value: Math.round((outBytes / 1e9) * 100) / 100, unit: 'GB' });
      } else {
        notes.push(`Analytics API not available (HTTP ${resp.status}); it needs the Scale plan or higher.`);
      }
    }

    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const events = await store.eventsFor('livekit', { since: monthStart });
    const hasEvents = events.length > 0;
    const pushed = events.reduce((s, e) => s + e.costInr, 0);
    const byProduct = {};
    for (const e of events) byProduct[e.product] = (byProduct[e.product] || 0) + e.costInr;
    if (hasEvents) usage.push({ label: 'Agent usage events pushed', value: events.length, unit: 'events' });

    return {
      spendInr: hasEvents ? Math.round(pushed * 100) / 100 : (manual?.spendMtdInr ?? null),
      spendBasis: hasEvents ? 'estimated' : manual?.spendMtdInr !== undefined ? 'manual' : null,
      byProduct,
      usage,
      notes,
      unverified,
      freshness: 'live rooms: API; spend: pushed or manual',
    };
  },
};

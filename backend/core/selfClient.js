/**
 * Lets server-side code (the MCP endpoint, the scheduled warm-up) read CloudPulse's own API
 * exactly as the dashboard does, without copying each route's logic.
 *
 * It starts the same Express app once on a random port bound to 127.0.0.1 (never reachable from
 * outside the machine or function) and calls it with the dashboard login from env.
 */
export function createSelfClient(app, { env = process.env } = {}) {
  let base = null;
  let starting = null;

  async function start() {
    if (base) return base;
    starting ||= new Promise((resolve, reject) => {
      const server = app.listen(0, '127.0.0.1', () => {
        server.unref?.();
        base = `http://127.0.0.1:${server.address().port}`;
        resolve(base);
      });
      server.on('error', reject);
    });
    return starting;
  }

  function authHeader() {
    if (!env.CLOUDPULSE_PASSWORD) return {};
    const raw = `${env.CLOUDPULSE_USER || 'admin'}:${env.CLOUDPULSE_PASSWORD}`;
    return { Authorization: `Basic ${Buffer.from(raw).toString('base64')}` };
  }

  /** GET a CloudPulse API path (e.g. "/api/clients?month=2026-11"); returns parsed JSON or throws. */
  async function get(pathAndQuery, { timeoutMs = 280_000 } = {}) {
    const url = (await start()) + pathAndQuery;
    const res = await fetch(url, { headers: authHeader(), signal: AbortSignal.timeout(timeoutMs) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body.error || `CloudPulse ${pathAndQuery} failed (HTTP ${res.status})`);
      err.statusCode = res.status;
      throw err;
    }
    return body;
  }

  return { get };
}

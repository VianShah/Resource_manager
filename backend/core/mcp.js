import crypto from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { registerTools, SERVER_INSTRUCTIONS } from './mcpTools.js';

/**
 * MCP endpoint so Claude can read CloudPulse directly (spend, client burn, products, vendors).
 *
 * Read-only: every tool is a GET on CloudPulse's own API. Nothing here starts, stops or changes anything.
 * Auth: CLOUDPULSE_MCP_TOKEN, sent as "Authorization: Bearer <token>" (Claude Code), or as the last path
 * segment /api/mcp/<token> for clients that cannot send headers (Claude custom connectors).
 * With no token set, the endpoint is off (503).
 * DPDP: any 10-digit Indian mobile number in a reply is masked to its last 4 digits.
 */


const r0 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)) : null);

export function maskPhones(text) {
  return String(text).replace(/(?<![\d])(?:\+?91[- ]?)?[6-9]\d{5}(\d{4})(?![\d])/g, 'XXXXXX$1');
}

/** Keep replies small: cut long arrays and drop chart series nobody reads in chat. */
export function compact(value, { maxArray = 30, depth = 0 } = {}) {
  if (depth > 7) return '…';
  if (Array.isArray(value)) {
    const items = value.slice(0, maxArray).map((v) => compact(v, { maxArray, depth: depth + 1 }));
    if (value.length > maxArray) items.push(`… ${value.length - maxArray} more`);
    return items;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (['series', 'hourly', 'historicalDailySpend', 'dailySpend', 'cache'].includes(k)) continue;
      out[k] = compact(v, { maxArray, depth: depth + 1 });
    }
    return out;
  }
  return value;
}

export function summariseClients(data) {
  const buckets = (data.buckets || []).map((b) => ({
    name: b.name,
    kind: b.kind,
    spendInr: r0(b.grossInr),
    fixedInr: r0(b.fixedInr),
    variableInr: r0(b.variableInr),
    minutes: r0(b.minutes),
    costPerMinInr: b.grossPerMinInr != null ? Number(Number(b.grossPerMinInr).toFixed(2)) : null,
    voiz: b.revenueInr != null || b.voizCostInr != null
      ? { billedInr: r0(b.revenueInr), ownCostInr: r0(b.voizCostInr), profitInr: r0(b.marginInr), roiPct: r0(b.roiPct) }
      : null,
    services: (b.services || []).map((s) => ({ service: s.name || s.id, spendInr: r0(s.grossInr), minutes: r0(s.minutes), basis: s.basis })),
    campaigns: (b.campaigns || []).slice(0, 15).map((c) => ({
      name: c.name, source: c.source, agent: c.agent, period: c.period, dials: c.dials, answered: c.answered,
      minutes: r0(c.minutes), costInr: r0(c.costInr), billedInr: r0(c.billedInr), profitInr: r0(c.marginInr),
    })),
    campaignCount: (b.campaigns || []).length,
  }));
  return {
    period: data.period,
    month: data.month,
    generatedAt: data.generatedAt,
    totals: data.totals,
    clients: buckets,
    serviceTotals: compact(data.serviceTotals),
    reconciliation: compact(data.reconciliation),
    gaps: data.gaps,
    assumptions: data.assumptions,
  };
}

export function summariseVendors(data) {
  const vendors = (Array.isArray(data.vendors) ? data.vendors : []).map((v) => ({
    id: v.id, name: v.name, status: v.status, spendInr: r0(v.spendInr), basis: v.spendBasis,
    periods: v.periods, balance: v.balance, asOf: v.asOf, warnings: v.warnings, error: v.error,
  }));
  return { totals: data.totals, vendors, demo: data.demo, snapshotAt: data.snapshotAt, generatedAt: data.generatedAt };
}

function tokenOk(req, env) {
  const expected = String(env.CLOUDPULSE_MCP_TOKEN || '');
  if (!expected) return false;
  const header = String(req.headers.authorization || '');
  const given = /^bearer /i.test(header) ? header.slice(7).trim() : String(req.params.token || '');
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function buildServer(self) {
  const server = new McpServer({ name: 'cloudpulse', version: '2.0.0' }, { instructions: SERVER_INSTRUCTIONS });
  registerTools(server, self);
  return server;
}

/** Mount POST /api/mcp and /api/mcp/:token on the app. Must be added BEFORE the browser login middleware. */
export function mountMcp(app, self, { env = process.env } = {}) {
  const handler = async (req, res) => {
    if (!env.CLOUDPULSE_MCP_TOKEN) return res.status(503).json({ error: 'MCP is off: set CLOUDPULSE_MCP_TOKEN.' });
    if (!tokenOk(req, env)) return res.status(401).json({ error: 'Bad or missing MCP token.' });
    if (req.method !== 'POST') return res.status(405).set('Allow', 'POST').json({ error: 'Use POST (stateless MCP).' });
    const server = buildServer(self);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[mcp] request failed:', err.message);
      if (!res.headersSent) res.status(500).json({ error: 'MCP request failed' });
    }
  };
  app.all('/api/mcp', handler);
  app.all('/api/mcp/:token', handler);
}

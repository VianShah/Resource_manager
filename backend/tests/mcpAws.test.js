import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerTools } from '../core/mcpTools.js';

test('MCP: AWS products give real cost per service and the unmapped list; AWS costs give credits', async () => {
  const replies = {
    '/api/products': {
      products: [{ id: 'Kollect', mtdSpend: 30, sharePercent: 60, totalResources: 1, runningCount: 1, services: [{ service: 'Bedrock', mtdCost: 30, estimatedMonthlyUsd: 0 }] }],
      leftovers: [{ name: 'old-db', service: 'RDS', usd: 20, status: 'available', clientName: null }, { name: 'Public IP addresses', service: 'Public IP addresses', usd: 1, status: null, clientName: 'Client A' }],
    },
    '/api/costs': { periodStart: '2026-12-01', mtdTotal: 50, dailyAverage: 5, previousDaySpend: 5, serviceBreakdown: [], dailySpend: [] },
    '/api/billing': { months: [{ month: '2026-12', grossUsageUsd: 50, creditsAppliedUsd: 48, netBilledUsd: 2 }] },
  };
  const handlers = {};
  registerTools({ registerTool: (name, _meta, fn) => { handlers[name] = fn; } }, { get: async (path) => replies[path.split('?')[0]] || {} });
  const products = JSON.stringify(await handlers.aws_products({}));
  for (const part of ['old-db', 'running', 'service charge', 'Client A']) assert.ok(products.includes(part), part);
  assert.match(products.replace(/\\/g, ''), /"service": ?"Bedrock", ?n? *"usd": ?30/);
  const costs = JSON.stringify(await handlers.aws_costs({}));
  assert.match(costs, /Credits paid \$48/);
});

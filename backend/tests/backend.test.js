import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import http from 'node:http';

import { createApp } from '../server.js';
import { PluginRegistry } from '../core/pluginRegistry.js';
import { CostService } from '../core/costService.js';
import { DemoMockStore } from '../core/demoData.js';
import { SseEmitter } from '../core/sseEmitter.js';
import { formatResourcesCsv } from '../core/exportFormatter.js';

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('PluginRegistry auto-discovers ec2, s3, rds, and lambda adapters', async () => {
  const registry = new PluginRegistry();
  const plugins = await registry.loadPlugins();
  const ids = plugins.map((p) => p.id).sort();
  assert.deepEqual(ids, ['ec2', 'lambda', 'rds', 's3']);

  const ec2 = registry.getPlugin('ec2');
  assert.deepEqual(ec2.supportedActions, ['start', 'stop', 'reboot']);
});

test('CostService enforces 1-hour TTL cache and supports forceRefresh bypass', async () => {
  const tmpFile = path.join(os.tmpdir(), `cost-cache-test-${Date.now()}.json`);
  let awsCalls = 0;

  const fakeCeClient = {
    async send(cmd) {
      awsCalls += 1;
      const name = cmd.constructor.name;
      if (name === 'GetCostAndUsageCommand') {
        return {
          ResultsByTime: [
            {
              TimePeriod: { Start: '2026-11-01' },
              Groups: [
                { Keys: ['Amazon EC2'], Metrics: { UnblendedCost: { Amount: '50.25' } } },
                { Keys: ['Amazon S3'], Metrics: { UnblendedCost: { Amount: '12.75' } } },
              ],
            },
          ],
        };
      }
      if (name === 'GetCostForecastCommand') {
        return { Total: { Amount: '420.00' } };
      }
      throw new Error(`Unexpected command: ${name}`);
    },
  };

  const costService = new CostService({
    ttlSeconds: 3600,
    cacheFilePath: tmpFile,
    ceClientFactory: () => fakeCeClient,
  });

  const first = await costService.getCosts({ demoMode: false, accountId: '111122223333' });
  assert.equal(first.cache.hit, false);
  assert.equal(first.mtdTotal, 63);
  assert.equal(awsCalls, 2);

  const second = await costService.getCosts({ demoMode: false, accountId: '111122223333' });
  assert.equal(second.cache.hit, true);
  assert.equal(awsCalls, 2, 'Cached call must not invoke Cost Explorer API again');

  const forced = await costService.getCosts({
    demoMode: false,
    accountId: '111122223333',
    forceRefresh: true,
  });
  assert.equal(forced.cache.hit, false);
  assert.equal(awsCalls, 4, 'forceRefresh must bypass cache');

  await fs.unlink(tmpFile).catch(() => {});
});

test('API endpoints support resource discovery, EC2 SSE transitions, mode guard, and CSV/JSON export', async () => {
  const mockStore = new DemoMockStore();
  const sseEmitter = new SseEmitter({ heartbeatMs: 60_000 });
  const registry = new PluginRegistry();
  const tmpFile = path.join(os.tmpdir(), `cost-api-test-${Date.now()}.json`);
  const costService = new CostService({ ttlSeconds: 3600, cacheFilePath: tmpFile });

  const app = await createApp({
    initialDemoMode: true,
    defaultRegions: ['us-east-1', 'us-west-2', 'eu-west-1', 'ap-south-1'],
    pluginRegistry: registry,
    costService,
    sseEmitter,
    mockStore,
    credentialDetector: async () => ({
      detected: false,
      accountId: null,
      source: 'None detected',
      error: 'No credentials in test sandbox',
    }),
  });

  const { server, baseUrl } = await startTestServer(app);

  try {
    // 1. Health endpoint
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.demoMode, true);
    assert.equal(health.plugins.length, 4);

    // 2. Resources endpoint with filtering
    const resList = await fetch(`${baseUrl}/api/resources?services=ec2&regions=us-east-1`);
    assert.equal(resList.status, 200);
    const resData = await resList.json();
    assert.ok(resData.resources.length >= 2);
    assert.ok(resData.resources.every((r) => r.service === 'ec2' && r.region === 'us-east-1'));

    // 3. Mode toggle fails gracefully when no live AWS credentials exist
    const modeRes = await fetch(`${baseUrl}/api/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demoMode: false }),
    });
    assert.equal(modeRes.status, 400);
    const modeBody = await modeRes.json();
    assert.match(modeBody.error, /No valid AWS credentials detected/);

    // 4. Connect SSE listener and trigger EC2 stop -> stopping -> stopped
    const receivedEvents = [];
    const sseReq = http.get(`${baseUrl}/api/events`, (sseRes) => {
      sseRes.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        for (const frame of text.split('\n\n')) {
          if (frame.includes('data:')) {
            const dataLine = frame.split('\n').find((l) => l.startsWith('data:'));
            if (dataLine) {
              receivedEvents.push(JSON.parse(dataLine.slice(5).trim()));
            }
          }
        }
      });
    });

    await new Promise((r) => setTimeout(r, 60));

    // Trigger stop directly on plugin with fast delay so SSE completes within test
    await registry.performAction({
      serviceId: 'ec2',
      resourceId: 'i-0a84f3c219b7d401e',
      action: 'stop',
      region: 'us-east-1',
      demoMode: true,
      mockStore,
      sseEmitter,
      transitionDelayMs: 60,
    });

    await new Promise((r) => setTimeout(r, 140));
    sseReq.destroy();

    const transitions = receivedEvents
      .filter((e) => e.event === 'resource:updated')
      .map((e) => e.status);
    assert.deepEqual(transitions, ['stopping', 'stopped']);

    // 5. CSV export check
    const csvRes = await fetch(`${baseUrl}/api/export?format=csv`);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.match(csvText, /^Service,Name,ResourceId,Type,Region,Status,LaunchTime,Tags/);
    assert.match(csvText, /i-0a84f3c219b7d401e/);
  } finally {
    sseEmitter.stopHeartbeat();
    server.close();
    await fs.unlink(tmpFile).catch(() => {});
  }
});

test('formatResourcesCsv escapes quotes and commas cleanly', () => {
  const csv = formatResourcesCsv([
    {
      serviceName: 'EC2',
      name: 'web, "primary"',
      id: 'i-123',
      type: 't3.micro',
      region: 'us-east-1',
      status: 'running',
      launchTime: '2026-11-01T00:00:00.000Z',
      tags: { Role: 'api,edge' },
    },
  ]);
  assert.match(csv, /"web, ""primary"""/);
  assert.match(csv, /"Role=api,edge"/);
});

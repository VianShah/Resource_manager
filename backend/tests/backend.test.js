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
import {
  createLearningService,
  detectLearningLlmConfig,
} from '../core/learningCenter.js';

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

test('CostService enforces 1-hour TTL cache, credit filter, and negative-credit handling', async () => {
  const tmpFile = path.join(os.tmpdir(), `cost-cache-test-${Date.now()}.json`);
  let awsCalls = 0;
  let lastUsageFilter = null;

  const fakeCeClient = {
    async send(cmd) {
      awsCalls += 1;
      const name = cmd.constructor.name;
      if (name === 'GetCostAndUsageCommand') {
        lastUsageFilter = cmd.input?.Filter || null;
        return {
          ResultsByTime: [
            {
              TimePeriod: { Start: '2026-11-01' },
              Groups: [
                { Keys: ['EC2 - Other'], Metrics: { UnblendedCost: { Amount: '50.25' } } },
                { Keys: ['Amazon S3'], Metrics: { UnblendedCost: { Amount: '12.75' } } },
                { Keys: ['Data Transfer'], Metrics: { UnblendedCost: { Amount: '-10.00' } } },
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

  const first = await costService.getCosts({
    demoMode: false,
    accountId: '111122223333',
    excludeCredits: true,
  });
  assert.equal(first.cache.hit, false);
  assert.equal(first.mtdTotal, 53);
  assert.deepEqual(lastUsageFilter?.Not?.Dimensions?.Values, ['Credit', 'Refund']);
  assert.equal(awsCalls, 2);

  const second = await costService.getCosts({
    demoMode: false,
    accountId: '111122223333',
    excludeCredits: true,
  });
  assert.equal(second.cache.hit, true);
  assert.equal(awsCalls, 2, 'Cached call must not invoke Cost Explorer API again');

  const netMode = await costService.getCosts({
    demoMode: false,
    accountId: '111122223333',
    excludeCredits: false,
  });
  assert.equal(netMode.cache.hit, false);
  assert.equal(lastUsageFilter, null, 'Net mode must not apply Credit/Refund exclusion filter');
  assert.equal(awsCalls, 4);

  const forced = await costService.getCosts({
    demoMode: false,
    accountId: '111122223333',
    excludeCredits: true,
    forceRefresh: true,
  });
  assert.equal(forced.cache.hit, false);
  assert.equal(awsCalls, 6, 'forceRefresh must bypass cache');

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
    learningService: createLearningService({ env: {} }),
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

    // 6. Predictive Insights & AI Copilot endpoint check
    const insightsRes = await fetch(`${baseUrl}/api/insights`);
    assert.equal(insightsRes.status, 200);
    const insights = await insightsRes.json();
    assert.ok(Array.isArray(insights.forecastSeries) && insights.forecastSeries.length >= 28);
    assert.ok(Array.isArray(insights.recommendations) && insights.recommendations.length >= 1);
    assert.equal(insights.llmStatus.mode, 'predictive-statistical-engine');

    const askRes = await fetch(`${baseUrl}/api/ai/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Predict my end-of-month bill' }),
    });
    assert.equal(askRes.status, 200);
    const askBody = await askRes.json();
    assert.match(askBody.answer, /Used till date/);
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

test('AWS Learning Center searches offline, gates chatbot without .env key, and enforces AWS-only scope', async () => {
  // 1. Placeholder keys must stay locked
  assert.equal(detectLearningLlmConfig({ OPENAI_API_KEY: 'sk-...' }).enabled, false);
  const geminiCfg = detectLearningLlmConfig({ GEMINI_API_KEY: 'AIzaSyTestRealKeyExample12345' });
  assert.equal(geminiCfg.enabled, true);
  assert.equal(geminiCfg.provider, 'gemini');
  assert.equal(geminiCfg.model, 'gemini-2.5-flash');

  // 2. No key in env -> topics work, /api/learning/ask returns 503 LLM_API_KEY_REQUIRED
  const lockedSse = new SseEmitter({ heartbeatMs: 60_000 });
  const lockedApp = await createApp({
    initialDemoMode: true,
    pluginRegistry: new PluginRegistry(),
    sseEmitter: lockedSse,
    learningService: createLearningService({ env: {} }),
    credentialDetector: async () => ({ detected: false, accountId: null, source: 'test' }),
  });
  const lockedSrv = await startTestServer(lockedApp);
  try {
    const statusRes = await fetch(`${lockedSrv.baseUrl}/api/learning/status`);
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(statusBody.enabled, false);
    assert.equal(statusBody.requiresApiKey, true);

    const topicsRes = await fetch(`${lockedSrv.baseUrl}/api/learning/topics?q=bedrock`);
    assert.equal(topicsRes.status, 200);
    const topicsBody = await topicsRes.json();
    assert.ok(topicsBody.topics.some((t) => t.id === 'amazon-bedrock'));

    const gatedAsk = await fetch(`${lockedSrv.baseUrl}/api/learning/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Explain EC2 Graviton pricing' }),
    });
    assert.equal(gatedAsk.status, 503);
    const gatedBody = await gatedAsk.json();
    assert.equal(gatedBody.requiresApiKey, true);
    assert.equal(gatedBody.code, 'LLM_API_KEY_REQUIRED');
  } finally {
    lockedSse.stopHeartbeat();
    lockedSrv.server.close();
  }

  // 3. Key present -> LLM called for AWS queries; non-AWS queries blocked deterministically
  let llmCalls = 0;
  let capturedSystemPrompt = '';
  const fakeFetch = async (_url, opts) => {
    llmCalls += 1;
    const reqJson = JSON.parse(opts.body);
    capturedSystemPrompt = reqJson.messages?.[0]?.content || '';
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                'Gateway VPC Endpoints for Amazon S3 route traffic privately over the AWS backbone at zero per-GB NAT Gateway processing fee.',
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const liveSse = new SseEmitter({ heartbeatMs: 60_000 });
  const liveLearningApp = await createApp({
    initialDemoMode: true,
    pluginRegistry: new PluginRegistry(),
    sseEmitter: liveSse,
    learningService: createLearningService({
      env: { OPENAI_API_KEY: 'sk-test-valid-openai-key-123456' },
      fetchImpl: fakeFetch,
    }),
    credentialDetector: async () => ({ detected: false, accountId: null, source: 'test' }),
  });
  const liveSrv = await startTestServer(liveLearningApp);
  try {
    const awsRes = await fetch(`${liveSrv.baseUrl}/api/learning/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'How do VPC endpoints cut NAT Gateway costs?' }),
    });
    assert.equal(awsRes.status, 200);
    const awsBody = await awsRes.json();
    assert.equal(awsBody.refused, false);
    assert.equal(awsBody.awsOnly, true);
    assert.equal(awsBody.provider, 'openai');
    assert.match(awsBody.answer, /Gateway VPC Endpoints/i);
    assert.match(capturedSystemPrompt, /ONLY questions about Amazon Web Services \(AWS\)/i);
    assert.equal(llmCalls, 1);

    const offTopicRes = await fetch(`${liveSrv.baseUrl}/api/learning/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Write me a pasta carbonara recipe' }),
    });
    assert.equal(offTopicRes.status, 200);
    const offTopicBody = await offTopicRes.json();
    assert.equal(offTopicBody.refused, true);
    assert.equal(offTopicBody.awsOnly, true);
    assert.match(offTopicBody.answer, /ONLY answer questions about Amazon Web Services/i);
    assert.equal(llmCalls, 1, 'Off-topic refusal must not consume LLM API quota');
  } finally {
    liveSse.stopHeartbeat();
    liveSrv.server.close();
  }
});

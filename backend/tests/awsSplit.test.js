import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitAwsCost, bedrockModel, weightOf } from '../core/awsSplit.js';
import { computeClientBurn } from '../core/clientBurn.js';
import { ProductClassifier } from '../core/productClassifier.js';

const by = (rows, key = 'product') => {
  const o = {};
  for (const r of rows) o[r[key]] = Math.round(((o[r[key]] || 0) + r.usd) * 100) / 100;
  return o;
};
const resources = [
  { name: 'k-db', product: 'Kollect', service: 'rds', type: 'db.t3.medium (postgres)', status: 'available', estimatedMonthlyUsd: 100, metadata: { multiAZ: true, allocatedStorageGb: 20 } },
  { name: 'v-db', product: 'Voiz', service: 'rds', type: 'db.t4g.small (postgres)', status: 'available', estimatedMonthlyUsd: 25, metadata: { allocatedStorageGb: 40 } },
  { name: 'pyng-app', product: 'PYNG', service: 'ec2', type: 't4g.small', status: 'running', estimatedMonthlyUsd: 12 },
  { name: 'box', product: 'Extras', service: 'ec2', type: 'c6a.large', status: 'running', estimatedMonthlyUsd: 56 },
];

test('each AWS service is split only among its own resources, by the size AWS billed', () => {
  const rows = splitAwsCost({
    services: { 'Amazon Relational Database Service': 90, 'Amazon Elastic Compute Cloud - Compute': 10 },
    usage: {
      'Amazon Relational Database Service': { 'APS3-Multi-AZUsage:db.t3.medium': 50, 'APS3-InstanceUsage:db.t4g.small': 30, 'APS3-RDS:GP3-Storage': 10 },
      'Amazon Elastic Compute Cloud - Compute': { 'APS3-BoxUsage:c6a.large': 10 },
    },
    resources,
  });
  assert.deepEqual(by(rows), { Kollect: 55, Voiz: 35, Extras: 10 }, 'storage: 20 GB x 2 zones = 40 GB; PYNG was not billed');
  assert.equal(rows.find((r) => r.name === 'box').status, 'running');
});

test('Bedrock is split by model, and a client with its own key pays for its own calls', () => {
  assert.equal(bedrockModel('APS3-zai.glm-5-input-tokens'), 'glm-5');
  assert.equal(bedrockModel('APS3-Qwen3-32B-output-tokens'), 'qwen3-32b');
  const rows = splitAwsCost({
    services: { 'Amazon Bedrock': 200 },
    usage: { 'Amazon Bedrock': { 'APS3-zai.glm-5-input-tokens': 100, 'APS3-Qwen3-32B-input-tokens': 100 } },
    resources, bedrockClients: { 'glm-5': { alpha: 0.1 } },
    rules: { awsCost: { bedrockDefault: 'Voiz', bedrockShares: { 'glm-5': { Kollect: 0.9, Voiz: 0.1 } } } },
  });
  assert.deepEqual(by(rows), { Extras: 10, Kollect: 81, Voiz: 109 });
  assert.equal(rows.find((r) => r.client === 'alpha').usd, 10);
});

test('an unknown service is kept, marked not mapped, and nothing is lost', () => {
  const services = { 'Amazon Mystery': 7, 'Amazon GuardDuty': 3, 'AWS Secrets Manager': 10 };
  const rows = splitAwsCost({ services, resources });
  assert.ok(Math.abs(rows.reduce((s, r) => s + r.usd, 0) - 20) < 1e-9);
  assert.deepEqual(rows.filter((r) => r.service === 'Amazon Mystery').map((r) => [r.product, r.mapped]), [['Extras', false]]);
  assert.equal(by(rows).Security, 3);
});

test('a timetabled app has the same weight by day and at night', () => {
  const app = { name: 'worker', product: 'Voiz', service: 'ecs', metadata: { vcpu: 2, memoryGb: 4, desiredCount: 1, runningCount: 1 } };
  const rules = { awsCost: { runShare: [{ product: 'Voiz', service: 'ecs', share: 0.5 }] } };
  const day = weightOf({ ...app, status: 'running' }, rules);
  const night = weightOf({ ...app, status: 'stopped', metadata: { ...app.metadata, desiredCount: 0, runningCount: 0 } }, rules);
  assert.ok(day > 0);
  assert.equal(day, night);
});

test('clients: security is divided equally, and PYNG follows the clients of Kollect', () => {
  const config = { clients: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], awsProducts: { Kollect: { b: 1 }, Extras: { internal: 1 } } };
  const r = computeClientBurn({
    config, usdInr: 100,
    aws: { grossUsd: 30, netUsd: 30, services: [{ service: 'Amazon GuardDuty', cost: 20 }, { service: 'Amazon Elastic Compute Cloud - Compute', cost: 10 }], resources: [resources[2]] },
  });
  const get = (id, svc) => r.buckets.find((x) => x.id === id).services.find((s) => s.id === svc)?.grossInr || 0;
  assert.equal(get('a', 'aws-security'), 1000);
  assert.equal(get('b', 'aws-security'), 1000);
  assert.equal(get('b', 'aws-fixed'), 1000);
  assert.ok(r.reconciliation.find((x) => x.id === 'aws').matches);
});

test('product view: products add up to the bill and what has no product is listed with its state', () => {
  const day = { date: '2026-12-20', label: '12-20', total: 100, services: { 'Amazon Elastic Compute Cloud - Compute': 68, 'Amazon Mystery': 32 } };
  const s = new ProductClassifier().summarizeByProduct({ resources, costData: { mtdTotal: 100, dailySpend: [day], historicalDailySpend: [day] } });
  const spend = Object.fromEntries(s.products.map((p) => [p.id, p.mtdSpend]));
  assert.equal(spend.PYNG, 12);
  assert.equal(spend.Extras, 88);
  assert.deepEqual(s.leftovers.map((x) => [x.name, x.usd, x.status]), [['box', 56, 'running'], ['Mystery', 32, null]]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { awsDrill } from '../core/awsExtras.js';

const mkCe = () => ({
  send: async (cmd) => {
    const n = cmd.constructor.name;
    const i = cmd.input;
    if (n === 'GetDimensionValuesCommand') return { DimensionValues: [{ Value: 'Amazon Bedrock' }, { Value: 'Amazon S3' }] };
    if (n === 'GetCostAndUsageCommand' && i.GroupBy[0].Type === 'TAG') {
      return { ResultsByTime: [{ Groups: [{ Keys: ['project$voiz'], Metrics: { UnblendedCost: { Amount: '7' } } }, { Keys: ['project$'], Metrics: { UnblendedCost: { Amount: '3' } } }] }] };
    }
    if (n === 'GetCostAndUsageCommand') {
      return { ResultsByTime: [
        { TimePeriod: { Start: '2026-12-10' }, Groups: [{ Keys: ['APS3-GLM-input'], Metrics: { UnblendedCost: { Amount: '4' } } }] },
        { TimePeriod: { Start: '2026-12-11' }, Groups: [{ Keys: ['APS3-GLM-input'], Metrics: { UnblendedCost: { Amount: '6' } } }] },
      ] };
    }
    throw new Error('unexpected ' + n);
  },
});

test('awsDrill service level: finds Bedrock, peak/low, usage types, tag attribution', async () => {
  const r = await awsDrill({ service: 'bedrock', from: '2026-12-10', to: '2026-12-11', ce: mkCe(), tagKeys: ['project'] });
  assert.deepEqual(r.awsServices, ['Amazon Bedrock']);
  assert.equal(r.summary.peak.usd, 6);
  assert.equal(r.summary.low.usd, 4);
  assert.equal(r.parts[0].usageType, 'APS3-GLM-input');
  assert.equal(r.tags[0].values[0].value, 'voiz');
  assert.ok(r.tags[0].values.some((v) => v.value === '(untagged)'));
});

test('awsDrill: no matching service gives a plain note, not an error', async () => {
  const r = await awsDrill({ service: 'dynamodb', from: '2026-12-10', to: '2026-12-11', ce: mkCe() });
  assert.equal(r.points.length, 0);
  assert.match(r.notes[0], /no billed service/);
});

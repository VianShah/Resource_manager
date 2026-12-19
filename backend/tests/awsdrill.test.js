import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizePoints } from '../core/awsExtras.js';

test('summarizePoints: peak, low (non-zero), zero buckets, hour of day', () => {
  const pts = [
    { start: '2026-12-10T00:00:00Z', istDay: '2026-12-10', istHour: 5, usd: 1 },
    { start: '2026-12-10T01:00:00Z', istDay: '2026-12-10', istHour: 6, usd: 9 },
    { start: '2026-12-10T02:00:00Z', istDay: '2026-12-10', istHour: 7, usd: 0 },
    { start: '2026-12-10T03:00:00Z', istDay: '2026-12-10', istHour: 8, usd: 3 },
  ];
  const s = summarizePoints(pts, 'HOURLY');
  assert.equal(s.peak.usd, 9);
  assert.equal(s.peak.at, '2026-12-10 06:00 IST');
  assert.equal(s.low.usd, 1);
  assert.equal(s.zeroBuckets, 1);
  assert.equal(s.byHour[6].avgUsd, 9);
  assert.equal(summarizePoints([], 'DAILY').peak, null);
});

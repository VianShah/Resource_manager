import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bestPerformers, bucketOf, costToCollect, readCapture, readKollect } from '../core/costToCollect.js';

const RATES = [{ provider: 'interakt', unit: 'per_message', rate_inr: 0.1, pulse_seconds: 60, effective_from: '2026-01-01', created_at: '2026-01-01' }];
const kollect = {
  payments: [
    { label: '5+', channel: 'voice', payments: 2, amount: 8000 },
    { label: '20+', channel: 'zero_touch', payments: 1, amount: 2000 },
    { label: '90+', channel: 'whatsapp', payments: 1, amount: 1000 },
    { label: '(none)', channel: 'voice', payments: 1, amount: 500 },
  ],
  activity: [
    { label: '5+', channel: 'voice', provider: 'sarvam', agent_minutes: 75, pulses: 100 },
    { label: '90+', channel: 'voice', provider: 'sarvam', agent_minutes: 25, pulses: 60 },
    { label: '90+', channel: 'telecaller', provider: 'vobiz', agent_minutes: 20, pulses: 40 },
  ],
  messages: [{ label: '5+', sent: 500 }, { label: '90+', sent: 500 }],
  rates: RATES, asOf: null,
};
const services = [{ id: 'sarvam-voice', name: 'Sarvam', grossInr: 400 }, { id: 'vobiz', name: 'Vobiz', grossInr: 200 }, { id: 'aws-fixed', name: 'AWS', grossInr: 70 }];
const payoutPct = { '0-30': 5, '90-180': 10 }; // made-up rates

test('bucketOf: labels and day counts land in the payout bucket, edges go up', () => {
  const cases = { '1+': '0-30', '20+': '0-30', '30+': '30-60', '60+': '60-90', '90+': '90-180', '180+': '180-360', '180-360': '180-360', '361-700': '360-700', 'days:29': '0-30', 'days:30': '30-60', 'days:700': '700+', '(none)': 'none', 'days:-3': 'none' };
  for (const [label, id] of Object.entries(cases)) assert.equal(bucketOf(label), id, label);
  assert.equal(bucketOf(null), 'none');
});

test('costToCollect: splits cost by its driver, prices WhatsApp, and totals tie out', () => {
  const r = costToCollect({ kollect, services, payoutPct, to: '2026-12-24' });
  const [early, late, none] = r.buckets;
  // 0-30: Sarvam 300 + Vobiz 100 + WhatsApp 50 = 450 of 700 direct; AWS 70 follows direct cost = 45
  assert.equal(early.costInr, 495);
  assert.equal(late.costInr, 275);
  assert.equal(early.costPer100Inr, 4.95);
  assert.equal(late.costPer100Inr, 27.5);
  assert.equal(early.payoutInr, 500);
  assert.equal(early.payoutExZeroTouchInr, 400);
  assert.equal(early.marginInr, 5);
  assert.equal(late.marginInr, -175);
  assert.equal(none.id, 'none');
  assert.equal(none.payoutInr, null); // unknown bucket never earns a guessed payout
  assert.equal(r.total.costInr, 770);
  assert.equal(r.buckets.reduce((s, b) => s + b.costInr, 0), 770);
  assert.equal(r.total.collectedInr, 11500);
  assert.equal(r.total.payoutInr, 600);
  assert.equal(r.total.marginInr, -170);
});

test('costToCollect: a real Interakt line replaces the estimate; no rates means no payout; no activity keeps the cost in the total', () => {
  const real = costToCollect({ kollect, services: [...services, { id: 'interakt', name: 'Interakt', grossInr: 80 }], to: '2026-12-24' });
  assert.equal(real.costLines.filter((l) => l.id === 'interakt').length, 1);
  assert.equal(real.total.costInr, 750);
  assert.equal(real.total.payoutInr, null);
  assert.equal(real.total.marginInr, null);
  const quiet = costToCollect({ kollect: { ...kollect, activity: [], messages: [] }, services, payoutPct, to: '2026-12-24' });
  assert.equal(quiet.total.costInr, 670);
  assert.ok(quiet.notes.some((n) => /could not be split/.test(n)));
});

test('readKollect uses IST days and the client id; readCapture answers only for its client and dates', async () => {
  const seen = [];
  await readKollect({ query: async (sql, p) => { seen.push([sql, p]); return []; }, clientId: 'k1', from: '2026-12-01', to: '2026-12-02' });
  assert.equal(seen.length, 4);
  assert.ok(seen.every(([, p]) => p[0] === 'k1'));
  assert.equal(seen.filter(([s]) => s.includes("at time zone 'Asia/Kolkata'")).length, 2);

  const file = path.join(os.tmpdir(), `ctc-${process.pid}.json`);
  const day = (d) => ({ day: d, label: '5+', channel: 'voice', payments: 1, amount: 10 });
  fs.writeFileSync(file, JSON.stringify({ clientId: 'k1', from: '2026-12-01', to: '2026-12-03', asOf: '2026-12-03', activity: [], messages: [], payments: ['2026-12-01', '2026-12-02', '2026-12-03'].map(day), rates: [] }));
  try {
    assert.equal(readCapture({ clientId: 'k1', from: '2026-12-02', to: '2026-12-03', file }).payments.length, 2);
    assert.equal(readCapture({ clientId: 'other', from: '2026-12-02', to: '2026-12-03', file }), null);
    assert.equal(readCapture({ clientId: 'k1', from: '2026-12-02', to: '2026-12-04', file }), null);
  } finally { fs.rmSync(file); }
});

test('costs by source: number charges split out of Vobiz, SMS and AWS without data are null, buckets add up', () => {
  const r = costToCollect({ kollect, services: [{ id: 'sarvam-voice', name: 'Sarvam', grossInr: 400 }, { id: 'vobiz', name: 'Vobiz', grossInr: 200, numberInr: 50 }], to: '2026-12-24' });
  const by = Object.fromEntries(r.sources.map((s) => [s.id, s.inr]));
  assert.deepEqual(by, { whatsapp: 100, sms: null, vobiz: 150, numbers: 50, sarvam: 400, aws: null });
  assert.equal(r.total.costInr, 700);
  for (const id of ['whatsapp', 'vobiz', 'numbers', 'sarvam']) assert.ok(Math.abs(r.buckets.reduce((s, b) => s + b.bySource[id], 0) - by[id]) < 0.02, id);
  const aws = costToCollect({ kollect, services, to: '2026-12-24' });
  assert.equal(aws.sources.find((s) => s.id === 'aws').inr, 70);
  assert.ok(Math.abs(aws.buckets.reduce((s, b) => s + b.bySource.aws, 0) - 70) < 0.02);
});

test('bestPerformers: rate decides, small samples cannot win, zero-touch is not a channel, buckets differ', () => {
  const msg = (label, name, delivered) => ({ label, name, category: 'utility', sent: delivered, delivered, read: 0, clicked: 0 });
  const pay = (label, channel, item, payers, amount) => ({ label, channel, item, payments: payers, payers, amount });
  const best = bestPerformers({
    messages: [msg('5+', 'big', 1000), msg('5+', 'sharp', 200), msg('5+', 'lucky', 10), msg('90+', 'big', 200), msg('90+', 'sharp', 200)],
    activity: [
      { label: '5+', channel: 'voice', provider: 'sarvam', agent: 'A', answered: 100, ptps: 9, agent_minutes: 100, pulses: 200 },
      { label: '5+', channel: 'telecaller', provider: 'vobiz', agent: 'B', answered: 30, ptps: 5, agent_minutes: 60, pulses: 100 },
    ],
    payments: [
      pay('5+', 'whatsapp', 'big', 20, 20000), pay('5+', 'whatsapp', 'sharp', 10, 5000), pay('5+', 'whatsapp', 'lucky', 2, 90000),
      pay('90+', 'whatsapp', 'big', 6, 100), pay('5+', 'voice', 'A', 5, 1000), pay('5+', 'telecaller', 'B', 6, 900), pay('5+', 'zero_touch', null, 50, 999999),
    ],
  }, { message: 0.1, minute: 3, pulse: 0.5 });
  assert.equal(best['0-30'].templates[0].name, 'sharp'); // 5 per 100 beats 2 per 100
  assert.equal(best['0-30'].templates.at(-1).name, 'lucky');
  assert.equal(best['0-30'].templates.at(-1).enough, false);
  assert.equal(best['90-180'].templates[0].name, 'big');
  assert.equal(best['0-30'].agents[0].name, 'B');
  assert.equal(best['0-30'].agents.find((a) => a.name === 'A').costInr, 400); // 100 min x 3 + 200 pulses x .5
  assert.ok(best.all.channels.every((c) => c.channel !== 'zero_touch'));
  assert.equal(best['700+'], undefined);
});

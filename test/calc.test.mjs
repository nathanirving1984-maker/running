import test from 'node:test';
import assert from 'node:assert/strict';
import { calories, weightOn } from '../public/calc.js';
const avg = { sex: 'male', build: 'average' };
test('5 mi in 45:00 at 170 lb matches a hand calculation', () => {
  // 77.11 kg: 0.2*8046.72*77.11/1000*5 = 620.5; resting (370+21.6*61.69)/1440*45 = 53.2
  assert.ok(Math.abs(calories({ miles: 5, seconds: 2700 }, 170, avg) - 673.7) < 0.5);
});
test('more weight, climb and muscle each raise it; walking lowers it', () => {
  const r = { miles: 3, seconds: 1620 }, base = calories(r, 170, avg);
  assert.ok(calories(r, 190, avg) > base);
  assert.ok(calories({ ...r, climb_ft: 300 }, 170, avg) > base);
  assert.ok(calories(r, 170, { sex: 'male', build: 'muscular' }) > base);
  assert.ok(calories({ miles: 3, seconds: 3600 }, 170, avg) < base);
});
test('no estimate without weight or build', () => {
  assert.equal(calories({ miles: 3, seconds: 1620 }, null, avg), null);
  assert.equal(calories({ miles: 3, seconds: 1620 }, 170, {}), null);
});
test('weightOn', () => {
  const w = [{ date: '2026-01-05', lb: 180 }, { date: '2026-02-01', lb: 175 }];
  assert.equal(weightOn('2026-01-01', w), 180); assert.equal(weightOn('2026-01-20', w), 180);
  assert.equal(weightOn('2026-03-01', w), 175); assert.equal(weightOn('2026-03-01', []), null);
});

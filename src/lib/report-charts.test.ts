import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axis, shares, shortPounds, yearLabel } from './report-charts.ts';

test('axis covers the data in round steps and always includes zero', () => {
  const a = axis([120_000, 345_000, 280_000]);
  assert.equal(a.min, 0);
  assert.ok(a.max >= 345_000);
  assert.ok(a.ticks.includes(0));
  assert.ok(a.ticks.length >= 3 && a.ticks.length <= 7);
  const b = axis([-40_000, 90_000]);
  assert.ok(b.min <= -40_000 && b.max >= 90_000 && b.ticks.includes(0));
  assert.deepEqual(axis([]).ticks.includes(0), true);
});

test('shortPounds keeps axis labels short', () => {
  assert.equal(shortPounds(0), '£0');
  assert.equal(shortPounds(50_000), '£500');
  assert.equal(shortPounds(250_000), '£2.5k');
  assert.equal(shortPounds(-200_000), '−£2k');
  assert.equal(shortPounds(120_000_000), '£1.2m');
});

test('shares add up to 100 and refuse negative parts', () => {
  assert.deepEqual(shares([1, 1, 1]).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(shares([6000, 2000, 2000]), [60, 20, 20]);
  assert.deepEqual(shares([100, -5]), [0, 0]);
});

test('yearLabel', () => {
  assert.equal(yearLabel(2026), '2026/27');
  assert.equal(yearLabel(2099), '2099/00');
});

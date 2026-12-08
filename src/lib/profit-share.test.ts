import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatBps, lastMonth, moveMonth, parsePounds, percentToBps } from './profit-share.ts';

test('parsePounds reads plain amounts to the penny', () => {
  assert.equal(parsePounds('£1,234.50'), 123450);
  assert.equal(parsePounds('1234.5'), 123450);
  assert.equal(parsePounds('0'), 0);
  assert.equal(parsePounds('-12'), -1200);
  assert.equal(parsePounds('-£0.01'), -1);
  assert.equal(parsePounds(' 7.05 '), 705);
});

test('parsePounds refuses anything it would have to guess', () => {
  for (const bad of ['', 'abc', '1.234', '1,23', '12e3', '£', '--1', '1.2.3']) {
    assert.equal(parsePounds(bad), null, bad);
  }
});

test('percentToBps', () => {
  assert.equal(percentToBps('25'), 2500);
  assert.equal(percentToBps('33.33%'), 3333);
  assert.equal(percentToBps('100'), 10000);
  assert.equal(percentToBps('100.01'), null);
  assert.equal(percentToBps('12.345'), null);
  assert.equal(percentToBps('-1'), null);
});

test('formatBps', () => {
  assert.equal(formatBps(2500), '25%');
  assert.equal(formatBps(3333), '33.33%');
  assert.equal(formatBps(null), '—');
});

test('months', () => {
  assert.equal(lastMonth(new Date('2026-01-15T12:00:00Z')), '2025-12');
  // Finance works a month behind, by the UK calendar.
  assert.equal(lastMonth(new Date('2026-12-31T23:59:00Z')), '2026-11');
  assert.equal(lastMonth(new Date('2027-01-01T00:00:00Z')), '2026-12');
  assert.equal(lastMonth(new Date('2027-06-30T23:30:00Z')), '2027-06');
  assert.equal(moveMonth('2026-12', 1), '2027-01');
  assert.equal(moveMonth('2026-01', -1), '2025-12');
});

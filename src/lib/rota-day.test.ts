import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rotaStartDay } from './rota-day.ts';

test('today until 6pm, then the next day', () => {
  assert.equal(rotaStartDay(new Date('2026-12-08T17:59:00Z')), '2026-12-08'); // Tue 17:59 GMT
  assert.equal(rotaStartDay(new Date('2026-12-08T18:00:00Z')), '2026-12-09'); // Tue 18:00
});

test('Friday evening and the weekend show Monday', () => {
  assert.equal(rotaStartDay(new Date('2026-12-11T17:00:00Z')), '2026-12-11'); // Fri 5pm
  assert.equal(rotaStartDay(new Date('2026-12-11T18:30:00Z')), '2026-12-14'); // Fri 6:30pm
  assert.equal(rotaStartDay(new Date('2026-12-12T10:00:00Z')), '2026-12-14'); // Sat
  assert.equal(rotaStartDay(new Date('2026-12-13T21:00:00Z')), '2026-12-14'); // Sun evening
});

test('uses UK summer time', () => {
  assert.equal(rotaStartDay(new Date('2026-06-09T17:30:00Z')), '2026-06-10'); // 18:30 BST
  assert.equal(rotaStartDay(new Date('2026-06-09T16:30:00Z')), '2026-06-09'); // 17:30 BST
});

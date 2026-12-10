import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findClashes, type ClashShift } from './rota-clashes.ts';

const louie = { id: 'p1', first_name: 'Louie', last_name: 'Draper' };
const s = (id: string, over: Partial<ClashShift>): ClashShift => ({
  id, shift_date: '2026-12-11', starts_at: '07:30:00', ends_at: '08:45:00', label: 'Breakfast', site_id: 'a', person_id: null, provider: null, ...over,
});

test('a named shift that overlaps the same person’s linked shift is a clash', () => {
  const named = [s('t1', { provider: 'Draper', site_id: 'oakley' })];
  const staffed = [s('e1', { person_id: 'p1', site_id: 'bt' })];
  const found = findClashes(named, staffed, [louie]);
  assert.equal(found.length, 1);
  assert.equal(found[0]?.existing.id, 'e1');
});

test('different times, different days, or an unknown name are not clashes', () => {
  const staffed = [s('e1', { person_id: 'p1' })];
  assert.equal(findClashes([s('t1', { provider: 'Draper', starts_at: '15:15:00', ends_at: '16:45:00' })], staffed, [louie]).length, 0);
  assert.equal(findClashes([s('t1', { provider: 'Draper', shift_date: '2026-12-12' })], staffed, [louie]).length, 0);
  assert.equal(findClashes([s('t1', { provider: 'Somebody' })], staffed, [louie]).length, 0);
});

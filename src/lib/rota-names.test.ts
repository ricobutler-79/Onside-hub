import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchRotaName, normaliseName } from './rota-names.ts';

const people = [
  { id: '1', first_name: 'Louie', last_name: 'Draper' },
  { id: '2', first_name: 'Olly', last_name: 'Sidwell' },
  { id: '3', first_name: 'Tom', last_name: 'Sidwell' },
  { id: '4', first_name: 'Corey', last_name: 'Rawlings' },
  { id: '5', first_name: 'Reece', last_name: 'Rawlings' },
  { id: '6', first_name: 'Alexandra', last_name: 'O’Connor' },
  { id: '7', first_name: 'Viv', last_name: 'Partridge' },
];

test('names are compared without case, accents or punctuation', () => {
  assert.equal(normaliseName('  O’Connor '), 'o connor');
  assert.equal(normaliseName('Bounce & Beat'), 'bounce beat');
});

test('a full name matches one person', () => {
  assert.deepEqual(matchRotaName('louie draper', people), { kind: 'exact', person: people[0] });
});

test('a surname or first name alone matches when only one person fits', () => {
  assert.deepEqual(matchRotaName('Draper', people), { kind: 'surname', person: people[0] });
  assert.deepEqual(matchRotaName('Viv', people), { kind: 'first', person: people[6] });
  assert.deepEqual(matchRotaName('Alexandra O’Connor', people), { kind: 'exact', person: people[5] });
});

test('a shared surname is several people, never guessed', () => {
  const m = matchRotaName('Sidwell', people);
  assert.equal(m.kind, 'several');
  assert.equal(m.kind === 'several' && m.people.length, 2);
  assert.equal(matchRotaName('Rawlings', people).kind, 'several');
});

test('a name nobody has is "none": no staff profile yet', () => {
  assert.deepEqual(matchRotaName('Robinson', people), { kind: 'none' });
  assert.deepEqual(matchRotaName('Bounce & Beat', people), { kind: 'none' });
  assert.deepEqual(matchRotaName('', people), { kind: 'none' });
});

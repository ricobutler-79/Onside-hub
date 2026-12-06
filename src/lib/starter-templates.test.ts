// Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTO_FIELDS, fieldLabels, placeholders, starterContracts } from './starter-templates.ts';

test('placeholders are found once each, in order', () => {
  assert.deepEqual(placeholders('Dear {{firstName}}, {{role}} at {{club}} ({{role}})'), ['firstName', 'role', 'club']);
});

test('every placeholder in the Onside contracts is filled automatically or has a form label', () => {
  for (const contract of starterContracts) {
    for (const key of placeholders(contract.body)) {
      assert.ok(AUTO_FIELDS.has(key) || key in fieldLabels, `${contract.title}: no label for {{${key}}}`);
    }
  }
});

test('starter contracts need countersigning', () => {
  assert.ok(starterContracts.every((c) => c.requiresCountersign));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { profitStatementFileName, profitStatementPdf } from './profit-pdf.ts';
import { profitAndLoss } from './profit-pl.ts';
import type { StatementSnapshot } from './profit-share.ts';

const snapshot: StatementSnapshot = {
  club: 'Onside Coaching', site: 'Example: Primary/Club', month: '2026-09-01',
  terms: { school_share_bps: 4000, income_basis: 'received', amount_basis: 'not_applicable', loss_rule: 'zero_school_share',
    cost_visibility: 'itemised', starts_month: '2026-09-01', agreement_note: '' },
  income: [{ date: null, description: 'Week 1', amount_pence: 1000000 }],
  costs: [
    { category: 'Staffing', description: 'Wages', date: '2026-09-25', amount_pence: 500000 },
    { category: 'Staffing', description: 'Cover', date: null, amount_pence: 50000 },
    { category: 'Corporation tax', description: 'Corporation tax (20% of profit)', amount_pence: 90000 },
  ],
  totals: { income_pence: 1000000, cost_pence: 640000, profit_pence: 360000, share_base_pence: 360000, school_share_pence: 144000, onside_pence: 216000 },
  school_note: '',
};

test('lays the stored figures out as a profit and loss, with tax on its own line', () => {
  const pl = profitAndLoss(snapshot);
  assert.deepEqual(pl.costs.map((g) => [g.category, g.pence, g.items.length]), [['Staffing', 550000, 2]]);
  assert.deepEqual([pl.costsBeforeTaxPence, pl.profitBeforeTaxPence, pl.taxPence], [550000, 450000, 90000]);
  assert.deepEqual([pl.incomePence, pl.costPence, pl.profitPence, pl.schoolSharePence, pl.onsidePence], [1000000, 640000, 360000, 144000, 216000]);
  assert.equal(pl.rate, '40%');
});

test('keeps tax with the other costs if the stored lines don’t add up to the stored total', () => {
  const pl = profitAndLoss({ ...snapshot, totals: { ...snapshot.totals, cost_pence: 650000 } });
  assert.equal(pl.taxPence, null);
  assert.equal(pl.costs.length, 2);
  assert.equal(pl.costPence, 650000);
});

test('builds the PDF with a safe file name', () => {
  const file = { snapshot, version: 2, publishedAt: '2026-10-05T09:00:00Z', amendmentReason: 'Corrected utilities.' };
  assert.equal(profitStatementPdf(file).subarray(0, 8).toString('latin1'), '%PDF-1.7');
  assert.equal(profitStatementFileName(file), 'Profit share statement - Example PrimaryClub - 2026-09 v2.pdf');
});

test('fixed costs get their own section when the statement records them', () => {
  const withFixed: StatementSnapshot = {
    ...snapshot,
    costs: [
      { category: 'Staffing', description: 'Wages', amount_pence: 500000, standing: false },
      { category: 'Employer costs', description: 'Employer NI and Pension (15% of staff wages)', amount_pence: 75000, standing: true },
      { category: 'Hosting', description: 'Hosting', amount_pence: 17500, standing: true },
      { category: 'Corporation tax', description: 'Corporation tax (20% of profit)', amount_pence: 81500, standing: true },
    ],
    totals: { income_pence: 1000000, cost_pence: 674000, profit_pence: 326000, share_base_pence: 326000, school_share_pence: 130400, onside_pence: 195600 },
  };
  const pl = profitAndLoss(withFixed);
  assert.deepEqual(pl.running.map((g) => g.category), ['Staffing']);
  assert.deepEqual(pl.fixed.map((g) => g.category), ['Employer costs', 'Hosting']);
  assert.deepEqual([pl.runningPence, pl.fixedPence, pl.costsBeforeTaxPence, pl.taxPence], [500000, 92500, 592500, 81500]);
  // older statements carry no flag: everything stays in one section
  const old = profitAndLoss(snapshot);
  assert.equal(old.fixed.length, 0);
  assert.equal(old.runningPence, null);
});

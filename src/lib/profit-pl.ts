// A published profit share statement laid out as a profit and loss account, for the screen and
// the PDF. Every headline figure (income, costs, profit, share base, school share, Onside's
// balance) is the statement's own stored total. The only sums made here are presentation
// subtotals of the stored cost lines (per category, and tax apart from other costs); they are
// shown only when they add back up to the stored cost total.
import { formatBps, type StatementSnapshot } from './profit-share.ts';

const TAX = 'Corporation tax';

export type PlGroup = { category: string; pence: number; items: { description: string; date: string | null; pence: number }[] };

export function profitAndLoss(snapshot: StatementSnapshot) {
  const { totals, terms } = snapshot;
  const groups: PlGroup[] = [];
  for (const row of snapshot.costs) {
    let group = groups.find((g) => g.category === row.category);
    if (!group) groups.push(group = { category: row.category, pence: 0, items: [] });
    group.pence += Number(row.amount_pence);
    group.items.push({ description: row.description, date: row.date ?? null, pence: Number(row.amount_pence) });
  }
  const costs = groups.filter((g) => g.category !== TAX);
  const taxPence = groups.filter((g) => g.category === TAX).reduce((n, g) => n + g.pence, 0);
  const otherPence = costs.reduce((n, g) => n + g.pence, 0);
  // Tax is drawn out on its own line only when the stored lines reconcile with the stored total.
  const splitTax = taxPence !== 0 && otherPence + taxPence === Number(totals.cost_pence);
  return {
    income: snapshot.income,
    incomePence: Number(totals.income_pence),
    costs: splitTax ? costs : groups,
    itemised: terms.cost_visibility === 'itemised',
    costsBeforeTaxPence: splitTax ? otherPence : null,
    profitBeforeTaxPence: splitTax ? Number(totals.profit_pence) + taxPence : null,
    taxPence: splitTax ? taxPence : null,
    costPence: Number(totals.cost_pence),
    profitPence: Number(totals.profit_pence),
    shareBasePence: Number(totals.share_base_pence),
    showBase: totals.share_base_pence !== totals.profit_pence,
    schoolSharePence: Number(totals.school_share_pence),
    onsidePence: Number(totals.onside_pence),
    rate: formatBps(terms.school_share_bps),
  };
}

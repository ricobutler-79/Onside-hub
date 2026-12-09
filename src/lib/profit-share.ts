// School profit share: small pure helpers. The calculation itself is in the
// database (profit_month_totals, publish_profit_month) so every screen agrees.

export const COST_CATEGORIES = [
  'Staffing',
  'Employer costs',
  'Premises',
  'Utilities',
  'Food & drink',
  'Activities & resources',
  'Booking & payment fees',
  'Corporation tax',
  'Other agreed costs',
] as const;

export const incomeBasisLabels = { received: 'Income received', earned: 'Income earned' } as const;
export const amountBasisLabels = {
  vat_included: 'VAT included',
  vat_excluded: 'VAT excluded',
  not_applicable: 'VAT not applicable',
} as const;
export const lossRuleLabels = {
  zero_school_share: 'School share is £0 in a loss-making month',
  share_loss: 'The school shares losses at the same percentage',
} as const;
export const costVisibilityLabels = {
  category: 'Show the school totals by category',
  itemised: 'Show the school every cost line',
} as const;

export function lossRuleText(rule: keyof typeof lossRuleLabels): string {
  return rule === 'zero_school_share'
    ? 'The school share is £0.00 when profit is zero or negative. Losses are not carried forward.'
    : 'The agreed percentage applies to profit and loss, so a negative school share is the school’s part of a loss. Losses are not carried forward.';
}

/**
 * "£1,234.50", "1234.5", "-12" → pence. Returns null for anything that isn't a
 * plain amount with at most two decimal places (no guessing).
 */
export function parsePounds(value: string): number | null {
  const clean = value.trim().replace(/^£/, '').replace(/,(?=\d{3}(\D|$))/g, '');
  const match = /^(-)?£?(\d{1,10})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const pence = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return match[1] && pence !== 0 ? -pence : pence;
}

/** "33.33" → 3333 basis points; null unless 0–100 with at most two decimals. */
export function percentToBps(value: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(value.trim().replace(/%$/, ''));
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return bps <= 10000 ? bps : null;
}

/** 3333 → "33.33%", 2500 → "25%". */
export function formatBps(bps: number | null | undefined): string {
  if (bps == null) return '—';
  return `${(bps / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 })}%`;
}

export const statusPill: Record<'draft' | 'ready' | 'published', { label: string; tone: 'neutral' | 'info' | 'good' }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  ready: { label: 'Ready to publish', tone: 'info' },
  published: { label: 'Published', tone: 'good' },
};

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month before the current one, by the UK calendar: all of December gives November, and 1 January gives December. */
export function lastMonth(today = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: 'numeric' }).formatToParts(today);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
}

export function moveMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** What a published statement holds (profit_statements.snapshot). */
export type StatementSnapshot = {
  club: string;
  site: string;
  month: string;
  terms: {
    school_share_bps: number;
    income_basis: keyof typeof incomeBasisLabels;
    amount_basis: keyof typeof amountBasisLabels;
    loss_rule: keyof typeof lossRuleLabels;
    cost_visibility: keyof typeof costVisibilityLabels;
    starts_month: string;
    agreement_note: string;
  };
  income: { date: string | null; description: string; amount_pence: number }[];
  /** `standing` (statements published from December 2026): a fixed cost the hub adds every month. */
  costs: { date?: string | null; category: string; description: string; amount_pence: number; standing?: boolean }[];
  totals: {
    income_pence: number;
    cost_pence: number;
    profit_pence: number;
    share_base_pence: number;
    school_share_pence: number;
    onside_pence: number;
  };
  school_note: string;
};

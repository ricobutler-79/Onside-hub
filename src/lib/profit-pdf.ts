// A published profit share statement as a branded profit and loss PDF, drawn only from the
// statement's stored snapshot (see profit-pl.ts for where each figure comes from).
import { formatDate, formatMonth, formatPounds } from './labels.ts';
import { A4, Pdf, textWidth, wrapText } from './pdf.ts';
import { profitAndLoss } from './profit-pl.ts';
import { amountBasisLabels, incomeBasisLabels, lossRuleText, type StatementSnapshot } from './profit-share.ts';

export type StatementFile = {
  snapshot: StatementSnapshot;
  version: number;
  publishedAt: string;
  amendmentReason: string | null;
  /** Set when the statement should carry a mark across the top, e.g. "Withdrawn". */
  mark?: string;
};

export function profitStatementFileName(file: StatementFile): string {
  const site = file.snapshot.site.normalize('NFKD').replace(/[^\w .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'statement';
  return `Profit share statement - ${site} - ${file.snapshot.month.slice(0, 7)}${file.version > 1 ? ` v${file.version}` : ''}.pdf`;
}

// --- PDF -----------------------------------------------------------------------------------

const TITLE = 'Profit share statement';
const C = { charcoal: '#27282d', red: '#d21e33', ink: '#202126', muted: '#56585f', line: '#e8e9ec', canvas: '#f5f5f6',
  good: '#2f6b52', bad: '#b8192d', purple: '#6a3fa6', white: '#ffffff', soft: '#f1ecf8' };
const M = 40;
const W = A4.width - M * 2;
const BOTTOM = A4.height - 54;

export function profitStatementPdf(file: StatementFile): Buffer {
  const { snapshot } = file;
  const { terms } = snapshot;
  const pl = profitAndLoss(snapshot);
  const month = formatMonth(snapshot.month);
  const pdf = new Pdf(`${TITLE} · ${snapshot.site} · ${month}`);
  let y = 0;

  const continued = () => {
    pdf.addPage();
    pdf.text(`${snapshot.site} · ${month}`, M, 44, { font: 'display', size: 11 });
    pdf.text(TITLE, M + W, 44, { size: 8, color: C.muted, align: 'right' });
    pdf.line(M, 52, M + W, 52, C.charcoal, 1.2);
    y = 70;
  };
  const room = (height: number) => { if (y + height > BOTTOM) continued(); };

  // Letterhead.
  pdf.addPage();
  pdf.logo(M, 34, 40);
  pdf.text(TITLE, M + W, 52, { font: 'display', size: 19, align: 'right' });
  pdf.text(`Profit and loss · ${month}`, M + W, 68, { size: 11, color: C.muted, align: 'right' });
  pdf.line(M, 86, M + W, 86, C.charcoal, 1.6);

  const meta: [string, string][] = [
    ['Prepared for', snapshot.site], ['From', snapshot.club], ['Month', month],
    ['Issued', formatDate(file.publishedAt)], ['Version', String(file.version)],
  ];
  const metaWidths = [0.32, 0.24, 0.17, 0.17, 0.1];
  let x = M;
  meta.forEach(([label, value], i) => {
    const width = W * metaWidths[i]!;
    pdf.text(label.toUpperCase(), x, 104, { size: 6.5, color: C.muted });
    pdf.text(value, x, 117, { font: 'bold', size: 9.5, maxWidth: width - 8 });
    x += width;
  });
  y = 132;

  const notice = (label: string, text: string, color: string) => {
    const lines = wrapText(`${label} ${text}`, 'regular', 8.5, W - 24);
    const height = lines.length * 12 + 12;
    pdf.rect(M, y, W, height, '#fdf3f4');
    pdf.rect(M, y, 3, height, color);
    lines.forEach((line, i) => pdf.text(line, M + 12, y + 15 + i * 12, { size: 8.5, color: C.ink }));
    y += height + 10;
  };
  if (file.mark) notice(`${file.mark}.`, 'This copy is for Onside’s records.', C.red);
  if (file.amendmentReason) notice('Revised statement.', file.amendmentReason, C.red);

  // Headline figures.
  const boxes: { label: string; value: string; bar: string; fill?: string; color?: string; small?: string }[] = [
    { label: incomeBasisLabels[terms.income_basis], value: formatPounds(pl.incomePence), bar: C.good },
    { label: 'Costs', value: formatPounds(pl.costPence), bar: C.charcoal },
    { label: pl.profitPence < 0 ? 'Loss' : 'Profit', value: formatPounds(pl.profitPence), bar: C.charcoal, fill: C.canvas, color: pl.profitPence < 0 ? C.bad : C.ink },
    { label: `School share at ${pl.rate}`, value: formatPounds(pl.schoolSharePence), bar: C.purple, fill: C.charcoal, color: C.white },
  ];
  const gap = 8;
  const boxWidth = (W - gap * 3) / 4;
  boxes.forEach((box, i) => {
    const left = M + i * (boxWidth + gap);
    pdf.rect(left, y, boxWidth, 54, box.fill ?? C.white);
    if (!box.fill) {
      pdf.line(left, y + 54, left + boxWidth, y + 54, C.line);
      pdf.line(left, y, left, y + 54, C.line);
      pdf.line(left + boxWidth, y, left + boxWidth, y + 54, C.line);
    }
    pdf.rect(left, y, boxWidth, 3, box.bar);
    pdf.text(box.label.toUpperCase(), left + 10, y + 19, { size: 6.5, font: 'bold', color: box.fill === C.charcoal ? '#d7d7da' : C.muted, maxWidth: boxWidth - 16 });
    pdf.text(box.value, left + 10, y + 42, { font: 'display', size: 18, color: box.color ?? C.ink, maxWidth: boxWidth - 16 });
  });
  y += 54 + 22;

  // The account itself.
  const right = M + W - 8;
  const section = (label: string) => {
    room(40);
    pdf.rect(M, y, W, 18, C.charcoal);
    pdf.text(label.toUpperCase(), M + 8, y + 12, { size: 7, font: 'bold', color: C.white });
    pdf.text('AMOUNT', right, y + 12, { size: 7, font: 'bold', color: C.white, align: 'right' });
    y += 18;
  };
  const row = (label: string, pence: number, options: { note?: string; indent?: number; muted?: boolean; minus?: boolean } = {}) => {
    room(16);
    const left = M + 8 + (options.indent ?? 0);
    const value = `${options.minus && pence > 0 ? '−' : ''}${formatPounds(pence)}`;
    const space = W - 110 - (options.indent ?? 0);
    pdf.text(label, left, y + 11, { size: 9, color: options.muted ? C.muted : C.ink, maxWidth: space });
    if (options.note) {
      const used = Math.min(textWidth(label, 'regular', 9), space);
      pdf.text(options.note, left + used + 8, y + 11, { size: 7.5, color: C.muted, maxWidth: Math.max(0, space - used - 8) });
    }
    pdf.text(value, right, y + 11, { size: 9, color: options.muted ? C.muted : C.ink, align: 'right' });
    pdf.line(M, y + 16, M + W, y + 16, '#eff0f3', 0.4);
    y += 16;
  };
  const total = (label: string, pence: number, options: { strong?: boolean; color?: string } = {}) => {
    room(20);
    pdf.line(M, y, M + W, y, C.ink, options.strong ? 1.2 : 0.7);
    if (options.strong) pdf.rect(M, y + 0.6, W, 19.4, C.canvas);
    pdf.text(label, M + 8, y + 13.5, { size: options.strong ? 10 : 9, font: 'bold', maxWidth: W - 120 });
    pdf.text(formatPounds(pence), right, y + 13.5, { size: options.strong ? 11 : 9, font: options.strong ? 'display' : 'bold', color: options.color ?? C.ink, align: 'right' });
    y += 20;
  };

  section('Income');
  if (pl.income.length === 0) row('No income this month', 0, { muted: true });
  for (const line of pl.income) row(line.description, Number(line.amount_pence), { note: line.date ? formatDate(line.date) : undefined });
  total('Total income', pl.incomePence);
  y += 12;

  const parts = [
    { title: pl.fixed.length ? 'Less running costs' : pl.taxPence == null ? 'Less costs' : 'Less costs before tax', groups: pl.running, subtotal: pl.runningPence, label: 'Running costs' },
    { title: 'Less fixed costs', groups: pl.fixed, subtotal: pl.fixedPence, label: 'Fixed costs' },
  ];
  parts.forEach((part, index) => {
    if (index > 0 && part.groups.length === 0) return;
    if (index > 0) y += 8;
    section(part.title);
    if (part.groups.length === 0) row('No costs included', 0, { muted: true });
    for (const group of part.groups) {
      if (!pl.itemised) { row(group.category, group.pence); continue; }
      row(group.category, group.pence, { note: `${group.items.length} item${group.items.length === 1 ? '' : 's'}` });
      for (const item of group.items) row(item.description, item.pence, { indent: 12, muted: true, note: item.date ? formatDate(item.date) : undefined });
    }
    if (part.subtotal != null) row(part.label, part.subtotal, { muted: true });
  });
  total(pl.taxPence == null ? 'Total costs' : 'Total costs before tax', pl.costsBeforeTaxPence ?? pl.costPence);
  y += 12;

  if (pl.taxPence != null && pl.profitBeforeTaxPence != null) {
    total('Profit before tax', pl.profitBeforeTaxPence, { strong: true });
    row('Corporation tax allowed for', pl.taxPence, { minus: true });
  }
  total(pl.profitPence < 0 ? 'Loss for the month' : 'Profit for the month', pl.profitPence, { strong: true, color: pl.profitPence < 0 ? C.bad : C.ink });
  if (pl.showBase) row('Share base after the loss rule', pl.shareBasePence, { muted: true });
  y += 10;

  room(64);
  pdf.rect(M, y, W, 34, C.charcoal);
  pdf.rect(M, y, 4, 34, C.purple);
  pdf.text('School share', M + 14, y + 15, { size: 11, font: 'display', color: C.white });
  pdf.text(`${pl.rate} of ${formatPounds(pl.shareBasePence)}`, M + 14, y + 27, { size: 8, color: '#d7d7da' });
  pdf.text(formatPounds(pl.schoolSharePence), right, y + 23, { size: 18, font: 'display', color: C.white, align: 'right' });
  y += 34;
  row(`${snapshot.club}’s balance`, pl.onsidePence, { muted: true });
  y += 16;

  // How it was worked out.
  const facts: [string, string][] = [
    ['Income basis', incomeBasisLabels[terms.income_basis]],
    ['Figures entered', amountBasisLabels[terms.amount_basis]],
    ['Agreement from', formatMonth(terms.starts_month)],
    ['Losses', lossRuleText(terms.loss_rule)],
    ...(terms.agreement_note ? [['Agreed calculation', terms.agreement_note] as [string, string]] : []),
    ...(snapshot.school_note ? [[`A note from ${snapshot.club}`, snapshot.school_note] as [string, string]] : []),
  ];
  room(30);
  pdf.text('How this was worked out', M, y + 4, { font: 'display', size: 11.5 });
  y += 14;
  for (const [label, value] of facts) {
    const lines = wrapText(value, 'regular', 8.5, W - 120);
    room(lines.length * 11.5 + 5);
    pdf.text(label, M, y + 9, { size: 8, color: C.muted, maxWidth: 108 });
    lines.forEach((line, i) => pdf.text(line, M + 120, y + 9 + i * 11.5, { size: 8.5 }));
    y += lines.length * 11.5 + 5;
  }
  y += 6;
  for (const line of wrapText('Half pennies are rounded away from zero once, on the school share. This statement records the agreed share; it isn’t a confirmation of payment.', 'regular', 7.5, W)) {
    room(11);
    pdf.text(line, M, y + 8, { size: 7.5, color: C.muted });
    y += 10.5;
  }

  const count = pdf.pageCount;
  for (let i = 0; i < count; i += 1) {
    pdf.onPage(i, () => {
      pdf.line(M, A4.height - 40, M + W, A4.height - 40, C.line);
      const leftText = `${snapshot.club} · ${TITLE} · ${snapshot.site} · ${month} · version ${file.version}`;
      const rightText = `Page ${i + 1} of ${count}`;
      pdf.text(leftText, M, A4.height - 27, { size: 7.5, color: C.muted, maxWidth: W - textWidth(rightText, 'regular', 7.5) - 12 });
      pdf.text(rightText, M + W, A4.height - 27, { size: 7.5, color: C.muted, align: 'right' });
    });
  }
  return pdf.bytes();
}

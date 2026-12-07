// The MSF statement as files to send: a branded PDF and an Excel workbook with every order listed.
// Both are drawn from the same figures as the on-screen statement (src/lib/msf.ts).
import { formatDate, formatMonth, formatPounds } from './labels.ts';
import { incomeOf, ledgerRows, rateOf, refundsOf, statementDates, statementTotals, type LedgerRow, type StatementData } from './msf.ts';
import { A4, Pdf, textWidth } from './pdf.ts';
import type { MsfLine } from './types.ts';
import { DATE, POUNDS, excelDate, workbook, type Cell, type CellStyle, type Row, type Sheet } from './xlsx.ts';

const TITLE = 'Management service fee statement';
const C = { charcoal: '#27282d', red: '#d21e33', ink: '#202126', muted: '#56585f', line: '#e8e9ec', canvas: '#f5f5f6',
  good: '#2f6b52', bad: '#b8192d', purple: '#6a3fa6', white: '#ffffff', zebra: '#fafafb' };

const dayMonth = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const feeLabel = (l: MsfLine) =>
  `MSF ${l.msf_exempt ? `(exempt${l.exempt_reason ? `: ${l.exempt_reason}` : ''})` : l.rate_percent == null ? '(no rate set)' : `at ${l.rate_percent}% of net sales`}`;

/** A safe download name, e.g. "MSF statement - East Warwickshire - 2026-11.pdf". */
export function statementFileName(data: StatementData, extension: 'pdf' | 'xlsx'): string {
  const single = data.lines.length === 1 ? data.lines[0]?.setting_name : undefined;
  const who = [data.franchiseName, single].filter(Boolean).join(' - ');
  const safe = who.normalize('NFKD').replace(/[^\w .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'statement';
  return `MSF statement - ${safe} - ${data.month}.${extension}`;
}

// --- PDF -----------------------------------------------------------------------------------

const M = 40;                       // page margin
const W = A4.width - M * 2;         // content width
const BOTTOM = A4.height - 54;      // lowest a row may reach before a new page

export function statementPdf(data: StatementData): Buffer {
  const { clubName, franchiseName, month, lines } = data;
  const { issuedOn, dueOn } = statementDates(month);
  const totals = statementTotals(lines);
  const pdf = new Pdf(`${TITLE} · ${franchiseName} · ${formatMonth(month)}`);
  let y = 0;

  const continued = () => {
    pdf.addPage();
    pdf.text(`${franchiseName} · ${formatMonth(month)}`, M, 44, { font: 'display', size: 11 });
    pdf.text(TITLE, M + W, 44, { size: 8, color: C.muted, align: 'right' });
    pdf.line(M, 52, M + W, 52, C.red, 1.5);
    y = 70;
  };

  // First page: letterhead, who it's for, and the four headline figures.
  pdf.addPage();
  pdf.logo(M, 34, 40);
  pdf.text(TITLE, M + W, 52, { font: 'display', size: 19, align: 'right' });
  pdf.text(formatMonth(month), M + W, 68, { size: 11, color: C.muted, align: 'right' });
  pdf.line(M, 86, M + W, 86, C.red, 2.5);

  const meta: [string, string][] = [
    ['To', `${franchiseName}${totals.single ? ` · ${totals.single.setting_name}` : ''}`],
    ['From', clubName],
    ['MSF rate', `${totals.rateLabel}${totals.single?.rate_source === 'setting' ? ' (setting rate)' : ''}`],
    ['Issued', formatDate(issuedOn)],
    ['Due by', formatDate(dueOn)],
  ];
  const metaWidths = [0.3, 0.22, 0.16, 0.16, 0.16];
  let x = M;
  meta.forEach(([label, value], i) => {
    const width = W * metaWidths[i]!;
    pdf.text(label.toUpperCase(), x, 104, { size: 6.5, color: C.muted });
    pdf.text(value, x, 117, { font: 'bold', size: 9.5, maxWidth: width - 8 });
    x += width;
  });
  y = 134;

  if (lines.length === 0) {
    pdf.text('No sales have been imported for this month.', M, y + 20, { size: 10, color: C.muted });
  } else {
    const boxes: { label: string; value: string; bar: string; fill?: string; color?: string }[] = [
      { label: 'Sales in', value: formatPounds(totals.income), bar: C.good },
      { label: 'Refunds out', value: `−${formatPounds(totals.refunds)}`, bar: C.red, color: C.bad },
      { label: 'Net sales', value: formatPounds(totals.net), bar: C.charcoal, fill: C.canvas },
      { label: `MSF due${totals.oneRate != null ? ` at ${totals.oneRate}%` : ''}`, value: formatPounds(totals.fee), bar: C.purple, fill: C.charcoal, color: C.white },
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
      pdf.text(box.label.toUpperCase(), left + 10, y + 19, { size: 6.5, font: 'bold', color: box.fill === C.charcoal ? '#d7d7da' : C.muted });
      pdf.text(box.value, left + 10, y + 42, { font: 'display', size: 18, color: box.color ?? C.ink, maxWidth: boxWidth - 16 });
    });
    y += 54 + 22;

    // Several settings: one line each, then the total.
    if (!totals.single) {
      const cols = [W - 5 * 72, 72, 72, 72, 72, 72];
      const right = (i: number) => M + cols.slice(0, i + 1).reduce((a, b) => a + b, 0);
      const row = (cells: string[], options: { font?: 'regular' | 'bold'; color?: string } = {}) => {
        cells.forEach((cell, i) => {
          if (i === 0) pdf.text(cell, M, y, { size: 9, font: options.font, color: options.color, maxWidth: cols[0]! - 8 });
          else pdf.text(cell, right(i), y, { size: 9, font: i === 5 ? 'bold' : options.font, color: options.color, align: 'right' });
        });
      };
      row(['Setting', 'Sales in', 'Refunds out', 'Net sales', 'MSF rate', 'MSF'], { font: 'bold' });
      pdf.line(M, y + 5, M + W, y + 5, C.ink, 1.2);
      y += 19;
      for (const l of lines) {
        if (y > BOTTOM) continued();
        row([l.setting_name, formatPounds(incomeOf(l)), refundsOf(l) ? `−${formatPounds(refundsOf(l))}` : '—',
          formatPounds(l.sales_pence), rateOf(l), formatPounds(l.fee_pence)]);
        pdf.line(M, y + 5, M + W, y + 5, C.line);
        y += 17;
      }
      pdf.line(M, y - 12, M + W, y - 12, C.ink, 1.2);
      row(['Total', formatPounds(totals.income), totals.refunds ? `−${formatPounds(totals.refunds)}` : '—',
        formatPounds(totals.net), '', formatPounds(totals.fee)], { font: 'bold' });
      y += 26;
    }

    // Each setting like a bank statement.
    const widths = [40, 42, 0, 74, 54, 54, 62];
    widths[2] = W - widths.reduce((a, b) => a + b, 0);
    const lefts = widths.map((_, i) => M + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const rights = lefts.map((left, i) => left + widths[i]! - 6);
    const heading = () => {
      pdf.rect(M, y, W, 17, C.charcoal);
      ['Date', 'Order', 'Details', 'Payment'].forEach((label, i) => pdf.text(label.toUpperCase(), lefts[i]! + 6, y + 11.5, { size: 6.5, font: 'bold', color: C.white }));
      ['In', 'Out', 'Balance'].forEach((label, i) => pdf.text(label.toUpperCase(), rights[i + 4]!, y + 11.5, { size: 6.5, font: 'bold', color: C.white, align: 'right' }));
      y += 17;
    };
    const ledgerRow = (r: LedgerRow, shade: boolean) => {
      const height = 15;
      if (shade) pdf.rect(M, y, W, height, C.zebra);
      const base = y + 10.5;
      const ink = r.counted ? C.ink : '#9a9ca3';
      pdf.text(dayMonth(r.date), lefts[0]! + 6, base, { size: 8, color: r.counted ? C.muted : ink });
      pdf.text(`#${r.orderNo}`, lefts[1]! + 6, base, { size: 8, color: ink, maxWidth: widths[1]! - 8 });
      pdf.text(r.customer, lefts[2]! + 6, base, { size: 8, font: 'bold', color: ink, maxWidth: widths[2]! - 10 });
      pdf.text(r.note || r.payment, lefts[3]! + 6, base, { size: 7.5, color: r.counted ? C.muted : ink, maxWidth: widths[3]! - 10 });
      if (!r.out) pdf.text(formatPounds(r.amountPence), rights[4]!, base, { size: 8, color: r.counted ? C.good : ink, align: 'right' });
      if (r.out) pdf.text(formatPounds(r.amountPence), rights[5]!, base, { size: 8, font: 'bold', color: r.counted ? C.bad : ink, align: 'right' });
      pdf.text(formatPounds(r.balancePence), rights[6]!, base, { size: 8, font: 'bold', color: ink, align: 'right' });
      pdf.line(M, y + height, M + W, y + height, '#eff0f3', 0.4);
      y += height;
    };

    for (const l of lines) {
      const rows = ledgerRows(l, data.transactions.get(l.sales_month_id) ?? [], data.windows?.get(l.setting_id));
      if (y + 17 + 20 + 15 * Math.min(rows.length, 4) > BOTTOM) continued();
      pdf.text(totals.single ? 'Sales in and out' : `${l.setting_name} · sales in and out`, M, y + 4, { font: 'display', size: 12.5, maxWidth: W - 150 });
      pdf.text(`${l.order_count} orders · ${l.refund_count} refund${l.refund_count === 1 ? '' : 's'}`, M + W, y + 4, { size: 8.5, color: C.muted, align: 'right' });
      y += 12;
      heading();
      rows.forEach((r, i) => {
        if (y + 15 > BOTTOM) { continued(); heading(); }
        ledgerRow(r, i % 2 === 1);
      });
      if (y + 40 > BOTTOM) continued();
      pdf.line(M, y, M + W, y, C.ink, 1.2);
      pdf.text('Totals', lefts[0]! + 6, y + 12, { size: 8.5, font: 'bold' });
      pdf.text(formatPounds(incomeOf(l)), rights[4]!, y + 12, { size: 8.5, font: 'bold', align: 'right' });
      pdf.text(l.basis === 'ledger' ? formatPounds(l.refund_pence) : '—', rights[5]!, y + 12, { size: 8.5, font: 'bold', align: 'right' });
      pdf.text(formatPounds(l.sales_pence), rights[6]!, y + 12, { size: 8.5, font: 'bold', align: 'right' });
      y += 18;
      pdf.rect(M, y, W, 20, C.charcoal);
      pdf.text(feeLabel(l), lefts[0]! + 6, y + 13.5, { size: 9, font: 'bold', color: C.white, maxWidth: W - 110 });
      pdf.text(formatPounds(l.fee_pence), rights[6]!, y + 13.5, { size: 10, font: 'display', color: C.white, align: 'right' });
      y += 20 + 24;
    }

    if (y + 16 > BOTTOM) continued();
    pdf.text(`MSF is charged on net sales (sales in less refunds out) at the rate shown. Payment due by ${formatDate(dueOn)}.`,
      M, y, { size: 8.5, color: C.muted, maxWidth: W });
  }

  // Footers, now the number of pages is known.
  const count = pdf.pageCount;
  for (let i = 0; i < count; i += 1) {
    pdf.onPage(i, () => {
      pdf.line(M, A4.height - 40, M + W, A4.height - 40, C.line);
      const left = `${clubName} · ${TITLE} · ${formatMonth(month)}`;
      const right = `Page ${i + 1} of ${count}`;
      pdf.text(left, M, A4.height - 27, { size: 7.5, color: C.muted, maxWidth: W - textWidth(right, 'regular', 7.5) - 12 });
      pdf.text(right, M + W, A4.height - 27, { size: 7.5, color: C.muted, align: 'right' });
    });
  }
  return pdf.bytes();
}

// --- Excel ---------------------------------------------------------------------------------

const band: CellStyle = { fill: C.charcoal, color: C.white, bold: true, size: 16 };
const subBand: CellStyle = { fill: C.charcoal, color: '#d7d7da', size: 11 };
const rule: CellStyle = { fill: C.red };
const head: CellStyle = { fill: C.charcoal, color: C.white, bold: true, size: 10 };
const money: CellStyle = { format: POUNDS, align: 'right' };
const label: CellStyle = { color: C.muted, size: 9 };
const strong: CellStyle = { bold: true };
const hair: CellStyle = { border: 'bottom', borderColor: '#e8e9ec' };
const total: CellStyle = { bold: true, border: 'top', borderColor: C.ink };
const fee: CellStyle = { fill: C.charcoal, color: C.white, bold: true };
const pounds = (pence: number | null | undefined, style: CellStyle = {}): Cell =>
  ({ value: pence == null ? null : Number(pence) / 100, style: { ...money, ...style } });
const blank = (n: number): null[] => Array.from({ length: n }, () => null);

function titleRows(title: string, subtitle: string, columns: number): Row[] {
  return [
    { cells: [title, ...blank(columns - 1)], height: 32, style: band },
    { cells: [subtitle, ...blank(columns - 1)], height: 20, style: subBand },
    { cells: blank(columns), height: 4, style: rule },
  ];
}

export function statementWorkbook(data: StatementData): Buffer {
  const { clubName, franchiseName, month, lines } = data;
  const { issuedOn, dueOn } = statementDates(month);
  const totals = statementTotals(lines);

  // Sheet 1: the statement.
  const summary: Row[] = [
    ...titleRows(TITLE, `${clubName} · ${formatMonth(month)}`, 8),
    { cells: [] },
    { cells: [{ value: 'To', style: label }, { value: `${franchiseName}${totals.single ? ` · ${totals.single.setting_name}` : ''}`, style: strong }] },
    { cells: [{ value: 'From', style: label }, { value: clubName, style: strong }] },
    { cells: [{ value: 'MSF rate', style: label }, { value: totals.rateLabel, style: strong }] },
    { cells: [{ value: 'Issued', style: label }, { value: excelDate(issuedOn), style: { ...strong, format: DATE, align: 'left' } }] },
    { cells: [{ value: 'Due by', style: label }, { value: excelDate(dueOn), style: { ...strong, format: DATE, align: 'left' } }] },
    { cells: [] },
    { cells: ['Setting', 'Orders', 'Refunds', 'Sales in', 'Refunds out', 'Net sales', 'MSF rate', 'MSF due']
        .map((value, i) => ({ value, style: { ...head, align: i === 0 ? 'left' : 'right' } as CellStyle })), height: 22 },
    ...lines.map((l): Row => ({
      style: hair,
      cells: [l.setting_name, { value: l.order_count, style: { align: 'right' } }, { value: l.refund_count, style: { align: 'right' } },
        pounds(incomeOf(l)), pounds(refundsOf(l), { color: refundsOf(l) ? C.bad : C.ink }), pounds(l.sales_pence),
        { value: rateOf(l), style: { align: 'right' } }, pounds(l.fee_pence, strong)],
    })),
    { style: total, height: 22,
      cells: ['Total', { value: lines.reduce((n, l) => n + Number(l.order_count), 0), style: { align: 'right' } },
        { value: lines.reduce((n, l) => n + Number(l.refund_count), 0), style: { align: 'right' } },
        pounds(totals.income), pounds(totals.refunds), pounds(totals.net), null, pounds(totals.fee, fee)] },
    { cells: [] },
    { cells: [{ value: `MSF is charged on net sales (sales in less refunds out) at the rate shown. Payment due by ${formatDate(dueOn)}.`, style: label }] },
    { cells: [{ value: 'Each setting’s orders are listed on its own sheet.', style: label }] },
  ];
  const sheets: Sheet[] = [{
    name: 'Statement', widths: [38, 11, 11, 15, 15, 15, 12, 16], rows: summary,
    merges: ['A1:H1', 'A2:H2', 'A3:H3'], tabColor: C.red, landscape: true,
  }];

  // One sheet per setting: every payment and refund.
  const columns = ['Date', 'Order', 'Entry', 'Reference', 'Name', 'Payment', 'In', 'Out', 'Balance', 'Counted', 'Note'];
  for (const l of lines) {
    const rows = ledgerRows(l, data.transactions.get(l.sales_month_id) ?? [], data.windows?.get(l.setting_id));
    const first = 5;                       // first data row (1-based)
    const last = first + rows.length - 1;
    sheets.push({
      name: l.setting_name,
      widths: [13, 10, 9, 16, 44, 20, 13, 13, 14, 10, 40],
      merges: ['A1:K1', 'A2:K2', 'A3:K3'],
      freezeRows: 4,
      filter: rows.length ? `A4:K${last}` : undefined,
      tabColor: C.purple,
      landscape: true,
      rows: [
        ...titleRows(`${l.setting_name} · sales in and out`,
          `${franchiseName} · ${formatMonth(month)} · ${l.order_count} orders · ${l.refund_count} refund${l.refund_count === 1 ? '' : 's'} · MSF rate ${rateOf(l)}`, 11),
        { cells: columns.map((value, i) => ({ value, style: { ...head, align: i >= 6 && i <= 8 ? 'right' : i === 9 ? 'center' : 'left' } as CellStyle })), height: 22 },
        ...rows.map((r): Row => {
          const off: CellStyle = r.counted ? {} : { color: '#9a9ca3', italic: true };
          return {
            style: { ...hair, ...off },
            cells: [
              { value: excelDate(r.date), style: { format: DATE, align: 'left' } },
              { value: r.orderNo, style: { align: 'left' } }, { value: r.entryId, style: { align: 'left' } }, r.reference, r.customer, r.payment,
              r.out ? null : pounds(r.amountPence, r.counted ? { color: C.good } : off),
              r.out ? pounds(r.amountPence, r.counted ? { color: C.bad } : off) : null,
              pounds(r.balancePence, { bold: true, ...off }),
              { value: r.counted ? 'Yes' : 'No', style: { align: 'center' } }, r.note,
            ],
          };
        }),
        { style: total, height: 22,
          cells: ['Totals', ...blank(5), pounds(incomeOf(l)), l.basis === 'ledger' ? pounds(l.refund_pence) : null, pounds(l.sales_pence), null, 'Net sales'] },
        { style: fee, height: 22, cells: [feeLabel(l), ...blank(7), pounds(l.fee_pence, fee), null, null] },
      ],
    });
  }
  return workbook(sheets);
}

/**
 * CSV for spreadsheets. Cells starting with = + - @ are prefixed with an
 * apostrophe so Excel shows them as text instead of running them as formulas.
 */
export function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvFile(headers: string[], rows: unknown[][]): string {
  return `﻿${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** Pence as a plain number of pounds for spreadsheets, e.g. 123456 → "1234.56". */
export function poundsCell(pence: number | null): string {
  return pence == null ? '' : (pence / 100).toFixed(2);
}

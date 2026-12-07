// A small Excel (.xlsx) writer: styled cells, column widths, merged title bands, frozen
// headings and filters. No dependencies. Text is always written as text, never as a formula,
// so a name starting with "=" can't run anything when the file is opened.
import { deflateRawSync } from 'node:zlib';

export type CellStyle = {
  bold?: boolean; italic?: boolean; size?: number; color?: string; fill?: string; format?: string;
  align?: 'left' | 'right' | 'center'; wrap?: boolean; border?: 'bottom' | 'top'; borderColor?: string;
};
export type Cell = { value: string | number | null; style?: CellStyle };
export type Row = { cells: (Cell | string | number | null)[]; height?: number; style?: CellStyle };
export type Sheet = {
  name: string;
  widths: number[];
  rows: Row[];
  merges?: string[];          // e.g. "A1:H1"
  freezeRows?: number;        // rows kept in view while scrolling
  filter?: string;            // e.g. "A4:L120"
  tabColor?: string;
  landscape?: boolean;
};

export const POUNDS = '"£"#,##0.00;[Red]-"£"#,##0.00';
export const DATE = 'dd mmm yyyy';

/** A calendar date ("2026-11-03") as Excel's day number. */
export function excelDate(iso: string): number {
  return Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000) + 25_569;
}

const esc = (text: string) =>
  text.replace(/[^\x09\x0A\x0D\x20-퟿-�]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;
const column = (index: number): string => (index >= 26 ? column(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));

/** Sheet names: at most 31 characters, none of []:*?/\, and no two the same. */
export function sheetNames(wanted: string[]): string[] {
  const used = new Set<string>();
  return wanted.map((name) => {
    const base = name.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
    let candidate = base;
    for (let n = 2; used.has(candidate.toLowerCase()); n += 1) candidate = `${base.slice(0, 31 - ` ${n}`.length)} ${n}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

class Styles {
  private fonts = ['<font><sz val="11"/><color rgb="FF202126"/><name val="Calibri"/><family val="2"/></font>'];
  private fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  private formats: string[] = [];
  private xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private seen = new Map<string, number>();

  private index(list: string[], xml: string): number {
    const at = list.indexOf(xml);
    return at >= 0 ? at : list.push(xml) - 1;
  }

  id(style?: CellStyle): number {
    if (!style) return 0;
    const key = JSON.stringify(style);
    const known = this.seen.get(key);
    if (known !== undefined) return known;
    const font = this.index(this.fonts,
      `<font>${style.bold ? '<b/>' : ''}${style.italic ? '<i/>' : ''}<sz val="${style.size ?? 11}"/>`
      + `<color rgb="${argb(style.color ?? '#202126')}"/><name val="Calibri"/><family val="2"/></font>`);
    const fill = style.fill
      ? this.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(style.fill)}"/><bgColor indexed="64"/></patternFill></fill>`)
      : 0;
    const edge = `<${style.border ?? 'bottom'} style="thin"><color rgb="${argb(style.borderColor ?? '#D5D7DC')}"/></${style.border ?? 'bottom'}>`;
    const border = style.border
      ? this.index(this.borders, `<border><left/><right/>${style.border === 'top' ? edge : '<top/>'}${style.border === 'bottom' ? edge : '<bottom/>'}<diagonal/></border>`)
      : 0;
    const format = style.format ? 164 + this.index(this.formats, style.format) : 0;
    const alignment = `<alignment${style.align ? ` horizontal="${style.align}"` : ''} vertical="center"${style.wrap ? ' wrapText="1"' : ''}/>`;
    const xf = this.xfs.push(
      `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1"`
      + `${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''}${format ? ' applyNumberFormat="1"' : ''} applyAlignment="1">${alignment}</xf>`,
    ) - 1;
    this.seen.set(key, xf);
    return xf;
  }

  xml(): string {
    const group = (tag: string, items: string[]) => `<${tag} count="${items.length}">${items.join('')}</${tag}>`;
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + (this.formats.length ? group('numFmts', this.formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`)) : '')
      + group('fonts', this.fonts) + group('fills', this.fills) + group('borders', this.borders)
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + group('cellXfs', this.xfs)
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  }
}

function sheetXml(sheet: Sheet, styles: Styles): string {
  const rows = sheet.rows.map((row, r) => {
    const cells = row.cells.map((raw, c) => {
      const cell: Cell = raw !== null && typeof raw === 'object' ? raw : { value: raw };
      const style = row.style || cell.style ? { ...row.style, ...cell.style } : undefined;
      const ref = `${column(c)}${r + 1}`;
      const s = style ? ` s="${styles.id(style)}"` : '';
      if (cell.value === null || cell.value === '') return style ? `<c r="${ref}"${s}/>` : '';
      if (typeof cell.value === 'number') return Number.isFinite(cell.value) ? `<c r="${ref}"${s}><v>${cell.value}</v></c>` : '';
      return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(cell.value.slice(0, 32_000))}</t></is></c>`;
    }).join('');
    return `<row r="${r + 1}"${row.height ? ` ht="${row.height}" customHeight="1"` : ''}>${cells}</row>`;
  }).join('');
  const freeze = sheet.freezeRows
    ? `<pane ySplit="${sheet.freezeRows}" topLeftCell="A${sheet.freezeRows + 1}" activePane="bottomLeft" state="frozen"/>`
    : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<sheetPr>${sheet.tabColor ? `<tabColor rgb="${argb(sheet.tabColor)}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr>`
    + `<sheetViews><sheetView showGridLines="0" workbookViewId="0">${freeze}</sheetView></sheetViews>`
    + '<sheetFormatPr defaultRowHeight="18"/>'
    + `<cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${rows}</sheetData>`
    + (sheet.filter ? `<autoFilter ref="${sheet.filter}"/>` : '')
    + (sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '')
    + '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>'
    + `<pageSetup paperSize="9" orientation="${sheet.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`
    + '</worksheet>';
}

// --- zip ---------------------------------------------------------------------------------
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(files: { name: string; data: string }[]): Buffer {
  const chunks: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const raw = Buffer.from(file.data, 'utf8');
    const packed = deflateRawSync(raw);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x0800, 6); header.writeUInt16LE(8, 8);
    header.writeUInt16LE(0, 10); header.writeUInt16LE(0x21, 12);      // time 00:00, date 1 Jan 1980
    header.writeUInt32LE(crc32(raw), 14); header.writeUInt32LE(packed.length, 18); header.writeUInt32LE(raw.length, 22);
    header.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4);
    header.copy(entry, 6, 4, 30);                                       // version needed … name length
    entry.writeUInt32LE(offset, 42);
    chunks.push(header, name, packed);
    directory.push(entry, name);
    offset += 30 + name.length + packed.length;
  }
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, dir, end]);
}

/** The finished .xlsx file. */
export function workbook(sheets: Sheet[]): Buffer {
  const styles = new Styles();
  const names = sheetNames(sheets.map((s) => s.name));
  const sheetFiles = sheets.map((sheet, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(sheet, styles) }));
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip([
    { name: '[Content_Types].xml', data: `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '</Types>' },
    { name: '_rels/.rels', data: `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
      + `<sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    ...sheetFiles,
    { name: 'xl/styles.xml', data: styles.xml() },
  ]);
}

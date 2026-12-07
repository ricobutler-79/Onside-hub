// A small PDF writer for branded documents: A4 pages, Roboto text, filled boxes, lines and the
// logo. No dependencies, so nothing extra to keep patched. Coordinates are points from the
// top-left corner of the page.
import { deflateSync } from 'node:zlib';
import { bold, display, logo, regular, type PdfFace } from './pdf-assets.ts';

export const A4 = { width: 595.28, height: 841.89 };
export type FontName = 'regular' | 'bold' | 'display';
const FACES: Record<FontName, PdfFace> = { regular, bold, display };
const FONT_IDS: Record<FontName, string> = { regular: 'F1', bold: 'F2', display: 'F3' };

// Windows Latin ("WinAnsi") is what the embedded fonts cover. Anything else prints as "?".
const HIGH = new Map<string, number>();
{
  const decoder = new TextDecoder('windows-1252');
  for (let byte = 128; byte < 160; byte += 1) {
    const char = decoder.decode(Uint8Array.of(byte));
    if (char && char !== '�') HIGH.set(char, byte);
  }
}
function codes(text: string): number[] {
  const out: number[] = [];
  for (const char of text.replaceAll('−', '–')) {
    const code = char.codePointAt(0) ?? 63;
    if (code >= 32 && code < 128) out.push(code);
    else if (code >= 160 && code < 256) out.push(code);
    else out.push(HIGH.get(char) ?? (code === 9 || code === 10 ? 32 : 63));
  }
  return out;
}

/** Width of a piece of text in points. */
export function textWidth(text: string, font: FontName, size: number): number {
  const widths = FACES[font].widths;
  return (codes(text).reduce((sum, code) => sum + (widths[code - 32] ?? 0), 0) * size) / 1000;
}

/** The text, shortened with an ellipsis if it is wider than the space. */
export function fitText(text: string, font: FontName, size: number, maxWidth: number): string {
  if (textWidth(text, font, size) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && textWidth(`${cut}…`, font, size) > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** The text broken into lines no wider than the space (on spaces; a single long word is shortened). */
export function wrapText(text: string, font: FontName, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, font, size) <= maxWidth) line = next;
      else {
        if (line) lines.push(line);
        line = fitText(word, font, size, maxWidth);
      }
    }
    lines.push(line);
  }
  return lines;
}

const rgb = (hex: string) => {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(' ');
};
const num = (value: number) => (Math.round(value * 100) / 100).toString();

export type TextOptions = { font?: FontName; size?: number; color?: string; align?: 'left' | 'right' | 'center'; maxWidth?: number };

export class Pdf {
  private pages: string[][] = [];
  private current = -1;
  private usesLogo = false;
  private readonly title: string;

  constructor(title: string) { this.title = title; }

  get pageCount(): number { return this.pages.length; }

  addPage(): void { this.current = this.pages.push([]) - 1; }

  /** Draw on an earlier page (for "Page 1 of 3" footers once the count is known). */
  onPage(index: number, draw: () => void): void {
    const back = this.current;
    if (!this.pages[index]) return;
    this.current = index;
    draw();
    this.current = back;
  }

  private op(code: string): void {
    if (this.current < 0) this.addPage();
    this.pages[this.current]?.push(code);
  }

  /** Text with its baseline at y. x is the left edge, right edge or centre, by align. */
  text(value: string, x: number, y: number, options: TextOptions = {}): void {
    const { font = 'regular', size = 9, color = '#202126', align = 'left', maxWidth } = options;
    const shown = maxWidth ? fitText(value, font, size, maxWidth) : value;
    if (!shown) return;
    const width = textWidth(shown, font, size);
    const left = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
    const hex = codes(shown).map((code) => code.toString(16).padStart(2, '0')).join('');
    this.op(`BT /${FONT_IDS[font]} ${num(size)} Tf ${rgb(color)} rg ${num(left)} ${num(A4.height - y)} Td <${hex}> Tj ET`);
  }

  rect(x: number, y: number, width: number, height: number, fill: string): void {
    this.op(`${rgb(fill)} rg ${num(x)} ${num(A4.height - y - height)} ${num(width)} ${num(height)} re f`);
  }

  line(x1: number, y1: number, x2: number, y2: number, color = '#e8e9ec', weight = 0.6): void {
    this.op(`${rgb(color)} RG ${num(weight)} w ${num(x1)} ${num(A4.height - y1)} m ${num(x2)} ${num(A4.height - y2)} l S`);
  }

  /** The Onside logo, `height` points tall with its top-left corner at x, y. Returns its width. */
  logo(x: number, y: number, height: number): number {
    const width = (height * logo.width) / logo.height;
    this.usesLogo = true;
    this.op(`q ${num(width)} 0 0 ${num(height)} ${num(x)} ${num(A4.height - y - height)} cm /Logo Do Q`);
    return width;
  }

  /** The finished file. */
  bytes(): Buffer {
    const objects: Buffer[] = [];
    const add = (body: string | Buffer): number => { objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1')); return objects.length; };
    const stream = (dict: string, data: Buffer) =>
      Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]);

    const fontRefs = (Object.keys(FACES) as FontName[]).map((key) => {
      const face = FACES[key];
      const file = add(stream(`/Filter /FlateDecode /Length1 ${face.length}`, Buffer.from(face.data, 'base64')));
      const descriptor = add(
        `<< /Type /FontDescriptor /FontName /${face.name} /Flags 32 /FontBBox [${face.bbox.join(' ')}] /ItalicAngle 0 `
        + `/Ascent ${face.ascent} /Descent ${face.descent} /CapHeight ${face.capHeight} /StemV ${face.stemV} /FontFile2 ${file} 0 R >>`,
      );
      const font = add(
        `<< /Type /Font /Subtype /TrueType /BaseFont /${face.name} /FirstChar 32 /LastChar 255 `
        + `/Widths [${face.widths.join(' ')}] /FontDescriptor ${descriptor} 0 R /Encoding /WinAnsiEncoding >>`,
      );
      return `/${FONT_IDS[key]} ${font} 0 R`;
    });
    const image = this.usesLogo
      ? add(stream(
          `/Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
          Buffer.from(logo.rgb, 'base64'),
        ))
      : 0;
    const resources = `<< /Font << ${fontRefs.join(' ')} >>${image ? ` /XObject << /Logo ${image} 0 R >>` : ''} >>`;

    const pagesId = objects.length + this.pages.length * 2 + 1;
    const pageIds: number[] = [];
    for (const page of this.pages) {
      const content = add(stream('/Filter /FlateDecode', deflateSync(Buffer.from(page.join('\n'), 'latin1'))));
      pageIds.push(add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources ${resources} /Contents ${content} 0 R >>`,
      ));
    }
    add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
    const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (en-GB) >>`);
    const titleHex = Buffer.from(`﻿${this.title}`, 'utf16le').swap16().toString('hex');
    const info = add(`<< /Title <${titleHex}> /Producer (Onside Hub) >>`);

    const parts: Buffer[] = [Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
    const offsets: number[] = [];
    let position = parts[0]!.length;
    objects.forEach((body, index) => {
      const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
      offsets.push(position);
      position += chunk.length;
      parts.push(chunk);
    });
    const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
      ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`),
      `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${position}\n%%EOF\n`];
    parts.push(Buffer.from(xref.join(''), 'latin1'));
    return Buffer.concat(parts);
  }
}

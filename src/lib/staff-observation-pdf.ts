// A shared staff observation as a branded PDF: the self-assessment, each score, the summary and the
// member of staff's reply. Drawn from the stored answers each time, never kept as a file.
import { formatDate } from './labels.ts';
import type { ObservationContext } from './observation.ts';
import { A4, Pdf, textWidth, wrapText } from './pdf.ts';
import {
  contextLabels, groupOptions, overallLabels, scoreLabels, scoreTally, staffStandards, standardTitle,
  type Overall, type StaffRatings,
} from './staff-observation.ts';

export type StaffObservationFile = {
  club: string;
  staff: string;
  context: ObservationContext;
  observedOn: string | null;
  setting: string | null;
  yearGroup: string | null;
  activity: string | null;
  observer: string | null;
  ratings: StaffRatings;
  overall: Overall | null;
  wentWell: string | null;
  nextSteps: string | null;
  selfStrengths: string[];
  selfImprove: string | null;
  selfNote: string | null;
  replyWell: string | null;
  replyHelp: string | null;
  readAt: string | null;
  discussedAt: string | null;
};

export function staffObservationFileName(file: StaffObservationFile): string {
  const clean = (value: string) => value.normalize('NFKD').replace(/[^\w .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `Observation - ${clean(file.staff) || 'staff'} - ${file.observedOn ?? 'undated'}.pdf`;
}

const TITLE = 'Staff observation';
const C = { charcoal: '#27282d', red: '#d21e33', ink: '#202126', muted: '#56585f', line: '#e8e9ec', canvas: '#f5f5f6',
  tint: '#eaf0fa', blue: '#1d4589', white: '#ffffff' };
const SCORE_COLOUR: Record<string, string> = { 1: '#b8192d', 2: '#c47d0e', 3: '#4f8f3a', 4: '#1f6b4a', ns: '#666b75' };
const OVERALL_COLOUR: Record<Overall, string> = { strong: '#1f6b4a', on_track: '#4f8f3a', support: '#c47d0e' };
const M = 40;
const W = A4.width - M * 2;
const BOTTOM = A4.height - 54;

export function staffObservationPdf(file: StaffObservationFile): Buffer {
  const pdf = new Pdf(`${TITLE} · ${file.staff} · ${file.observedOn ? formatDate(file.observedOn) : ''}`);
  let y = 0;

  const continued = () => {
    pdf.addPage();
    pdf.text(`${file.staff} · observation${file.observedOn ? ` on ${formatDate(file.observedOn)}` : ''}`, M, 44, { font: 'display', size: 11, maxWidth: W - 90 });
    pdf.text(TITLE, M + W, 44, { size: 8, color: C.muted, align: 'right' });
    pdf.line(M, 52, M + W, 52, C.charcoal, 1.2);
    y = 70;
  };
  const room = (height: number) => { if (y + height > BOTTOM) continued(); };
  const heading = (title: string) => {
    room(40);
    pdf.rect(M, y, 3, 13, C.red);
    pdf.text(title, M + 10, y + 11, { font: 'display', size: 12.5 });
    y += 22;
  };
  const paragraph = (label: string, value: string | null) => {
    const lines = wrapText(value || '—', 'regular', 9.5, W);
    room(13 + Math.min(lines.length, 3) * 13);
    pdf.text(label, M, y + 8, { font: 'bold', size: 8.5, color: C.muted });
    y += 12;
    for (const line of lines) { room(13); pdf.text(line, M, y + 10, { size: 9.5 }); y += 13; }
    y += 7;
  };

  // Letterhead.
  pdf.addPage();
  pdf.logo(M, 34, 40);
  pdf.text(TITLE, M + W, 52, { font: 'display', size: 19, align: 'right' });
  pdf.text(`${contextLabels[file.context]} · shared with ${file.staff}`, M + W, 68, { size: 10.5, color: C.muted, align: 'right', maxWidth: W - 150 });
  pdf.line(M, 86, M + W, 86, C.charcoal, 1.6);

  const tally = scoreTally(file.ratings, file.context);
  const meta: [string, string][] = [
    ['Staff member', file.staff],
    ['Observed by', file.observer ?? '—'],
    ['Date', file.observedOn ? formatDate(file.observedOn) : '—'],
    ['School or setting', file.setting ?? '—'],
    [groupOptions[file.context].label, file.yearGroup ?? '—'],
    file.context === 'schools' ? ['Activity area', file.activity ?? '—'] : ['Type', contextLabels[file.context]],
    ['Overall', file.overall ? overallLabels[file.overall] : 'Not given'],
    ['Scores', `${tally[4]} strong · ${tally[3]} secure · ${tally[2]} developing · ${tally[1]} needs support · ${tally.ns} not seen`],
  ];
  const half = W / 2;
  meta.forEach(([label, value], i) => {
    const x = M + (i % 2) * half;
    const top = 104 + Math.floor(i / 2) * 27;
    pdf.text(label.toUpperCase(), x, top, { size: 6.5, color: C.muted });
    const colour = label === 'Overall' && file.overall ? OVERALL_COLOUR[file.overall] : C.ink;
    pdf.text(value, x, top + 12, { font: 'bold', size: label === 'Scores' ? 8.5 : 9.5, color: colour, maxWidth: half - 12 });
  });
  y = 104 + Math.ceil(meta.length / 2) * 27 + 4;

  // Their self-assessment, in a tinted box.
  const strengths = file.selfStrengths.map((key) => standardTitle(file.context, key)).filter(Boolean).join(', ');
  const improve = standardTitle(file.context, file.selfImprove);
  const selfLines = [
    ...(strengths ? wrapText(`Strengths: ${strengths}`, 'regular', 9, W - 24) : []),
    ...(improve ? wrapText(`Wants to get better at: ${improve}`, 'regular', 9, W - 24) : []),
    ...(file.selfNote ? wrapText(`Asked the observer to look at: ${file.selfNote}`, 'regular', 9, W - 24) : []),
  ];
  heading('Self-assessment, before the observation');
  const boxLines = selfLines.length ? selfLines : ['No self-assessment was filled in.'];
  const boxHeight = boxLines.length * 12.5 + 12;
  room(boxHeight + 8);
  pdf.rect(M, y, W, boxHeight, C.tint);
  pdf.rect(M, y, 3, boxHeight, C.blue);
  let lineY = y + 15;
  for (const line of boxLines) { pdf.text(line, M + 12, lineY, { size: 9 }); lineY += 12.5; }
  y += boxHeight + 14;

  // One row per standard: number, title and what was seen on the left, the score on the right.
  heading('What was observed');
  const scoreX = M + W - 96;
  staffStandards[file.context].forEach((standard, i) => {
    const rating = file.ratings[standard.key];
    const score = rating?.score ?? 'ns';
    const tag = file.selfStrengths.includes(standard.key) ? 'Their strength' : file.selfImprove === standard.key ? 'They want to improve this' : '';
    const detail = [...(rating?.seen?.length ? [rating.seen.join(' · ')] : []), ...(rating?.note ? [rating.note] : [])].join('\n');
    const detailLines = detail ? wrapText(detail, 'regular', 8.5, scoreX - M - 30) : [];
    const height = 17 + detailLines.length * 11 + 6;
    room(height);
    pdf.text(String(i + 1), M, y + 11, { font: 'bold', size: 9, color: C.muted });
    pdf.text(standard.title, M + 16, y + 11, { font: 'bold', size: 9.5 });
    if (tag) pdf.text(tag, M + 16 + textWidth(standard.title, 'bold', 9.5) + 8, y + 11, { font: 'bold', size: 7.5, color: C.blue });
    pdf.rect(scoreX, y + 1, 14, 14, SCORE_COLOUR[String(score)] ?? C.muted);
    pdf.text(score === 'ns' ? '–' : String(score), scoreX + 7, y + 11.5, { font: 'bold', size: 9, color: C.white, align: 'center' });
    pdf.text(scoreLabels[score], scoreX + 20, y + 11, { font: 'bold', size: 9 });
    let detailY = y + 23;
    for (const line of detailLines) { pdf.text(line, M + 16, detailY, { size: 8.5, color: C.muted }); detailY += 11; }
    y += height;
    pdf.line(M, y - 3, M + W, y - 3, C.line);
  });
  y += 8;

  heading('Summary');
  paragraph('What went well', file.wentWell);
  paragraph('Next steps we agreed', file.nextSteps);

  heading(`${file.staff.split(' ')[0]}’s reply`);
  paragraph('What I thought went well', file.replyWell);
  paragraph('What I’d like help with', file.replyHelp);
  room(22);
  pdf.line(M, y + 2, M + W, y + 2, C.line);
  pdf.text(file.readAt ? `Read by ${file.staff} on ${formatDate(file.readAt)}` : 'Not yet marked as read', M, y + 15, { size: 8.5, color: C.muted, maxWidth: half - 8 });
  pdf.text(file.discussedAt ? `Talked through together on ${formatDate(file.discussedAt)}` : 'Not yet marked as talked through', M + half, y + 15, { size: 8.5, color: C.muted, maxWidth: half });
  y += 24;

  const count = pdf.pageCount;
  for (let i = 0; i < count; i += 1) {
    pdf.onPage(i, () => {
      pdf.line(M, A4.height - 40, M + W, A4.height - 40, C.line);
      const rightText = `Page ${i + 1} of ${count}`;
      pdf.text(`${file.club} · ${TITLE} · ${file.staff}${file.context === 'schools' ? ' · Standards follow the DfE Teachers’ Standards and the PE curriculum' : ''}`,
        M, A4.height - 27, { size: 7.5, color: C.muted, maxWidth: W - textWidth(rightText, 'regular', 7.5) - 12 });
      pdf.text(rightText, M + W, A4.height - 27, { size: 7.5, color: C.muted, align: 'right' });
    });
  }
  return pdf.bytes();
}

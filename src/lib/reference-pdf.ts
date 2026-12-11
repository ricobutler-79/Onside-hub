// A returned reference as a branded PDF, so it can be filed and read as one tidy document.
// Drawn only from the answers stored on the referee request.
import { formatDate } from './labels.ts';
import { A4, Pdf, textWidth, wrapText } from './pdf.ts';
import { DETAILS_NEEDED, REFERENCE_GROUPS, referenceFlags, referenceGroupLabels, referenceQuestions } from './reference-questions.ts';

export type ReferenceFile = {
  club: string;
  candidate: string;
  role: string | null;
  referee: { name: string; email: string; organisation: string | null; relationship: string | null };
  sentAt: string | null;
  receivedAt: string | null;
  /** How it was signed off, in words: "Verified automatically", "Verified by HR", "Waiting for HR review"… */
  outcome: string;
  reviewedAt: string | null;
  reviewNotes: string | null;
  response: Record<string, string>;
};

export function referenceFileName(file: ReferenceFile): string {
  const clean = (value: string) => value.normalize('NFKD').replace(/[^\w .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `Reference - ${clean(file.candidate) || 'candidate'} - from ${clean(file.referee.name) || 'referee'}.pdf`;
}

const TITLE = 'Reference';
const C = { charcoal: '#27282d', red: '#d21e33', ink: '#202126', muted: '#56585f', line: '#e8e9ec', canvas: '#f5f5f6',
  good: '#2f6b52', bad: '#b8192d', blue: '#2f5fb3', white: '#ffffff' };
const M = 40;
const W = A4.width - M * 2;
const BOTTOM = A4.height - 54;

export function referencePdf(file: ReferenceFile): Buffer {
  const { response } = file;
  const pdf = new Pdf(`${TITLE} · ${file.candidate} · from ${file.referee.name}`);
  let y = 0;

  const continued = () => {
    pdf.addPage();
    pdf.text(`${file.candidate} · reference from ${file.referee.name}`, M, 44, { font: 'display', size: 11, maxWidth: W - 70 });
    pdf.text(TITLE, M + W, 44, { size: 8, color: C.muted, align: 'right' });
    pdf.line(M, 52, M + W, 52, C.charcoal, 1.2);
    y = 70;
  };
  const room = (height: number) => { if (y + height > BOTTOM) continued(); };

  // Letterhead.
  pdf.addPage();
  pdf.logo(M, 34, 40);
  pdf.text(TITLE, M + W, 52, { font: 'display', size: 19, align: 'right' });
  pdf.text(`For ${file.candidate}`, M + W, 68, { size: 11, color: C.muted, align: 'right', maxWidth: W - 150 });
  pdf.line(M, 86, M + W, 86, C.charcoal, 1.6);

  const meta: [string, string][] = [
    ['Applicant', file.candidate],
    ['Role applied for', file.role ?? 'General application'],
    ['Referee', file.referee.name],
    ['Referee’s organisation', file.referee.organisation ?? '—'],
    ['Referee’s email', file.referee.email],
    ['Relationship', file.referee.relationship ?? '—'],
    ['Requested', file.sentAt ? formatDate(file.sentAt) : '—'],
    ['Received', file.receivedAt ? formatDate(file.receivedAt) : '—'],
  ];
  const half = W / 2;
  meta.forEach(([label, value], i) => {
    const x = M + (i % 2) * half;
    const top = 104 + Math.floor(i / 2) * 27;
    pdf.text(label.toUpperCase(), x, top, { size: 6.5, color: C.muted });
    pdf.text(value, x, top + 12, { font: 'bold', size: 9.5, maxWidth: half - 12 });
  });
  y = 104 + Math.ceil(meta.length / 2) * 27 + 2;

  // Outcome, and anything HR should read first.
  const flags = referenceFlags(response);
  const outcomeLines = wrapText(
    [file.outcome + (file.reviewedAt ? ` on ${formatDate(file.reviewedAt)}` : ''), ...(file.reviewNotes ? [`Review note: ${file.reviewNotes}`] : [])].join('\n'),
    'regular', 9, W - 24,
  );
  const flagLines = flags.length ? wrapText(`To look into: ${flags.join(' · ')}`, 'bold', 9, W - 24) : [];
  const boxHeight = (outcomeLines.length + flagLines.length) * 12.5 + 12;
  pdf.rect(M, y, W, boxHeight, flags.length ? '#fdf3f4' : C.canvas);
  pdf.rect(M, y, 3, boxHeight, flags.length ? C.red : C.good);
  let lineY = y + 15;
  for (const line of flagLines) { pdf.text(line, M + 12, lineY, { font: 'bold', size: 9, color: C.bad }); lineY += 12.5; }
  for (const line of outcomeLines) { pdf.text(line, M + 12, lineY, { size: 9 }); lineY += 12.5; }
  y += boxHeight + 14;

  for (const group of REFERENCE_GROUPS) {
    const questions = referenceQuestions.filter((q) => q.group === group && response[q.key]);
    if (!questions.length) continue;
    room(46);
    pdf.rect(M, y, 3, 13, C.red);
    pdf.text(referenceGroupLabels[group].title, M + 10, y + 11, { font: 'display', size: 12.5 });
    y += 22;

    // Ratings sit one per row, with the answer on the right.
    const ratings = questions.filter((q) => q.kind === 'rating');
    for (const q of ratings) {
      room(18);
      const answer = response[q.key]!;
      pdf.text(q.label, M, y + 9, { size: 9, maxWidth: W - 90 });
      pdf.text(answer, M + W, y + 9, {
        font: 'bold', size: 9, align: 'right',
        color: answer === 'Poor' ? C.bad : answer === 'Excellent' || answer === 'Good' ? C.good : C.ink,
      });
      pdf.line(M, y + 15, M + W, y + 15, C.line);
      y += 18;
    }
    if (ratings.length) y += 6;

    for (const q of questions.filter((item) => item.kind !== 'rating')) {
      const raw = response[q.key]!;
      const answer = q.kind === 'yesno' ? (raw === 'yes' ? 'Yes' : 'No') : raw;
      const flagged = (q.key in DETAILS_NEEDED && raw === 'yes') || (q.key === 'would_reemploy' && raw === 'no');
      const labelLines = wrapText(q.label, 'bold', 8.5, W);
      const answerLines = wrapText(answer, flagged ? 'bold' : 'regular', 9.5, W);
      room(labelLines.length * 11 + 13);
      for (const line of labelLines) { pdf.text(line, M, y + 8, { font: 'bold', size: 8.5, color: C.muted }); y += 11; }
      for (const line of answerLines) {
        room(13);
        pdf.text(line, M, y + 10, { font: flagged ? 'bold' : 'regular', size: 9.5, color: flagged ? C.bad : C.ink });
        y += 13;
      }
      y += 7;
    }
    y += 4;
  }

  room(24);
  for (const line of wrapText(
    'Given in confidence by the referee through a private one-time link. Keep with the applicant’s recruitment record.', 'regular', 7.5, W,
  )) {
    pdf.text(line, M, y + 8, { size: 7.5, color: C.muted });
    y += 10.5;
  }

  const count = pdf.pageCount;
  for (let i = 0; i < count; i += 1) {
    pdf.onPage(i, () => {
      pdf.line(M, A4.height - 40, M + W, A4.height - 40, C.line);
      const rightText = `Page ${i + 1} of ${count}`;
      pdf.text(`${file.club} · ${TITLE} · ${file.candidate} · from ${file.referee.name} · Confidential`, M, A4.height - 27,
        { size: 7.5, color: C.muted, maxWidth: W - textWidth(rightText, 'regular', 7.5) - 12 });
      pdf.text(rightText, M + W, A4.height - 27, { size: 7.5, color: C.muted, align: 'right' });
    });
  }
  return pdf.bytes();
}

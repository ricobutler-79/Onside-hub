// "Before they start": one page for a new starter. Each check is verified once and shown with when
// and how; training and documents sit beside it. What actually blocks a start comes from the
// database (start_blockers), so this page can never say "ready" when the hub would refuse.
import Link from 'next/link';
import { Check, CircleAlert, FileSignature, GraduationCap, Minus, ShieldCheck, TriangleAlert } from 'lucide-react';
import { formatDate } from '@/lib/labels';

export type StartLine = {
  label: string;
  /** done: in place. todo: stops a start. open: still to do, but doesn't stop a start. warn: missing and worth a warning. off: not required. */
  state: 'done' | 'todo' | 'open' | 'warn' | 'off';
  detail: string;
};

const icon = { done: Check, todo: CircleAlert, open: Minus, warn: TriangleAlert, off: Check } as const;

function Column({ title, Icon, lines, href, action }: { title: string; Icon: typeof Check; lines: StartLine[]; href: string; action: string }) {
  const left = lines.filter((l) => l.state === 'todo' || l.state === 'open').length;
  return (
    <section className="sf-col" aria-label={title}>
      <h3><Icon size={16} aria-hidden="true" /> {title} <small>{left === 0 ? 'All in place' : `${left} to do`}</small></h3>
      <ul>
        {lines.map((line) => {
          const Mark = icon[line.state];
          return (
            <li key={line.label} className={`is-${line.state}`}>
              <span className="sf-mark"><Mark size={13} aria-hidden="true" /></span>
              <strong>{line.label}</strong>
              <small>{line.detail}</small>
            </li>
          );
        })}
      </ul>
      <Link className="sf-more" href={href}>{action}</Link>
    </section>
  );
}

export function StartFile({
  firstName, blockers, hasApplication, checks, training, documents, base,
}: {
  firstName: string;
  /** From start_blockers(); null when there is no open application to ask about. */
  blockers: string[] | null;
  hasApplication: boolean;
  checks: StartLine[];
  training: StartLine[];
  documents: StartLine[];
  base: string;
}) {
  const ready = blockers !== null && blockers.length === 0;
  const warnings = [...checks, ...training, ...documents].filter((l) => l.state === 'warn');
  return (
    <section className={`sf ${ready ? 'is-ready' : ''}`} aria-label="Before they start">
      <header className="sf-head">
        <div>
          <h2>{ready ? `${firstName} can start` : `Before ${firstName} starts`}</h2>
          <p>
            {blockers === null
              ? hasApplication ? 'Checks, training and documents on one page.' : 'No open application, so nothing is waiting on a start decision.'
              : ready ? 'Checks and start training are all in place. Approve the start on their application.'
              : `${blockers.length} ${blockers.length === 1 ? 'thing stops' : 'things stop'} the start being approved.`}
          </p>
        </div>
        {blockers !== null && <span className="sf-verdict">{ready ? 'Ready' : `${blockers.length} to do`}</span>}
      </header>
      {blockers !== null && blockers.length > 0 && (
        <ul className="sf-blockers">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
      )}
      {warnings.length > 0 && (
        <p className="sf-warn">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{warnings.map((w) => `${w.label}: ${w.detail.toLowerCase()}`).join('. ')}. This doesn’t stop them starting.</span>
        </p>
      )}
      <div className="sf-cols">
        <Column title="Checks" Icon={ShieldCheck} lines={checks} href={`${base}?tab=checks`} action="Verify or update checks" />
        <Column title="Training" Icon={GraduationCap} lines={training} href={`${base}?tab=training`} action="Add training" />
        <Column title="Documents" Icon={FileSignature} lines={documents} href={`${base}?tab=documents`} action="Send or view documents" />
      </div>
    </section>
  );
}

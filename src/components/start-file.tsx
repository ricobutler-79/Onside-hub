// "Before they start": one page for a new starter. Each check is verified once and shown with when
// and how; training and documents sit beside it. What actually blocks a start comes from the
// database (start_blockers), so this page can never say "ready" when the hub would refuse.
import Link from 'next/link';
import { Check, CircleAlert, ExternalLink, FileSignature, GraduationCap, Minus, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { refreshBackgroundCheck } from '@/app/[club]/people/zinc-actions';
import type { Tone } from '@/lib/labels';
import { zincCheckName, zincCheckTone } from '@/lib/zinc-labels';

export type StartLine = {
  label: string;
  /** done: in place. todo: stops a start. open: still to do, but doesn't stop a start. warn: missing and worth a warning. off: not required. */
  state: 'done' | 'todo' | 'open' | 'warn' | 'off';
  detail: string;
};

/** Where the person's Zinc background check has got to, shown at the top of the Checks column (HR only). */
export type StartZinc = {
  club: string;
  personId: string;
  /** The newest check that wasn't cancelled; null when none has been sent. */
  screeningId: string | null;
  canRefresh: boolean;
  label: string | null;
  tone: Tone;
  checks: { type: string; status: string }[];
  reportUrl: string | null;
};

const sentence = (status: string) => status.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function ZincStrip({ zinc, href }: { zinc: StartZinc; href: string }) {
  return (
    <div className="sf-zinc">
      <div className="sf-zinc-head">
        <ShieldCheck size={15} aria-hidden="true" />
        <strong>Zinc</strong>
        <span className={`sf-zinc-state is-${zinc.tone}`}>{zinc.label ?? 'No check sent yet'}</span>
      </div>
      {zinc.checks.length > 0 && (
        <ul className="sf-zinc-rows">
          {zinc.checks.map((c, i) => (
            <li key={`${c.type}-${i}`}>
              <span>{zincCheckName(c.type)}</span>
              <em className={`is-${zincCheckTone(c.status)}`}>{sentence(c.status)}</em>
            </li>
          ))}
        </ul>
      )}
      <div className="sf-zinc-actions">
        {zinc.screeningId && zinc.canRefresh && (
          <form action={refreshBackgroundCheck}>
            <input type="hidden" name="club" value={zinc.club} />
            <input type="hidden" name="person_id" value={zinc.personId} />
            <input type="hidden" name="screening_id" value={zinc.screeningId} />
            <button className="button secondary small" type="submit"><RefreshCw size={13} aria-hidden="true" /> Refresh</button>
          </form>
        )}
        {zinc.reportUrl && (
          <a href={zinc.reportUrl} target="_blank" rel="noopener noreferrer">Zinc report <ExternalLink size={12} aria-hidden="true" /></a>
        )}
        <Link href={href}>{zinc.screeningId ? 'Details' : 'Send a check'}</Link>
      </div>
    </div>
  );
}

const icon = { done: Check, todo: CircleAlert, open: Minus, warn: TriangleAlert, off: Check } as const;

function Column({ title, Icon, lines, href, action, zinc }: { title: string; Icon: typeof Check; lines: StartLine[]; href: string; action: string; zinc?: StartZinc }) {
  const left = lines.filter((l) => l.state === 'todo' || l.state === 'open').length;
  return (
    <section className="sf-col" aria-label={title}>
      <h3><Icon size={16} aria-hidden="true" /> {title} <small>{left === 0 ? 'All in place' : `${left} to do`}</small></h3>
      {zinc && <ZincStrip zinc={zinc} href={href} />}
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
  firstName, blockers, hasApplication, checks, training, documents, base, zinc,
}: {
  firstName: string;
  /** From start_blockers(); null when there is no open application to ask about. */
  blockers: string[] | null;
  hasApplication: boolean;
  checks: StartLine[];
  training: StartLine[];
  documents: StartLine[];
  base: string;
  /** HR only, and only when Zinc is connected. */
  zinc?: StartZinc;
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
      {warnings.length > 0 && (
        <p className="sf-warn">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{warnings.map((w) => `${w.label}: ${w.detail.toLowerCase()}`).join('. ')}. This doesn’t stop them starting.</span>
        </p>
      )}
      <div className="sf-cols">
        <Column title="Checks" Icon={ShieldCheck} lines={checks} href={`${base}?tab=checks`} action="Verify or update checks" zinc={zinc} />
        <Column title="Training" Icon={GraduationCap} lines={training} href={`${base}?tab=training`} action="Add training" />
        <Column title="Documents" Icon={FileSignature} lines={documents} href={`${base}?tab=documents`} action="Send or view documents" />
      </div>
    </section>
  );
}

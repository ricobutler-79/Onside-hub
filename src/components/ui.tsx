// Small presentational building blocks shared across pages.
import Link from 'next/link';
import { ArrowLeft, CircleAlert, CircleCheck } from 'lucide-react';
import type { Tone } from '@/lib/labels';

export function PageHeading({
  eyebrow,
  title,
  description,
  tone,
  children,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  tone?: 'neutral';
  children?: React.ReactNode;
}) {
  return (
    <div className={`page-heading${tone ? ` ${tone}` : ''}`}>
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link className="back-link" href={href}>
      <ArrowLeft size={16} aria-hidden="true" />
      {children}
    </Link>
  );
}

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

/** Shows the ?notice= or ?error= message set by backWith() after a form submit. */
export function Flash({ notice, error }: { notice?: string; error?: string }) {
  if (error) {
    // A pop-up over the page, so a refusal (e.g. "already has a shift at that time") can't be missed.
    // Closes with OK and no script: a form with method="dialog" closes its dialog natively.
    return (
      <dialog open className="flash-pop" aria-labelledby="flash-pop-text">
        <div className="flash-pop-card" role="alert">
          <CircleAlert size={22} aria-hidden="true" />
          <p id="flash-pop-text">{error}</p>
          <form method="dialog">
            <button className="button accent small" type="submit" autoFocus>OK</button>
          </form>
        </div>
      </dialog>
    );
  }
  if (notice) {
    return (
      <div className="flash notice" role="status">
        <CircleCheck size={18} aria-hidden="true" />
        <span>{notice}</span>
      </div>
    );
  }
  return null;
}

export function Panel({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** Search params arrive as string | string[]; take the first string. */
export function param(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export type PageProps<P> = {
  params: Promise<P>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

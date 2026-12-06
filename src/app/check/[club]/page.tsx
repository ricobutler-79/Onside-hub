import { notFound } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { PageHeading, Panel, type PageProps } from '@/components/ui';
import { StaffCheckForm } from './check-form';

export const metadata = { title: 'Check an Onside staff member' };

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;

/**
 * Public page for schools. It looks the same for any club name, so the page
 * never reveals which clubs exist; the passcode check happens in the database.
 */
export default async function StaffCheckPage({ params }: PageProps<{ club: string }>) {
  const { club } = await params;
  if (!SLUG.test(club)) notFound();

  return (
    <div className="shell t-brand">
      <a className="skip-link" href="#content">Skip to content</a>
      <header className="header">
        <span className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/onside-coaching-reverse.png" alt="" width={2048} height={884} />
          <span className="brand-lockup">
            <strong>Staff check</strong>
            <span>For schools</span>
          </span>
        </span>
      </header>
      <main id="content" className="main narrow">
        <PageHeading eyebrow="OnsideID" title="Check an Onside staff member"
          description="Confirm that a visitor works for Onside and is cleared to work with children." />
        <Panel title="Check a visitor">
          <StaffCheckForm club={club} />
        </Panel>
        <p className="small muted">
          Every check is recorded. Only the visitor’s name, role, photo and whether they’re cleared are shown.
          Lost your passcode? Call the Onside office.
        </p>
      </main>
      <footer className="footer">
        <strong>ONSIDE COACHING</strong>
        <span>
          <ShieldCheck size={15} aria-hidden="true" />
          Safeguarding checks by Onside Coaching
        </span>
      </footer>
    </div>
  );
}

import Link from 'next/link';
import { ApplicantShell } from '@/components/applicant-shell';
import { OnsideId } from '@/components/onside-id';
import { BackLink, Field, Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { findStaff } from './actions';

export const metadata = { title: 'Check a staff member' };

type StaffId = {
  first_name: string;
  last_name: string;
  club: string;
  dbs_number: string;
  dbs_checked_on: string | null;
  has_photo: boolean;
  expires_at: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function StaffIdPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();

  // Only school contacts can use this page; everyone else is told so.
  const { data: contacts } = await supabase.from('school_contacts').select('id').limit(1);
  const isSchool = (contacts ?? []).length > 0;

  const lookupId = param(query.id);
  let staff: StaffId | null = null;
  if (isSchool && lookupId && UUID.test(lookupId)) {
    const { data } = await supabase.rpc('school_staff_id', { p_lookup: lookupId });
    staff = ((data ?? []) as StaffId[])[0] ?? null;
  }

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Onside portal</BackLink>
      <PageHeading eyebrow="For schools" title="Check a staff member"
        description="Confirm that a member of Onside staff is who they say they are, using their DBS certificate number and surname." />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {!isSchool ? (
        <Panel title="For school contacts only">
          <p className="empty">This page is for our partner schools. If you think you should have access, contact Onside.</p>
        </Panel>
      ) : (
        <>
          {lookupId && !staff && !param(query.error) && (
            <div className="flash error" role="alert"><span>That check has expired. Look the person up again.</span></div>
          )}
          {staff && (
            <Panel title="Onside ID" description="Shown for 15 minutes. Compare the photo and name with the person in front of you.">
              <div className="school-id">
                <OnsideId
                  firstName={staff.first_name}
                  lastName={staff.last_name}
                  club={staff.club}
                  photoSrc={staff.has_photo ? `/apply/staff-id/${lookupId}/photo` : null}
                  dbsNumber={staff.dbs_number}
                  dbsCheckedOn={staff.dbs_checked_on}
                />
                <Link className="button secondary small" href="/apply/staff-id">Check someone else</Link>
              </div>
            </Panel>
          )}
          {!staff && (
            <Panel title="Look someone up" description="Both details must match. Each check is recorded.">
              <form className="form panel-body" action={findStaff}>
                <div className="form-row">
                  <Field label="DBS certificate number" hint="12 digits, from their DBS certificate">
                    <input name="dbs" inputMode="numeric" autoComplete="off" maxLength={40} required />
                  </Field>
                  <Field label="Surname">
                    <input name="surname" autoComplete="off" maxLength={80} required />
                  </Field>
                </div>
                <button className="button accent" type="submit">Check</button>
              </form>
            </Panel>
          )}
        </>
      )}
    </ApplicantShell>
  );
}

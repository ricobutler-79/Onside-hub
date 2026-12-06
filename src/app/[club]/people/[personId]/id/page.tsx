import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { OnsideIdCard } from '@/components/onside-id-card';
import { BackLink, PageHeading, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, isHr, requireMember } from '@/lib/auth';
import type { CheckStatus, CheckType, PersonStatus } from '@/lib/types';

export const metadata = { title: 'Onside ID' };

type Params = { club: string; personId: string };

/**
 * HR's copy of a member of staff's Onside ID: the same card they see in the portal,
 * worked out the same way (cleared = active with ID, right to work and DBS verified,
 * as app.is_cleared()). Marked as an HR copy so it can't pass for the real thing.
 */
export default async function PersonOnsideIdPage({ params }: PageProps<Params>) {
  const { club: slug, personId } = await params;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, ADMIN_ROLES);

  const [personResult, checksResult] = await Promise.all([
    supabase.from('people').select('id, first_name, last_name, job_title, setting, status, photo_path')
      .eq('org_id', club.id).eq('id', personId).maybeSingle(),
    supabase.from('checks').select('type, status, checked_on').eq('person_id', personId)
      .in('type', ['identity', 'right_to_work', 'dbs']),
  ]);
  const person = personResult.data as {
    id: string; first_name: string; last_name: string; job_title: string | null;
    setting: string | null; status: PersonStatus; photo_path: string | null;
  } | null;
  if (!person || person.status === 'applicant') notFound();
  const checks = (checksResult.data ?? []) as { type: CheckType; status: CheckStatus; checked_on: string | null }[];
  const verified = (type: CheckType) => checks.some((c) => c.type === type && c.status === 'verified');
  const base = `/${club.slug}/people/${person.id}`;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={base}>{person.first_name} {person.last_name}</BackLink>
      <PageHeading eyebrow="OnsideID" title={`${person.first_name}’s Onside ID`}
        description={`What ${person.first_name} sees in the Onside portal and shows at a school’s front desk.`} />
      <OnsideIdCard
        hrCopy
        card={{
          firstName: person.first_name,
          lastName: person.last_name,
          jobTitle: person.job_title,
          club: club.name,
          setting: person.setting,
          status: person.status,
          cleared: person.status === 'active' && verified('identity') && verified('right_to_work') && verified('dbs'),
          dbsCheckedOn: checks.find((c) => c.type === 'dbs' && c.status === 'verified')?.checked_on ?? null,
          photoSrc: person.photo_path ? `${base}/photo?v=${person.photo_path.split('/').pop()}` : null,
        }}
      />
      <p className="small muted id-hr-note">
        {person.photo_path ? '' : `No photo yet: add one on ${person.first_name}’s record (Overview → Details). `}
        Schools checking {person.first_name} see the same name, role, photo and cleared status, and the month of the DBS check.
        {isHr(role) ? ' Manage school passcodes in People → School ID checks.' : ''}
      </p>
    </HubShell>
  );
}

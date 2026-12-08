import { HubShell } from '@/components/hub-shell';
import { BackLink, Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { SubmitButton } from '@/components/submit-button';
import { createPerson } from '../actions';
import { PersonFields } from '../person-fields';

export const metadata = { title: 'Add person' };

export default async function NewPersonPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { club, role, email, finance, operations } = await requireMember(slug, ADMIN_ROLES);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={`/${club.slug}/people`}>All people</BackLink>
      <PageHeading
        eyebrow="Your team"
        title="Add a person"
        description="Add a new starter and email them their application form in one step. Their safer-recruitment checks are created automatically."
      />
      <Flash error={param(query.error)} />
      <Panel title="Details">
        <form className="form panel-body" action={createPerson}>
          <input type="hidden" name="club" value={club.slug} />
          <PersonFields />
          <label className="checkbox invite-now">
            <input type="checkbox" name="invite" defaultChecked />
            <span>
              <strong>Email them the application form now</strong>
              <small>Starts their recruitment and sends the Onside invitation to the email above. Untick for someone who already works here.</small>
            </span>
          </label>
          <div className="button-row">
            <SubmitButton className="button accent" pendingText="Adding and sending…">Add person</SubmitButton>
          </div>
        </form>
      </Panel>
    </HubShell>
  );
}

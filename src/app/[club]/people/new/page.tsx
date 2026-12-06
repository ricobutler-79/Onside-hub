import { HubShell } from '@/components/hub-shell';
import { BackLink, Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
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
        eyebrow="Recruitment & People"
        title="Add a person"
        description="Their 12 safer-recruitment checks are created automatically."
      />
      <Flash error={param(query.error)} />
      <Panel title="Details">
        <form className="form panel-body" action={createPerson}>
          <input type="hidden" name="club" value={club.slug} />
          <PersonFields />
          <div className="button-row">
            <button className="button accent" type="submit">
              Add person
            </button>
          </div>
        </form>
      </Panel>
    </HubShell>
  );
}

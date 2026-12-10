import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { roleLabels } from '@/lib/labels';
import type { Role } from '@/lib/types';
import { createClub } from './actions';

export const metadata = { title: 'Choose a club' };

type MembershipRow = { role: Role; organisations: { name: string; slug: string } };

export default async function ChooseClubPage({ searchParams }: PageProps<object>) {
  // Applicants (no club membership) belong in the applicant portal, not here.
  const session = await createClient();
  const { data: claims } = await session.auth.getClaims();
  if (claims?.claims?.sub) {
    const { count: clubs } = await session.from('memberships').select('org_id', { count: 'exact', head: true });
    if (!clubs) {
      const [{ count: forms }, { count: documents }] = await Promise.all([
        session.from('application_forms').select('id', { count: 'exact', head: true }),
        session.from('signature_requests').select('id', { count: 'exact', head: true }),
      ]);
      if (forms || documents) redirect('/apply');
    }
  }

  const { supabase, userId } = await requireUser();
  const { data } = await supabase
    .from('memberships')
    .select('role, organisations ( name, slug )')
    .eq('user_id', userId);
  const memberships = (data ?? []) as unknown as MembershipRow[];

  if (memberships.length === 1 && memberships[0]) redirect(`/${memberships[0].organisations.slug}`);

  // Setting up a club is for existing owners (or the hub's very first club); the database decides.
  let canCreate = false;
  if (memberships.length === 0) {
    const { data: allowed } = await supabase.rpc('can_create_organisation');
    canCreate = allowed === true;
  }

  const query = await searchParams;
  return (
    <Gate>
      <h1>{memberships.length ? 'Choose a club' : canCreate ? 'Set up your club' : 'You’re not part of a club yet'}</h1>
      <Flash error={param(query.error)} />
      {memberships.length > 0 && (
        <ul className="club-list">
          {memberships.map((m) => (
            <li key={m.organisations.slug}>
              <Link className="button secondary" href={`/${m.organisations.slug}`}>
                {m.organisations.name} · {roleLabels[m.role]}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {memberships.length === 0 && !canCreate && (
        <p>If you were expecting an invitation, ask your club owner to send it to this email address.</p>
      )}
      {canCreate && (
        <>
          <p>No club has been set up on this hub yet. Create the first one here.</p>
          <form className="form" action={createClub}>
            <Field label="Club or business name">
              <input name="name" maxLength={120} required />
            </Field>
            <Field label="Web address" hint="Lowercase letters, numbers and dashes, e.g. onside-coaching">
              <input name="slug" pattern="[a-z0-9][a-z0-9\-]{0,38}[a-z0-9]" maxLength={40} required />
            </Field>
            <button className="button primary" type="submit">
              Create club
            </button>
          </form>
        </>
      )}
    </Gate>
  );
}

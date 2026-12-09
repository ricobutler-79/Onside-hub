// "School contacts" on the profit share list: everyone who can sign in to see a school's published
// statements, grouped by school, with one place to add, re-send or remove them.
import Link from 'next/link';
import { Plus, Send, X } from 'lucide-react';
import { Panel } from '@/components/ui';
import type { SchoolContact, Site } from '@/lib/types';

type ContactRow = Pick<SchoolContact, 'id' | 'site_id' | 'name' | 'email'>;
type SiteRow = Pick<Site, 'id' | 'name'>;
type Action = (form: FormData) => void | Promise<void>;

export function SchoolContacts({
  clubSlug, base, sites, partners, contacts, actions,
}: {
  clubSlug: string;
  base: string;
  /** Schools to list: partner schools, plus any other site that already has a contact. */
  sites: SiteRow[];
  /** Schools a new contact can be added to. */
  partners: SiteRow[];
  contacts: ContactRow[];
  actions: { add: Action; remove: Action; send: Action };
}) {
  const forSite = (id: string) => contacts.filter((c) => c.site_id === id);
  return (
    <Panel title="School contacts" description="Who at each school can sign in to see its published statements. Adding someone emails them an invitation.">
      {sites.map((site) => {
        const list = forSite(site.id);
        return (
          <section key={site.id} id={`site-${site.id}`} className="contact-site">
            <h3><Link href={`${base}/${site.id}`}>{site.name}</Link><small>{list.length === 1 ? '1 contact' : `${list.length} contacts`}</small></h3>
            {list.length === 0 ? (
              <p className="muted small contact-none">Nobody yet.</p>
            ) : (
              <ul className="setup-rows">
                {list.map((c) => (
                  <li key={c.id}>
                    <span>{c.name}<small>{c.email}</small></span>
                    <form action={actions.send}>
                      <input type="hidden" name="club" value={clubSlug} />
                      <input type="hidden" name="site_id" value={site.id} />
                      <input type="hidden" name="contact_id" value={c.id} />
                      <input type="hidden" name="view" value="list" />
                      <button className="setup-text" type="submit"><Send size={14} aria-hidden="true" /> Send link</button>
                    </form>
                    <form action={actions.remove}>
                      <input type="hidden" name="club" value={clubSlug} />
                      <input type="hidden" name="site_id" value={site.id} />
                      <input type="hidden" name="contact_id" value={c.id} />
                      <input type="hidden" name="view" value="list" />
                      <button type="submit" aria-label={`Remove ${c.name}`}><X size={16} aria-hidden="true" /></button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {partners.length > 0 && (
        <form className="setup-add cols-contact-site" action={actions.add}>
          <input type="hidden" name="club" value={clubSlug} />
          <input type="hidden" name="view" value="list" />
          <select name="site_id" aria-label="School" defaultValue="" required>
            <option value="" disabled>Choose a school…</option>
            {partners.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input name="name" maxLength={120} placeholder="Name, e.g. Head teacher" aria-label="Name" required />
          <input name="email" type="email" maxLength={254} placeholder="Email" aria-label="Email" required />
          <button className="setup-go" type="submit" aria-label="Add contact"><Plus size={20} aria-hidden="true" /></button>
        </form>
      )}
    </Panel>
  );
}

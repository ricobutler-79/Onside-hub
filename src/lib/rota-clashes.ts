import { matchRotaName, type RotaPerson } from './rota-names.ts';

/**
 * Double-bookings from the imported rota: a name typed on the rota (not yet linked) that is clearly
 * one member of staff, on a shift that overlaps one they already have. Linking skips these, because
 * a person can't be in two places, so HR has to say which one is right.
 */
export type ClashShift = {
  id: string; shift_date: string; starts_at: string; ends_at: string; label: string; site_id: string;
  person_id: string | null; provider: string | null;
};

export type Clash = { person: RotaPerson; named: ClashShift; existing: ClashShift };

const overlaps = (a: ClashShift, b: ClashShift) =>
  a.shift_date === b.shift_date && a.starts_at < b.ends_at && b.starts_at < a.ends_at;

export function findClashes(named: ClashShift[], staffed: ClashShift[], people: RotaPerson[]): Clash[] {
  const clashes: Clash[] = [];
  const who = new Map<string, RotaPerson | null>();
  for (const n of named) {
    if (!n.provider) continue;
    if (!who.has(n.provider)) {
      const m = matchRotaName(n.provider, people);
      who.set(n.provider, 'person' in m ? m.person : null);
    }
    const person = who.get(n.provider);
    if (!person) continue;
    const other = staffed.find((s) => s.person_id === person.id && s.id !== n.id && overlaps(n, s));
    if (other) clashes.push({ person, named: n, existing: other });
  }
  return clashes.sort((a, b) => a.named.shift_date.localeCompare(b.named.shift_date) || a.named.starts_at.localeCompare(b.named.starts_at));
}

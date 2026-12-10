/**
 * Cross-match a name typed on the rota (from the Excel rota, "Rawlings", "Louie Draper", "owen")
 * against the active staff list, so the "To link" tab can suggest who it is, say when several
 * people fit, and say when nobody does (the person has no staff profile yet).
 */
export type RotaPerson = { id: string; first_name: string; last_name: string };

export type NameMatch =
  | { kind: 'exact' | 'surname' | 'first'; person: RotaPerson }
  | { kind: 'several'; people: RotaPerson[] }
  | { kind: 'none' };

/** Lower case, no accents, punctuation or extra spaces: "O’Connor" and "o connor" compare equal. */
export function normaliseName(text: string): string {
  return text
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function matchRotaName(name: string, people: RotaPerson[]): NameMatch {
  const wanted = normaliseName(name);
  if (!wanted) return { kind: 'none' };

  const full = people.filter((p) => normaliseName(`${p.first_name} ${p.last_name}`) === wanted);
  if (full.length === 1) return { kind: 'exact', person: full[0]! };
  if (full.length > 1) return { kind: 'several', people: full };

  const bySurname = people.filter((p) => normaliseName(p.last_name) === wanted);
  const byFirst = people.filter((p) => normaliseName(p.first_name) === wanted);
  const both = [...bySurname, ...byFirst.filter((p) => !bySurname.includes(p))];
  if (both.length === 1) return { kind: bySurname.length ? 'surname' : 'first', person: both[0]! };
  if (both.length > 1) return { kind: 'several', people: both };
  return { kind: 'none' };
}

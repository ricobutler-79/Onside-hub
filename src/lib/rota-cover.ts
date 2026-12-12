// Cover helpers for the rota pop-up: who is free for a shift, and the run of gaps to step through.
// Display only: the database still refuses double-bookings (change_shift / move_shift).

export type CoverShift = {
  id: string; shift_date: string; starts_at: string; ends_at: string;
  site_id: string; person_id: string | null;
};
export type CoverPerson = { id: string; first_name: string; last_name: string };
export type CandidateTag = 'here' | 'working' | 'free';
export type Candidate = { person: CoverPerson; tag: CandidateTag; minutes: number };

const toMinutes = (t: string) => {
  const [h = '0', m = '0'] = t.split(':');
  return Number(h) * 60 + Number(m);
};
const overlaps = (a: CoverShift, b: CoverShift) =>
  a.shift_date === b.shift_date && toMinutes(a.starts_at) < toMinutes(b.ends_at) && toMinutes(b.starts_at) < toMinutes(a.ends_at);

export const candidateLabels: Record<CandidateTag, string> = {
  here: 'Already at this school today',
  working: 'Working elsewhere today',
  free: 'Not working today',
};

/**
 * Staff who could take a shift: nobody already on it, nobody booked at the same time and nobody
 * on approved leave that day. Those already at the same school that day come first, then those
 * working elsewhere that day (fewest hours first), then everyone else, by name.
 */
export function coverCandidates(shift: CoverShift, weekShifts: CoverShift[], people: CoverPerson[], onLeaveShiftIds: Set<string>): Candidate[] {
  const sameDay = weekShifts.filter((s) => s.shift_date === shift.shift_date && s.id !== shift.id && s.person_id);
  const list: Candidate[] = [];
  for (const person of people) {
    if (person.id === shift.person_id) continue;
    const theirs = sameDay.filter((s) => s.person_id === person.id);
    if (theirs.some((s) => onLeaveShiftIds.has(s.id))) continue;
    if (theirs.some((s) => overlaps(s, shift))) continue;
    const minutes = theirs.reduce((n, s) => n + toMinutes(s.ends_at) - toMinutes(s.starts_at), 0);
    const tag: CandidateTag = theirs.some((s) => s.site_id === shift.site_id) ? 'here' : theirs.length ? 'working' : 'free';
    list.push({ person, tag, minutes });
  }
  const rank: Record<CandidateTag, number> = { here: 0, working: 1, free: 2 };
  return list.sort((a, b) => rank[a.tag] - rank[b.tag]
    || (a.tag === 'free' ? 0 : a.minutes - b.minutes)
    || a.person.first_name.localeCompare(b.person.first_name, 'en-GB')
    || a.person.last_name.localeCompare(b.person.last_name, 'en-GB'));
}

/** Gaps in date and time order, with where a given shift sits among them. */
export function gapPosition<T extends { id: string; shift_date: string; starts_at: string }>(gaps: T[], id: string) {
  const sorted = gaps.slice().sort((a, b) => a.shift_date.localeCompare(b.shift_date) || a.starts_at.localeCompare(b.starts_at));
  const index = sorted.findIndex((g) => g.id === id);
  return {
    total: sorted.length,
    sorted,
    index,
    prev: index > 0 ? sorted[index - 1] ?? null : null,
    next: index >= 0 && index < sorted.length - 1 ? sorted[index + 1] ?? null : null,
    first: sorted[0] ?? null,
  };
}

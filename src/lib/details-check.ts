// "Check your details": where each member of staff stands, and who an invitation or reminder
// should go to. Pure, so the rules are tested.

export type DetailsCheck = { invited_at: string | null; invites: number; confirmed_at: string | null };
export type DetailsState = 'confirmed' | 'invited' | 'not_invited' | 'no_email';

export const detailsStateLabels: Record<DetailsState, { label: string; tone: 'good' | 'warn' | 'neutral' | 'bad' }> = {
  confirmed: { label: 'Confirmed', tone: 'good' },
  invited: { label: 'Invited, not confirmed', tone: 'warn' },
  not_invited: { label: 'Not invited yet', tone: 'neutral' },
  no_email: { label: 'No email address', tone: 'bad' },
};

export function detailsState(person: { email: string | null }, check: DetailsCheck | undefined): DetailsState {
  if (check?.confirmed_at) return 'confirmed';
  if (!person.email) return 'no_email';
  return check?.invited_at ? 'invited' : 'not_invited';
}

/** Leave at least this long between emails to the same person. */
export const REMIND_GAP_HOURS = 24;

/** Invited, not confirmed, and not emailed in the last REMIND_GAP_HOURS. */
export function canRemind(check: DetailsCheck | undefined, now: number): boolean {
  if (!check?.invited_at || check.confirmed_at) return false;
  return now - Date.parse(check.invited_at) >= REMIND_GAP_HOURS * 3_600_000;
}

/** The most people one press will email, so the request always finishes in time. */
export const MAX_INVITES_PER_SEND = 100;

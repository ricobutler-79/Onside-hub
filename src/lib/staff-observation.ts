/**
 * Staff observations: ongoing practical observations of people who work for the club, shared with
 * them as a two-way exercise (self-assessment before, the observer's scores, then their reply).
 * The pre-employment scorecard in ./observation.ts is separate and stays HR only.
 *
 * Each standard is scored 1 to 4 or "not seen"; nothing has to be scored. The PE lesson standards
 * follow the DfE Teachers' Standards and the national curriculum for PE; the wraparound ones are Onside's own.
 */
import type { ObservationContext } from './observation.ts';

export type Score = 1 | 2 | 3 | 4 | 'ns';
export type StaffRating = { score?: Score; seen?: string[]; note?: string };
export type StaffRatings = Record<string, StaffRating | undefined>;
export type StaffStandard = { key: string; title: string; look: string; basis?: string; seen: string[] };
export type Overall = 'strong' | 'on_track' | 'support';
export type ObservationStatus = 'planned' | 'shared';

export const SCORES = [1, 2, 3, 4] as const;
export const scoreLabels: Record<Score, string> = { 1: 'Needs support', 2: 'Developing', 3: 'Secure', 4: 'Strong', ns: 'Not seen' };
export const overallLabels: Record<Overall, string> = { strong: 'Strong practice', on_track: 'On track', support: 'Needs support' };
export const contextLabels: Record<ObservationContext, string> = { schools: 'PE lesson in school', wraparound: 'Wraparound session' };

/** What the group is called and the choices offered, by type of session. */
export const groupOptions: Record<ObservationContext, { label: string; options: string[] }> = {
  schools: { label: 'Year group', options: ['Reception', 'Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Year 6', 'Mixed'] },
  wraparound: { label: 'Session', options: ['Breakfast club', 'Kids Club', 'Late Kids Club', 'Holiday club'] },
};
/** National curriculum activity areas, for PE lessons only. */
export const activityOptions = ['Games', 'Gymnastics', 'Dance', 'Athletics', 'Outdoor and adventurous', 'Swimming'];

export const staffStandards: Record<ObservationContext, StaffStandard[]> = {
  schools: [
    { key: 'safety', title: 'Safety and safeguarding', look: 'A safe space and equipment, every child in view, risks dealt with straight away.',
      basis: 'Teachers’ Standard 7 · KCSIE', seen: ['Space and kit checked', 'Headcounts', 'Sees every child', 'Acts on risks'] },
    { key: 'behaviour', title: 'Behaviour management', look: 'In the classroom and in the lesson: clear routines, fair and consistent, in control of the group.',
      basis: 'Teachers’ Standards 1 and 7', seen: ['Calm move from class to hall', 'Clear routines', 'Stop signal works', 'Fair and consistent', 'Quick to refocus'] },
    { key: 'voice', title: 'Voice and presence', look: 'A calm, clear voice that is heard without shouting; confident, warm and well positioned.',
      basis: 'Teachers’ Standard 7', seen: ['Calm voice', 'Heard without shouting', 'Stands where all can see', 'Confident and warm'] },
    { key: 'plan', title: 'Lesson structure and pace', look: 'A clear aim, a warm-up, skills that build, a good pace throughout, and a plenary to finish.',
      basis: 'Teachers’ Standard 4', seen: ['Aim shared', 'Warm-up', 'Skills build up', 'Good pace', 'Cool-down', 'Plenary at the end', 'Q&A on what children achieved'] },
    { key: 'subject', title: 'Subject knowledge and demonstration', look: 'Accurate technique, good demonstrations, content right for the key stage.',
      basis: 'Teachers’ Standard 3 · PE curriculum', seen: ['Accurate technique', 'Clear demonstration', 'Short explanations', 'Fits the key stage'] },
    { key: 'adapt', title: 'Inclusion and adapting', look: 'Easier and harder options, SEND supported, every child involved and challenged.',
      basis: 'Teachers’ Standard 5', seen: ['Easier and harder options', 'SEND supported', 'Everyone involved', 'Kit adapted'] },
    { key: 'active', title: 'Activity, feedback and progress', look: 'Children active for most of the lesson, given feedback as they work and visibly improving.',
      basis: 'Teachers’ Standards 2 and 6 · PE curriculum', seen: ['Active most of the lesson', 'Little queuing', 'Feedback in the moment', 'Skills improve'] },
    { key: 'prof', title: 'Professionalism and school staff', look: 'On time, Onside uniform, clear with the class teacher, conduct right for a school.',
      basis: 'Teachers’ Standard 8 · Part Two', seen: ['On time', 'Onside uniform', 'Spoke to class teacher', 'Suitable language'] },
  ],
  wraparound: [
    { key: 'safety', title: 'Safety and supervision', look: 'Headcounts, ratios, safe sign-in and collection, every child in view.',
      seen: ['Headcounts', 'Ratios met', 'Safe collection', 'Sees every child'] },
    { key: 'welcome', title: 'Welcome and relationships', look: 'Warm, knows names, children feel safe and comfortable.',
      seen: ['Warm welcome', 'Knows names', 'Children settled', 'Listens to children'] },
    { key: 'activities', title: 'Activities and play', look: 'Well set up, varied, right for the ages, children choose and join in.',
      seen: ['Well set up', 'Varied choice', 'Suits the ages', 'Children join in'] },
    { key: 'behaviour', title: 'Behaviour and guidance', look: 'A calm voice, consistent and positive; in control of the group; fallings-out resolved fairly.',
      seen: ['Calm voice', 'Consistent', 'Positive praise', 'Fair with fallings-out'] },
    { key: 'inclusion', title: 'Inclusion and SEND', look: 'Every child included, needs adapted for, notices anyone left out.',
      seen: ['Everyone included', 'Adapts for needs', 'Notices who is left out', 'Knows the children'] },
    { key: 'care', title: 'Food, allergies and hygiene', look: 'Knows the allergies, safe snack routine, handwashing, tidy space.',
      seen: ['Knows allergies', 'Safe snack routine', 'Handwashing', 'Tidy space'] },
    { key: 'team', title: 'Teamwork and parents', look: 'Works well with the team, clear and polite with parents.',
      seen: ['Shares the load', 'Clear handover', 'Polite with parents', 'Passes messages on'] },
    { key: 'prof', title: 'Professionalism', look: 'On time, Onside uniform, phone away, suitable language and conduct.',
      seen: ['On time', 'Onside uniform', 'Phone away', 'Suitable language'] },
  ],
};

export const MAX_STRENGTHS = 3;

export const isContext = (value: unknown): value is ObservationContext => value === 'schools' || value === 'wraparound';

/** The title of a standard from its key, or null when the key isn't one of this session type's. */
export function standardTitle(context: ObservationContext, key: string | null | undefined): string | null {
  return staffStandards[context].find((s) => s.key === key)?.title ?? null;
}

/**
 * The observer's scores from a submitted form: `score.<key>` (1 to 4 or "ns"), `seen.<key>` (any of
 * that standard's own tick boxes) and `note.<key>`. Anything else is dropped; a standard with nothing
 * entered is left out, which reads as not seen.
 */
export function ratingsFromForm(form: FormData, context: ObservationContext): Record<string, StaffRating> {
  const ratings: Record<string, StaffRating> = {};
  for (const standard of staffStandards[context]) {
    const raw = String(form.get(`score.${standard.key}`) ?? '');
    const score: Score | undefined = raw === 'ns' ? 'ns' : SCORES.find((s) => String(s) === raw);
    const seen = standard.seen.filter((item) => form.getAll(`seen.${standard.key}`).includes(item));
    const note = String(form.get(`note.${standard.key}`) ?? '').trim().slice(0, 1000);
    if (score || seen.length || note) ratings[standard.key] = { ...(score ? { score } : {}), seen, note };
  }
  return ratings;
}

/** How many standards got each score; anything left blank counts as not seen. */
export function scoreTally(ratings: StaffRatings | null | undefined, context: ObservationContext) {
  const tally = { 4: 0, 3: 0, 2: 0, 1: 0, ns: 0 };
  for (const standard of staffStandards[context]) {
    const score = ratings?.[standard.key]?.score;
    tally[score === 1 || score === 2 || score === 3 || score === 4 ? score : 'ns'] += 1;
  }
  return tally;
}

/** The average of the scored standards to one decimal place, or null when none was scored. */
export function averageScore(ratings: StaffRatings | null | undefined, context: ObservationContext): number | null {
  const scores = staffStandards[context]
    .map((standard) => ratings?.[standard.key]?.score)
    .filter((score): score is 1 | 2 | 3 | 4 => typeof score === 'number');
  if (!scores.length) return null;
  return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10;
}

/** A member of staff's self-assessment choices, limited to this session type's standards. */
export function cleanSelfAssessment(context: ObservationContext, strengths: string[], improve: string | undefined) {
  const keys = new Set(staffStandards[context].map((s) => s.key));
  const picked = [...new Set(strengths.filter((key) => keys.has(key)))];
  const wanted = improve && keys.has(improve) ? improve : null;
  return { strengths: picked.filter((key) => key !== wanted), improve: wanted, tooMany: picked.length > MAX_STRENGTHS };
}

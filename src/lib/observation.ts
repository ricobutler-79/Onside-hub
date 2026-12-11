/**
 * The practical observation scorecard: simple standards, each rated green, amber or red with a note.
 * Two sets, for a PE lesson in school and for a wraparound session. HR only.
 */
export type ObservationContext = 'schools' | 'wraparound';
export type Rag = 'green' | 'amber' | 'red';
export type Rating = { rag: Rag; note: string };
export type Standard = { key: string; title: string; look: string };

export const observationContexts: Record<ObservationContext, string> = {
  schools: 'PE lesson in school',
  wraparound: 'Wraparound session',
};

export const ragLabels: Record<Rag, string> = { green: 'Green: good', amber: 'Amber: needs support', red: 'Red: concern' };

export const overallLabels = {
  suitable: 'Suitable',
  support: 'Suitable with support',
  not_suitable: 'Not suitable',
} as const;
export type Overall = keyof typeof overallLabels;

export const standards: Record<ObservationContext, Standard[]> = {
  schools: [
    { key: 'safety', title: 'Safety and safeguarding', look: 'Safe space and equipment, sees every child, acts on risks.' },
    { key: 'planning', title: 'Planning and structure', look: 'Clear aim, warm-up, activities that build, a cool-down.' },
    { key: 'instruction', title: 'Instruction and demonstration', look: 'Short, clear explanations; good demonstrations; checks understanding.' },
    { key: 'behaviour', title: 'Behaviour and presence', look: 'Sets expectations, calm control, positive praise, quick to re-focus.' },
    { key: 'inclusion', title: 'Inclusion and adapting', look: 'Adapts for ability and SEND, everyone involved and challenged.' },
    { key: 'engagement', title: 'Activity and engagement', look: 'Children active most of the lesson, little waiting, enjoying it.' },
    { key: 'communication', title: 'Working with school staff', look: 'Friendly and clear with teachers and staff; reports anything of note.' },
    { key: 'professionalism', title: 'Professionalism', look: 'On time, Onside uniform, conduct and language suitable for a school.' },
  ],
  wraparound: [
    { key: 'safety', title: 'Safety and supervision', look: 'Headcounts, ratios, safe sign-in and collection, sees every child.' },
    { key: 'welcome', title: 'Welcome and relationships', look: 'Warm, knows names, children feel safe and comfortable.' },
    { key: 'activities', title: 'Activities and play', look: 'Well set up, varied, suits the ages, children choose and join in.' },
    { key: 'behaviour', title: 'Behaviour and guidance', look: 'Calm, consistent, positive; resolves fallings-out fairly.' },
    { key: 'inclusion', title: 'Inclusion and SEND', look: 'Includes every child, adapts for needs, notices anyone left out.' },
    { key: 'care', title: 'Food, allergies and hygiene', look: 'Knows allergies, safe snack routine, handwashing, tidy space.' },
    { key: 'teamwork', title: 'Teamwork and parents', look: 'Works well with the team, clear and polite with parents.' },
    { key: 'professionalism', title: 'Professionalism', look: 'On time, Onside uniform, phone away, suitable language and conduct.' },
  ],
};

/** Counts of each colour, for the summary line. */
export function ragTally(ratings: Record<string, Rating | undefined>, context: ObservationContext) {
  const tally = { green: 0, amber: 0, red: 0, unrated: 0 };
  for (const s of standards[context]) {
    const r = ratings[s.key]?.rag;
    if (r) tally[r] += 1; else tally.unrated += 1;
  }
  return tally;
}

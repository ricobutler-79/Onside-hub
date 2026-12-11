// The new starter journey HR works through, in five stages: application, interview, vetting,
// training, contract. It only decides what the recruitment pages show. Who may start is still
// decided in the database (app.start_check() and app.start_training_missing()), never here.
// The older 30-step list is still stored on every application; it is simply no longer shown.

export const HIRE_STAGES = [
  { key: 'application', label: 'Application' },
  { key: 'interview', label: 'Interview' },
  { key: 'vetting', label: 'Vetting' },
  { key: 'training', label: 'Training' },
  { key: 'contract', label: 'Contract' },
] as const;

export type HireStageKey = (typeof HIRE_STAGES)[number]['key'];
export type HireLine = { key: string; label: string; done: boolean };
export type HireStage = { key: HireStageKey; label: string; lines: HireLine[]; done: number; total: number; complete: boolean };

type TaskLike = { key: string; status: string };
type CheckLike = { type: string; status: string };

/** The three checks HR ticks off one by one. The barred list comes back with an enhanced DBS. */
export const VETTING_CHECKS = [
  { type: 'identity', label: 'Identity' },
  { type: 'right_to_work', label: 'Right to work' },
  { type: 'dbs', label: 'DBS' },
] as const;

const taskDone = (tasks: TaskLike[], key: string) =>
  tasks.some((t) => t.key === key && (t.status === 'done' || t.status === 'not_applicable'));

/**
 * Where an applicant is on the five stages.
 * `blockers` is the list from the database function start_blockers(); training lines there start "Training:".
 */
export function hireStages(input: {
  tasks: TaskLike[];
  checks: CheckLike[];
  blockers: string[];
  contractSigned: boolean;
  /** Verified references against the number the club asks for. They verify themselves when the referee replies. */
  references?: { verified: number; required: number };
}): { stages: HireStage[]; current: HireStageKey | null } {
  const { tasks, checks, blockers } = input;
  const trainingMissing = (pattern: RegExp) => blockers.some((b) => /^Training:/i.test(b) && pattern.test(b));
  const lines: Record<HireStageKey, HireLine[]> = {
    application: [
      { key: 'application_received', label: 'Application reviewed', done: taskDone(tasks, 'application_received') },
      {
        key: 'references_requested',
        label: 'References verified',
        // Read from the references themselves; the old step still counts where it was ticked by hand.
        done: taskDone(tasks, 'references_requested')
          || Boolean(input.references && input.references.verified >= input.references.required),
      },
    ],
    interview: [
      { key: 'interview_one', label: 'Interview', done: taskDone(tasks, 'interview_one') },
    ],
    vetting: VETTING_CHECKS.map((c) => ({
      key: c.type,
      label: c.label,
      done: checks.some((k) => k.type === c.type && k.status === 'verified'),
    })),
    training: [
      { key: 'kcsie', label: 'KCSIE', done: !trainingMissing(/kcsie/i) },
      { key: 'allergies', label: 'Allergies and anaphylaxis', done: !trainingMissing(/allerg/i) },
    ],
    contract: [
      { key: 'contract', label: 'Employment contract signed', done: input.contractSigned || taskDone(tasks, 'contract_complete') },
    ],
  };
  const stages = HIRE_STAGES.map((s) => {
    const mine = lines[s.key];
    const done = mine.filter((l) => l.done).length;
    return { key: s.key, label: s.label, lines: mine, done, total: mine.length, complete: done === mine.length };
  });
  return { stages, current: stages.find((s) => !s.complete)?.key ?? null };
}

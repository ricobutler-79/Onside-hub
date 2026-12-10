// The stored recruitment steps still shown on the recruitment pages. Every application keeps the
// full 30-step list in the database, but the journey is now five stages (src/lib/hire-stages.ts) and
// only these steps are ticked by hand; vetting, training and the contract are read from the checks,
// certificates and signed documents themselves.
// Nothing here affects clearance to start: that is decided by app.start_check() in the database.
export const CORE_STEP_KEYS: ReadonlySet<string> = new Set([
  'application_received',
  'references_requested',
  'interview_one',
  'contract_complete',
]);

export const isCoreStep = (task: { key: string }) => CORE_STEP_KEYS.has(task.key);

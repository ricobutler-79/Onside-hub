// The short list of recruitment steps shown by default. Every application still has the
// full 30-step list in the database; the others sit under "Optional steps" on the page.
// Nothing here affects clearance to start: that is decided by app.start_check() in the database.
export const CORE_STEP_KEYS: ReadonlySet<string> = new Set([
  'application_received',
  'references_requested',
  'interview_one',
  'safeguarding_declaration',
  'conditional_offer',
  'dbs_application',
  'vetting_review',
  'contract_complete',
  'kcsie_training',
  'allergy_training',
  'starter_meeting',
  'central_record',
]);

export const isCoreStep = (task: { key: string }) => CORE_STEP_KEYS.has(task.key);

// The contract-stage documents on a candidate's application page: the employment contract and,
// only if a course is being funded, the Training Agreement. (The starter policies are handled in
// starter-policies.ts.) Pure, so the wording of each state is tested.
import { isTrainingAgreement } from './starter-documents.ts';

export type DocState = 'missing' | 'ready' | 'sent' | 'countersign' | 'signed' | 'optional';

export type DocLine = { name: string; state: DocState; href: string };

type Template = { id: string; title: string; is_active: boolean };
type Request = { id: string; title: string; status: string };
type Where = { person: string; documents: string; request: (id: string) => string };

const isContract = (title: string) => /contract/i.test(title) && !isTrainingAgreement(title);

/** The state of one document for one person, from the requests already sent to them. */
function stateOf(requests: Request[], templates: Template[], emptyState: DocState): { state: DocState; request?: Request } {
  const signed = requests.find((r) => r.status === 'completed');
  if (signed) return { state: 'signed', request: signed };
  const waitingHr = requests.find((r) => r.status === 'awaiting_employer');
  if (waitingHr) return { state: 'countersign', request: waitingHr };
  const waiting = requests.find((r) => r.status === 'awaiting_employee');
  if (waiting) return { state: 'sent', request: waiting };
  return { state: templates.length > 0 ? emptyState : 'missing' };
}

function hrefFor(s: { state: DocState; request?: Request }, templates: Template[], where: Where): string {
  if (s.request) return where.request(s.request.id);
  if (s.state === 'missing') return where.documents;
  // One template: go straight to its send form. Several: let HR choose which.
  return templates.length === 1 ? `${where.person}?tab=documents&send=${templates[0]!.id}#agreements` : `${where.person}?tab=documents#agreements`;
}

export function employmentContractLine(templates: Template[], requests: Request[], where: Where): DocLine {
  const mine = templates.filter((t) => t.is_active && isContract(t.title));
  const s = stateOf(requests.filter((r) => isContract(r.title)), mine, 'ready');
  return { name: 'Employment contract', state: s.state, href: hrefFor(s, mine, where) };
}

/** Null when there's no Training Agreement to offer and none has been sent. */
export function trainingAgreementLine(templates: Template[], requests: Request[], where: Where): DocLine | null {
  const mine = templates.filter((t) => t.is_active && isTrainingAgreement(t.title));
  const sent = requests.filter((r) => isTrainingAgreement(r.title));
  if (mine.length === 0 && sent.length === 0) return null;
  const s = stateOf(sent, mine, 'optional');
  return { name: 'Training Agreement', state: s.state, href: hrefFor(s, mine, where) };
}

export const docStateLabels: Record<DocState, string> = {
  missing: 'Awaiting document',
  ready: 'Ready to send',
  sent: 'Waiting for signature',
  countersign: 'Needs HR countersignature',
  signed: 'Signed',
  optional: 'Only if a course is funded',
};

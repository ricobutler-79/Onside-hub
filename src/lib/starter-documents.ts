// Onside's other starter documents, digitised from the Word files HR already uses. HR loads them
// once on the Contracts & policies page, then edits them as new versions. They sit beside the two
// employment contracts in starter-templates.ts. Have any change to the wording checked by your
// employment adviser.
import { handbookText } from './handbook-text.ts';
import { starterContracts, type StarterTemplate } from './starter-templates.ts';

export type StarterDocument = StarterTemplate & { kind: 'contract' | 'policy' };

const trainingAgreement = `This agreement records the training supported by the Company and the circumstances in which you agree to repay eligible costs. It is completed and signed before the Company incurs costs that you may be required to repay.

# Training details

Employee: {{name}}

Course or qualification: {{course}}

Training provider: {{provider}}

Start date: {{trainingStart}}

Expected completion date: {{trainingEnd}}

Maximum recoverable cost: £{{maxCost}}

Cost breakdown: {{costBreakdown}}

Training time and pay: {{trainingTime}}

The actual completion date is confirmed in writing once the training has finished.

# Support and completion

In return for the training support, you agree to remain employed by the Company for one year after completing the training. This does not prevent you giving notice to leave; the repayment provisions below may apply.

We will confirm the actual completion date and the end of the one-year period in writing. Your Manager may arrange meetings to discuss your progress.

# Recoverable costs

Any repayment is limited to the eligible costs actually incurred by the Company for this training, less grants, funding, refunds or other recoveries, and must not exceed the maximum agreed above. We will provide an itemised calculation. No cost may be recovered twice.

Costs that cannot lawfully be passed to you, including prohibited apprenticeship or funded-training costs, are excluded. There is no automatic recovery of ordinary wages, internal management time or statutory training costs unless expressly identified above and lawful.

# Leaving after completion

If your employment ends for any reason, including dismissal, within one year after completing the training, you agree to repay the following proportion of the recoverable costs, subject to applicable law and the exceptions below.

- Employment ends less than 3 months after completion: repay 100%
- 3 months but less than 6 months: repay 75%
- 6 months but less than 9 months: repay 50%
- 9 months but less than 12 months: repay 25%
- 12 months or more: repay nothing

# Leaving before or during training

If your employment ends before the training begins or while it is taking place, for any reason including dismissal, you agree to repay 100% of the recoverable costs already incurred. This does not include costs avoided or refunded following cancellation.

# Attendance and progress

You must attend the required sessions and examinations, complete coursework and make satisfactory progress.

If you do not take required examinations, do not make satisfactory progress or discontinue the course, the Company may withdraw funding and seek repayment of eligible costs, subject to this agreement and applicable law.

Before deciding, your Manager will discuss the circumstances with you, including illness, disability, course cancellation and other exceptional circumstances. Any waiver or different repayment arrangement will be confirmed in writing. An unsuccessful examination result alone does not automatically establish misconduct.

# Deductions and repayment

You authorise the Company, as an express term of your employment contract, to make lawful deductions for sums properly due under this agreement from salary or final pay. Deductions must comply with minimum-wage legislation and any other applicable limits. A deduction for mandatory training must not reduce pay below the applicable minimum wage.

If final pay is insufficient, you agree to pay the lawful outstanding balance within 30 days after employment ends, or under a repayment schedule agreed in writing. We will provide the calculation and discuss any dispute before seeking recovery. The Company may pursue lawful recovery of an unpaid debt.

Nothing in this agreement permits an unlawful penalty, an unlawful deduction or a recovery prohibited by funding rules. Statutory rights are unaffected.

# Agreement

I have read and understood the training details, maximum cost and repayment arrangements above and agree to them.`;

const covenantGuidance = `These guidelines explain why the Restrictive Covenant Agreement forms part of your contract and how it is intended to work. Please read them alongside the agreement. The agreement contains the actual restrictions; this guidance does not replace or amend them.

# Protecting client relationships

As we work with more schools and organisations, clear boundaries help protect our relationships, our team and the stability of the work we all rely on.

Schools naturally want to employ good coaches directly, which reflects well on the individuals involved. The agreement places a six-month restriction on employment or engagement by client schools and other clients meeting its definition of Restricted Client. This includes a requirement that you had material dealings with them during the six months before leaving.

The agreement also restricts providing, offering or seeking to provide competing services to those clients and certain prospective clients for six months. A prospective client must meet the specific definition in the agreement; it does not mean every school we might hope to work with.

These are not restrictions on all schools or all future roles. Early, open discussion allows us to consider proposed moves and how to protect the relationships and work involved.

# Protecting the team

If someone leaves and actively encourages others to go with them, it can create uncertainty for colleagues who wish to stay and put hours and roles at risk. The non-poaching provision protects against that disruption. It applies during employment and for six months afterwards, as described in the agreement.

# Keeping the business sustainable

Our service depends on schools and organisations buying a supported service from Onside. Sustainable client relationships allow us to provide jobs, progression and investment in training and development.

The agreement also includes a separate three-month restriction on directly competing roles after employment ends, unless the Company gives written consent. Please read that clause as well as the client restrictions. Its scope is the Restricted Business defined in the agreement.

Confidential information, Company materials, intellectual property and work accounts also need to remain protected. These provisions do not prevent protected disclosures, reporting concerns or obtaining legal advice.

# Moving on openly and professionally

We have supported many staff across the Onside network to move on with our best wishes where matters have been handled openly and professionally. We want conversations to happen early so that transitions can be considered without unnecessary damage to the business or the people who rely on it.

Talking to us does not automatically waive a restriction. Any consent or agreed exception should be confirmed in writing before commitments are made.

If you would like to talk through any part of the agreement, please speak to a Director. You should understand the arrangements before signing and may seek independent advice.`;

/** Every document HR can load in one go: the two contracts, the training agreement and two policies. */
export const starterDocuments: StarterDocument[] = [
  ...starterContracts.map((t): StarterDocument => ({ ...t, kind: 'contract' })),
  { kind: 'contract', title: 'Training Agreement', requiresCountersign: true, body: trainingAgreement },
  { kind: 'policy', title: 'Restrictive Covenant Guidance', requiresCountersign: false, body: covenantGuidance },
  { kind: 'policy', title: 'Employee Handbook', requiresCountersign: false, body: handbookText },
];

const plain = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The starter documents HR hasn't added yet, matched by title (ignoring case and punctuation). */
export function missingStarterDocuments(existingTitles: string[]): StarterDocument[] {
  const have = new Set(existingTitles.map(plain));
  return starterDocuments.filter((d) => !have.has(plain(d.title)));
}

/** A Training Agreement is signed like a contract but is not the employment contract itself. */
export const isTrainingAgreement = (title: string) => /^training agreement/i.test(title.trim());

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

const restrictiveCovenant = `Employee: {{name}}

Date: {{today}}

This agreement is between the Company and the Employee named above and forms part of the Employee's contract of employment. It protects client relationships, team stability and the sustainability of the business. The accompanying guidance explains its purpose but does not replace or amend its terms.

# Definitions

Restricted Business means any coaching, sports or related activity carried on by the Company during the six months immediately before employment ends and in which the Employee was directly involved.

Relevant Period means the six months immediately before employment ends.

Restricted Client means a school, organisation or other client that was a client of the Company during the Relevant Period and with whom the Employee had material dealings in that period.

Prospective Client means a school or organisation in active discussions with the Company about its services when employment ends and with whom the Employee had material dealings during the Relevant Period.

# Client relationships

For six months after employment ends, the Employee must not directly or indirectly provide, offer or seek to provide Restricted Business to a Restricted Client or Prospective Client.

This clause does not restrict work for other schools or organisations that fall outside those definitions. Any separate restriction in this agreement must also be considered.

# Confidential information

During and after employment, the Employee must not use or disclose confidential information belonging to the Company or its clients, except to perform their role or where disclosure is permitted or required by law.

This includes non-public client information, contacts, service requirements, prices, schedules and operational arrangements. The Employee must take reasonable care to protect this information and return Company materials when requested or when employment ends.

Nothing in this agreement prevents a protected disclosure, reporting concerns to a regulator or the police, cooperating with a lawful investigation, exercising statutory rights or obtaining confidential legal advice.

# Company materials and copyright

Materials created or obtained in the course of employment that relate to Company business remain Company property, subject to applicable law. Written, digital and electronic materials must be returned when requested or when employment ends.

# Protecting the team

During employment and for six months after employment ends, the Employee must not encourage or attempt to encourage any other Company employee, coach or teacher with whom they had material contact to leave the Company.

# Employment by clients

For six months after employment ends, the Employee must not be employed or engaged by a Restricted Client. This restriction applies only to clients meeting the definition above, including its material-dealings requirement.

# Non competition

During employment and for three months after employment ends, the Employee must not work in a role that directly competes with the Restricted Business without the Company's written consent.

After employment ends, the Employee must not represent themselves as associated with the Company in a way that could reasonably cause confusion or harm its reputation.

# Intellectual property

Intellectual property created or developed by the Employee in the course of employment that relates to Company business belongs to the Company, subject to applicable law. The Employee will provide reasonable assistance, at the Company's expense, to protect and use it where required.

# Social media and online accounts

Work-related content, contacts and materials created as part of the Employee's role on authorised work accounts remain Company property. Purely personal accounts that are not used for Company business are excluded. The Employee will reasonably assist with transferring access to work accounts when employment ends.

# Fairness and severability

Each restriction is intended to operate independently. If any provision is unenforceable, it may be severed only to the extent the law permits, without affecting the remaining provisions. This clause does not require a court to rewrite an unreasonable restriction.

# Acceptance

I have read and understood this agreement and the accompanying guidance, and I agree to be bound by it. The Company countersigns for itself.`;

/** Every document HR can load in one go: the two contracts, the training agreement and three policies. */
export const starterDocuments: StarterDocument[] = [
  ...starterContracts.map((t): StarterDocument => ({ ...t, kind: 'contract' })),
  { kind: 'contract', title: 'Training Agreement', requiresCountersign: true, body: trainingAgreement },
  { kind: 'policy', title: 'Restrictive Covenant', requiresCountersign: true, body: restrictiveCovenant },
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

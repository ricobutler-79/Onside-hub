// Domain types. These mirror the database enums and tables in
// supabase/migrations. Once you run `npm run db:types`, you can switch the
// Supabase client to the generated `Database` type for full end-to-end typing.

export type Role = 'owner' | 'hr_manager' | 'recruiter' | 'staff';
export type PersonStatus = 'applicant' | 'active' | 'left';
export type WorkArea = 'school_coaching' | 'wraparound' | 'non_teaching';
export type CheckType =
  | 'scope'
  | 'identity'
  | 'right_to_work'
  | 'dbs'
  | 'barred_list'
  | 'prohibition'
  | 'references'
  | 'employment_history'
  | 'qualifications'
  | 'overseas'
  | 'disqualification'
  | 'safeguarding_training'
  | 'first_aid';
export type CheckStatus = 'pending' | 'requested' | 'verified' | 'needs_action' | 'not_required';
export type Stage =
  | 'enquiry'
  | 'shortlisting'
  | 'references'
  | 'interview_one'
  | 'pre_practical'
  | 'practical'
  | 'conditional_offer'
  | 'vetting'
  | 'contract'
  | 'starter_meeting'
  | 'admin_setup'
  | 'probation';
export type Outcome = 'active' | 'on_hold' | 'hired' | 'rejected' | 'withdrawn';
export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'not_applicable';
export type TaskResult = 'pending' | 'pass' | 'hold' | 'decline';
export type ReferenceStatus = 'draft' | 'sent' | 'received' | 'verified' | 'concern';
export type DocumentKind =
  | 'cv'
  | 'identity'
  | 'right_to_work'
  | 'dbs'
  | 'qualification'
  | 'reference'
  | 'contract'
  | 'training'
  | 'screening_report'
  | 'other';

export type Club = { id: string; name: string; slug: string; required_references: number };

export type Person = {
  id: string;
  org_id: string;
  first_name: string;
  last_name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  status: PersonStatus;
  work_area: WorkArea | null;
  setting: string | null;
  start_date: string | null;
  /** OnsideID photo in the private staff-photos bucket. */
  photo_path: string | null;
};

/** HR-only personal details (row level security hides them from everyone else). */
export type PersonDetails = {
  person_id: string;
  date_of_birth: string | null;
  home_address: string | null;
  emergency_contact: string | null;
  contract_type: string | null;
  working_pattern: string | null;
};

export type Qualification = {
  id: string;
  person_id: string;
  category: string | null;
  title: string;
  level: string | null;
  provider: string | null;
  completed_on: string | null;
  expires_on: string | null;
  no_expiry: boolean;
  reference: string | null;
};

/** A passport training item HR has marked not required for one person. */
export type PassportExemption = { id: string; person_id: string; item: string; reason: string; created_at: string };

export type Check = {
  id: string;
  person_id: string;
  type: CheckType;
  status: CheckStatus;
  checked_on: string | null;
  method: string | null;
  reference: string | null;
  review_on: string | null;
  notes: string | null;
  verified_at: string | null;
};

export type Vacancy = {
  id: string;
  title: string;
  work_area: WorkArea;
  setting: string | null;
  is_open: boolean;
};

export type Application = {
  id: string;
  person_id: string;
  vacancy_id: string | null;
  stage: Stage;
  outcome: Outcome;
  start_approved_at: string | null;
  approval_revoked_reason: string | null;
  created_at: string;
};

export type Task = {
  id: string;
  key: string;
  position: number;
  title: string;
  stage: Stage;
  queue: string;
  required_before_start: boolean;
  waivable: boolean;
  decision: boolean;
  status: TaskStatus;
  result: TaskResult;
  due_on: string | null;
  note: string | null;
  completed_at: string | null;
};

export type RefereeRequest = {
  id: string;
  referee_name: string;
  referee_email: string;
  referee_org: string | null;
  relationship: string | null;
  status: ReferenceStatus;
  sent_at: string | null;
  token_expires_at: string | null;
  response: Record<string, string> | null;
  received_at: string | null;
  review_notes: string | null;
};

export type DocumentRecord = {
  id: string;
  person_id: string;
  kind: DocumentKind;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_at: string;
  /** Sent by the applicant from their portal; HR accepts it or sends it back. */
  from_applicant: boolean;
  review_status: 'waiting' | 'accepted' | 'returned' | null;
  review_note: string | null;
};

/** One row of the central_record database view. */
export type CentralRecordRow = {
  person_id: string;
  first_name: string;
  last_name: string;
  status: PersonStatus;
  setting: string | null;
  start_date: string | null;
  identity_status: CheckStatus;
  identity_checked_on: string | null;
  right_to_work_status: CheckStatus;
  right_to_work_checked_on: string | null;
  dbs_status: CheckStatus;
  dbs_checked_on: string | null;
  dbs_certificate: string | null;
  barred_list_status: CheckStatus;
  barred_list_checked_on: string | null;
  overseas_status: CheckStatus;
  qualifications_status: CheckStatus;
  disqualification_status: CheckStatus;
  safeguarding_training_on: string | null;
  first_aid_on: string | null;
  next_review_on: string | null;
  job_title: string | null;
  date_of_birth: string | null;
  home_address: string | null;
  identity_evidence: string | null;
  identity_checked_by: string | null;
  right_to_work_evidence: string | null;
  right_to_work_checked_by: string | null;
  dbs_evidence: string | null;
  dbs_checked_by: string | null;
  barred_list_checked_by: string | null;
  prohibition_status: CheckStatus;
  prohibition_checked_on: string | null;
  prohibition_checked_by: string | null;
  overseas_checked_on: string | null;
  overseas_evidence: string | null;
  qualifications_checked_on: string | null;
  qualifications_evidence: string | null;
  references_status: CheckStatus;
  references_checked_on: string | null;
  disqualification_checked_on: string | null;
  work_area: WorkArea | null;
};

export type TemplateKind = 'contract' | 'policy';
export type SignatureStatus = 'awaiting_employee' | 'awaiting_employer' | 'completed' | 'declined' | 'voided';

export type DocumentTemplate = {
  id: string;
  family_id: string;
  version: number;
  kind: TemplateKind;
  title: string;
  body: string | null;
  file_path: string | null;
  requires_countersign: boolean;
  is_active: boolean;
  created_at: string;
};

export type SignatureRequest = {
  id: string;
  person_id: string;
  application_id: string | null;
  kind: TemplateKind;
  title: string;
  version: number;
  legal_entity: string;
  body: string | null;
  file_path: string | null;
  document_sha256: string;
  requires_countersign: boolean;
  employee_intent: string;
  employer_intent: string | null;
  status: SignatureStatus;
  sent_at: string;
  employee_name: string | null;
  employee_signed_at: string | null;
  employee_ip: string | null;
  employee_user_agent: string | null;
  employer_name: string | null;
  employer_signed_at: string | null;
  closed_reason: string | null;
  closed_at: string | null;
};

export type LeaveStatus = 'pending' | 'approved' | 'declined' | 'withdrawn' | 'cancelled';

export type LeaveYear = { id: string; starts_on: string; ends_on: string; full_time_days: number; full_time_week: number };
export type DateRange = { id: string; starts_on: string; ends_on: string; label: string; charged?: boolean };

export type LeaveBalance = {
  staff_year_id: string;
  person_id: string;
  leave_year_id: string;
  starts_on: string;
  ends_on: string;
  working_days: number[];
  term_time_only: boolean;
  allowance_days: number;
  carried_over: number;
  closure_days: number;
  approved_days: number;
  pending_days: number;
  remaining_days: number;
};

export type LeaveRequest = {
  id: string;
  person_id: string;
  staff_year_id: string;
  starts_on: string;
  ends_on: string;
  days: number;
  reason: string | null;
  outside_school_holidays: boolean;
  status: LeaveStatus;
  cancel_requested: boolean;
  requested_at: string;
  decided_at: string | null;
  decision_note: string | null;
};

export type Franchise = { id: string; name: string; is_active: boolean; contact_email: string | null };
export type FranchiseRate = { id: string; franchise_id: string; from_month: string; rate_percent: number };
/** A setting's own MSF rate from a month; null rate_percent = back on the franchise rate. */
export type SettingRate = { id: string; setting_id: string; from_month: string; rate_percent: number | null };
export type FranchiseSetting = {
  id: string;
  franchise_id: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  msf_exempt: boolean;
  exempt_reason: string | null;
  is_active: boolean;
};

/** One row of the msf_lines view: a setting's imported month and its fee. */
export type MsfLine = {
  sales_month_id: string;
  month: string;
  imported_at: string;
  setting_id: string;
  setting_name: string;
  msf_exempt: boolean;
  exempt_reason: string | null;
  franchise_id: string;
  franchise_name: string;
  rate_percent: number | null;
  sales_pence: number;
  order_count: number;
  refund_pence: number;
  refund_count: number;
  excluded_count: number;
  through: string | null;
  fee_pence: number | null;
  rate_source: 'setting' | 'franchise';
  /** 'ledger': one-export month, sales = payments in minus refunds (net income). */
  basis: 'orders' | 'ledger';
};

export type SalesLineRow = {
  id: string;
  kind: 'order' | 'refund';
  entry_id: number | null;
  order_no: number;
  reference: string;
  customer: string;
  payment_method: string;
  occurred_on: string;
  amount_pence: number;
  excluded: boolean;
  excluded_reason: string | null;
};

export type SiteKind = 'wraparound' | 'school_coaching' | 'holiday_club' | 'other';
export type Site = {
  id: string;
  name: string;
  kind: SiteKind;
  capacity_alerts: boolean;
  alerts_note: string | null;
  is_active: boolean;
  /** Who at the school is emailed when the staff on a session change (set by HR or the owner). */
  staff_contact_name: string | null;
  staff_contact_email: string | null;
};

/** One row of the weekly_report_totals view. */
export type WeeklyTotals = {
  id: string;
  site_id: string;
  site_name: string;
  week_start: string;
  capacity_alerts: boolean;
  bookings: number;
  capacity: number;
  booked_with_capacity: number;
  full_sessions: number;
  gross_pence: number;
};

// ------------------------------------------------------------ profit share --
export type ProfitMonthStatus = 'draft' | 'ready' | 'published';

export type ProfitAgreement = {
  id: string;
  site_id: string;
  starts_month: string;
  income_basis: 'received' | 'earned';
  amount_basis: 'vat_included' | 'vat_excluded' | 'not_applicable';
  loss_rule: 'zero_school_share' | 'share_loss';
  cost_visibility: 'category' | 'itemised';
  agreement_note: string;
  /** The school's contacts may review unpublished months (clearly marked as drafts). */
  share_drafts: boolean;
};

export type ProfitRate = { id: string; site_id: string; from_month: string; school_share_bps: number };

/** profit_month_totals: a month with its figures worked out by the database. */
export type ProfitMonthTotals = {
  id: string;
  site_id: string;
  site_name: string;
  month: string;
  status: ProfitMonthStatus;
  school_share_bps: number | null;
  income_pence: number;
  cost_pence: number;
  profit_pence: number;
  share_base_pence: number;
  school_share_pence: number;
  income_lines: number;
  cost_lines: number;
};

export type ProfitLine = {
  id: string;
  kind: 'income' | 'cost';
  line_date: string | null;
  category: string;
  description: string;
  amount_pence: number;
  recurring: boolean;
  /** Set on lines the hub makes: weekly sales and standing costs. They can't be edited by hand. */
  week_start?: string | null;
  standing_id?: string | null;
};

export type ProfitStandingCost = {
  id: string;
  label: string;
  category: string;
  basis: 'fixed' | 'percent_of_staffing' | 'percent_of_profit';
  amount_pence: number | null;
  rate_bps: number | null;
  from_month: string;
};

export type ProfitStatementRow = {
  id: string;
  site_id: string;
  month_id: string;
  month: string;
  version: number;
  school_share_pence: number;
  amendment_reason: string | null;
  published_at: string;
  superseded_at: string | null;
  withdrawn_at: string | null;
  withdrawn_reason: string | null;
};

export type SchoolContact = { id: string; site_id: string; name: string; email: string; user_id: string | null };

// ------------------------------------------------------------ rota/payroll --
export type SessionRuns = 'term_time' | 'holidays' | 'every_week';

export type SessionTemplate = {
  id: string;
  site_id: string;
  name: string;
  weekday: number;
  starts_at: string;
  ends_at: string;
  staff_needed: number;
  runs: SessionRuns;
  is_active: boolean;
};

export type Shift = {
  id: string;
  site_id: string;
  template_id: string | null;
  shift_date: string;
  starts_at: string;
  ends_at: string;
  label: string;
  person_id: string | null;
  break_minutes: number;
  status: 'planned' | 'cancelled';
  note: string | null;
  /** Not published yet: staff can't see it and payroll ignores it. */
  is_draft?: boolean;
  /** A name that isn't a staff record: an outside provider, or a rota name still to be matched. Never needs cover, never paid. */
  provider?: string | null;
  /** True once someone has said the name is an outside provider; false while it is still to be matched. */
  provider_confirmed?: boolean;
};

export type PayrollLineRow = {
  shift_id: string;
  site_id: string;
  site_name: string;
  shift_date: string;
  period: string;
  starts_at: string;
  ends_at: string;
  label: string;
  person_id: string;
  person_name: string;
  scheduled_minutes: number;
  scheduled_break: number;
  basis: 'hourly' | 'salary' | null;
  hourly_pence: number | null;
  scheduled_pence: number | null;
  decision: 'confirmed' | 'excluded' | null;
  worked_minutes: number | null;
  break_minutes: number | null;
  amount_pence: number | null;
  reason: string | null;
};

export type HolidayPayMethod = 'rolled_up' | 'termly' | 'none';

/** Holiday pay per person and the pay period it is paid in (holiday_pay_lines view). */
export type HolidayPayLine = {
  org_id: string;
  person_id: string;
  person_name: string;
  period: string;
  method: HolidayPayMethod;
  rate_bp: number;
  from_period: string;
  to_period: string;
  shift_count: number;
  earnings_pence: number;
  holiday_pence: number;
};

export type PayRate = {
  id: string;
  person_id: string;
  from_date: string;
  basis: 'hourly' | 'salary';
  hourly_pence: number | null;
  reason: string | null;
};

// «جذب و استخدام», phase 2.3: the hiring plan of a grade-1 post (F-HR-011), the minutes of the HR
// committees, and the recruitment tracker that replaces the F-HR-024 workbook. Shared by the server,
// which enforces every rule, and the pages, which only show what the server allows.

import type { ResumeGrade } from './candidates.js';
import type { Verdict } from './candidates.js';

/** The official form the plan is the electronic copy of; kept on every plan for quality audits. */
export const PLAN_FORM = { code: 'F-HR-011', revision: '01', title: 'فرم طرح‌ریزی و کنترل مسیر جذب' } as const;

/** «شیوهٔ دریافت رزومه‌ها» of the form, with the portal's personal link added. */
export type ResumeChannel = 'fax' | 'email' | 'site' | 'portal' | 'other';
export const RESUME_CHANNELS: { id: ResumeChannel; label: string }[] = [
  { id: 'fax', label: 'فکس' },
  { id: 'email', label: 'ایمیل' },
  { id: 'site', label: 'سایت' },
  { id: 'portal', label: 'لینک پرتال' },
  { id: 'other', label: 'سایر' },
];

/** The criteria the resumes are graded on (stage 5 of the form), each with its weight A–E. */
export type CriterionId = 'field' | 'degree' | 'courses' | 'age' | 'experience' | 'university' | 'distance';
export const CRITERIA: { id: CriterionId; label: string }[] = [
  { id: 'field', label: 'رشتهٔ تحصیلی' },
  { id: 'degree', label: 'مقطع تحصیلی' },
  { id: 'courses', label: 'دوره‌های آموزشی' },
  { id: 'age', label: 'سن' },
  { id: 'experience', label: 'تجربه' },
  { id: 'university', label: 'نوع دانشگاه' },
  { id: 'distance', label: 'بُعد مسافت' },
];
/** The weight scale printed on the form. */
export const WEIGHT_LABELS: Record<ResumeGrade, string> = { A: 'بسیار مهم', B: 'مهم', C: 'متوسط', D: 'کم‌اهمیت', E: 'بی‌تأثیر' };

/** «اعضای کمیته» of the assessment panel (stage 7). */
export type PanelRole = 'ceo' | 'deputy' | 'unit_manager' | 'hr_manager' | 'hr_expert' | 'specialist' | 'hr_consultant' | 'psychologist';
export const PANEL_ROLES: { id: PanelRole; label: string }[] = [
  { id: 'ceo', label: 'مدیرعامل / قائم‌مقام' },
  { id: 'deputy', label: 'معاونت مربوطه' },
  { id: 'unit_manager', label: 'مدیر مربوطه' },
  { id: 'hr_manager', label: 'مدیر اداری و منابع انسانی' },
  { id: 'hr_expert', label: 'کارشناس منابع انسانی' },
  { id: 'specialist', label: 'مشاور تخصصی' },
  { id: 'hr_consultant', label: 'مشاور منابع انسانی' },
  { id: 'psychologist', label: 'روانشناس سازمانی' },
];

/** Who takes the final decision (stage 9): the CEO / deputy CEO, or the HR high committee. */
export type Decider = 'ceo' | 'committee';
export const DECIDERS: { id: Decider; label: string }[] = [
  { id: 'ceo', label: 'مدیرعامل / قائم‌مقام' },
  { id: 'committee', label: 'اعلام نظر کمیتهٔ عالی منابع انسانی' },
];

/** What the twelve stages of F-HR-011 hold. */
export interface HiringPlanData {
  /** 1. Working conditions. */
  salaryRange: string;
  workplace: string;
  jobStandard: 'exists' | 'missing' | '';
  startTime: string;
  /** 2. How the call goes out (S-HR-001), from the sources list, and anything more. */
  callMethods: string[];
  callNotes: string;
  /** 3. How resumes are received. */
  resumeChannels: ResumeChannel[];
  resumeChannelOther: string;
  /** 4. Requirements beyond the job's standard. */
  requirements: string;
  /** 5. What is wanted on each criterion, and how much it weighs. */
  criteria: Record<CriterionId, { value: string; weight: ResumeGrade | '' }>;
  /** 6. Who interviews: colleagues on the portal, and anyone else by name. */
  interviewerIds: string[];
  interviewerNotes: string;
  /** 7. The assessment panel. */
  panelNeeded: boolean;
  panelRoles: PanelRole[];
  /** 8. The psychology interview and test (the consultant, on the portal or by name). */
  psychologistIds: string[];
  psychNotes: string;
  /** 9. Who decides. */
  decider: Decider;
  /** 10. Probation, in months. */
  probationMonths: number;
  /** 11. Onboarding: how, and who is responsible. */
  onboardingMethod: string;
  onboardingOwnerId: string | null;
  /** 12. Who assesses after the probation. */
  technicalEvaluatorId: string | null;
  psychEvaluatorId: string | null;
}

export const emptyPlan = (): HiringPlanData => ({
  salaryRange: '',
  workplace: '',
  jobStandard: '',
  startTime: '',
  callMethods: [],
  callNotes: '',
  resumeChannels: [],
  resumeChannelOther: '',
  requirements: '',
  criteria: Object.fromEntries(CRITERIA.map((c) => [c.id, { value: '', weight: '' }])) as HiringPlanData['criteria'],
  interviewerIds: [],
  interviewerNotes: '',
  panelNeeded: false,
  panelRoles: [],
  psychologistIds: [],
  psychNotes: '',
  decider: 'ceo',
  probationMonths: 3,
  onboardingMethod: '',
  onboardingOwnerId: null,
  technicalEvaluatorId: null,
  psychEvaluatorId: null,
});

/**
 * Where a plan is: written by HR, signed by the chair of the HR technical committee, then by the
 * CEO / deputy CEO (by the same «one is enough» rule as requests). A plan sent back is corrected and sent again.
 */
export type PlanStatus = 'draft' | 'chair' | 'final' | 'approved' | 'returned';
export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
  draft: 'پیش‌نویس',
  chair: 'منتظر تأیید رئیس کمیتهٔ فنی',
  final: 'منتظر تأیید مدیرعامل / قائم‌مقام',
  approved: 'تأیید شد',
  returned: 'برگشت برای اصلاح',
};

export type PlanAction = 'plan_submitted' | 'plan_approved' | 'plan_auto_approved' | 'plan_returned' | 'plan_reopened';
export const PLAN_ACTION_LABELS: Record<PlanAction, string> = {
  plan_submitted: 'ارسال طرح‌ریزی برای تأیید',
  plan_approved: 'تأیید طرح‌ریزی',
  plan_auto_approved: 'تأیید با ارسال',
  plan_returned: 'برگشت طرح‌ریزی برای اصلاح',
  plan_reopened: 'بازنگری طرح‌ریزی',
};

// ---- The HR committees (P-HR-001 5-4-2) ----

/** The HR technical committee plans the hiring paths; the high committee can take the final decision. */
export type CommitteeId = 'technical' | 'high';
export const COMMITTEES: { id: CommitteeId; label: string }[] = [
  { id: 'technical', label: 'کمیتهٔ فنی منابع انسانی' },
  { id: 'high', label: 'کمیتهٔ عالی منابع انسانی' },
];
export const committeeLabel = (id: CommitteeId) => COMMITTEES.find((c) => c.id === id)?.label ?? id;

export interface Committee {
  chairId: string | null;
  /** The secretary writes the minutes; by the procedure, HR's manager. */
  secretaryId: string | null;
  memberIds: string[];
}
export const emptyCommittee = (): Committee => ({ chairId: null, secretaryId: null, memberIds: [] });

/** The minutes: written by the secretary (or a member), approved by the chair; approved minutes are final. */
export type MinutesStatus = 'draft' | 'pending' | 'approved' | 'returned';
export const MINUTES_STATUS_LABELS: Record<MinutesStatus, string> = {
  draft: 'پیش‌نویس',
  pending: 'منتظر تأیید رئیس کمیته',
  approved: 'تأیید شد',
  returned: 'برگشت برای اصلاح',
};

/** The committee's opinion on one candidate; for the high committee it is the final decision, where the plan says so. */
export interface CandidateDecision {
  applicationId: string;
  verdict: Verdict;
  comment: string;
}

export const MINUTES_TEXT_MAX = 5000;
export const GUESTS_MAX = 300;
export const COMMITTEE_MEMBERS_MAX = 15;
export const DECISIONS_PER_MINUTES_MAX = 30;

export const PLAN_TEXT_MAX = 2000;
export const PLAN_SHORT_MAX = 200;

// ---- Keeping candidates' data ----

/** P-HR-001: candidates' personal data is kept five years after their last application closed. */
export const RETENTION_YEARS_DEFAULT = 5;
export const RETENTION_YEARS_MIN = 1;
export const RETENTION_YEARS_MAX = 10;
/** What a removed candidate is called from then on. */
export const PURGED_NAME = 'متقاضی (اطلاعات حذف شد)';

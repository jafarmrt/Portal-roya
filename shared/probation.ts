// «جذب و استخدام», phase 4: the probation review. A week before a new colleague's probation ends, the
// unit's manager, the deputy (where the unit has one), the HR manager, and the evaluators the hiring plan
// named (F-HR-011) each score them on F-HR-005's criteria and recommend; HR sends the results to the CEO,
// who decides: hire, extend the probation, or end the work together (W-HR-007 5-4, P-HR-001).

import { PROBATION_MAX } from './candidates.js';
import type { PlanStatus } from './onboarding.js';

export const REVIEW_FORM = { code: 'F-HR-005', revision: '01', title: 'فرم ارزیابی پایان دورهٔ آزمایشی' } as const;

export type Score = 'A' | 'B' | 'C' | 'D';
export const SCORES: { id: Score; label: string }[] = [
  { id: 'A', label: 'عالی' },
  { id: 'B', label: 'خوب' },
  { id: 'C', label: 'متوسط' },
  { id: 'D', label: 'ضعیف' },
];
export const scoreLabel = (s: Score | '' | undefined) => SCORES.find((x) => x.id === s)?.label ?? '';

/** F-HR-005's columns; a criterion that does not fit the job is left empty («—»). */
export const REVIEW_CRITERIA: { id: string; label: string }[] = [
  { id: 'managerial', label: 'توانایی مدیریتی' },
  { id: 'physical', label: 'توانایی جسمانی' },
  { id: 'technical', label: 'توانایی فنی' },
  { id: 'discipline', label: 'انضباط کاری' },
  { id: 'honesty', label: 'صداقت کاری' },
  { id: 'communication', label: 'ارتباطات کاری' },
  { id: 'teamwork', label: 'همکاری با گروه' },
  { id: 'learning', label: 'آموزش‌پذیری' },
  { id: 'creativity', label: 'خلاقیت' },
];

/** Who reviews: F-HR-005's three rows, and the hiring plan's evaluators (W-HR-007 4-5). */
export type ReviewerRole = 'manager' | 'deputy' | 'hr' | 'technical' | 'psych';
export const REVIEWER_ROLES: { id: ReviewerRole; label: string }[] = [
  { id: 'manager', label: 'مدیر واحد' },
  { id: 'deputy', label: 'معاونت واحد' },
  { id: 'hr', label: 'مدیر اداری و منابع انسانی' },
  { id: 'technical', label: 'ارزیاب فنی' },
  { id: 'psych', label: 'ارزیاب روانشناسی' },
];
export const reviewerLabel = (r: ReviewerRole) => REVIEWER_ROLES.find((x) => x.id === r)?.label ?? r;
/** The reviews HR waits for before it sends the results to the CEO. */
export const REQUIRED_ROLES: ReviewerRole[] = ['manager', 'hr'];

export type Outcome = 'hire' | 'extend' | 'end';
export const OUTCOMES: { id: Outcome; label: string }[] = [
  { id: 'hire', label: 'ادامهٔ همکاری (استخدام)' },
  { id: 'extend', label: 'تمدید دورهٔ آزمایشی' },
  { id: 'end', label: 'پایان همکاری' },
];
export const outcomeLabel = (o: Outcome | null | undefined) => OUTCOMES.find((x) => x.id === o)?.label ?? '';

/** F-HR-005's contract kinds, for the CEO's «hire». */
export type ContractType = 'official' | 'temporary' | 'fixed' | 'hourly' | 'consultant' | 'other';
export const CONTRACT_TYPES: { id: ContractType; label: string }[] = [
  { id: 'official', label: 'رسمی' },
  { id: 'temporary', label: 'قرارداد موقت' },
  { id: 'fixed', label: 'پیمانی' },
  { id: 'hourly', label: 'ساعتی' },
  { id: 'consultant', label: 'مشاور' },
  { id: 'other', label: 'سایر' },
];

/** Where the review is: not started, open to the reviewers, with the CEO, or decided. */
export type ReviewStatus = 'none' | 'open' | 'ceo' | 'decided';
export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  none: 'هنوز شروع نشده',
  open: 'در حال ارزیابی',
  ceo: 'منتظر تصمیم مدیرعامل',
  decided: 'تصمیم گرفته شد',
};

/** Months the probation may still be extended by: it never goes past the legal ceiling in all. */
export const extensionRoom = (probationMonths: number, extendedMonths: number) => Math.max(0, PROBATION_MAX - probationMonths - extendedMonths);

/** The plans whose probation is reviewed: running, or with their onboarding already closed by HR. */
export const REVIEWABLE: PlanStatus[] = ['active', 'done'];

export const REVIEW_TEXT_MAX = 2000;
export const WORK_TEXT_MAX = 60;

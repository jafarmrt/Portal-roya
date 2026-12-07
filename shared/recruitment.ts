// «جذب و استخدام», phase 1: the staffing request (F-HR-010) and its approval chain. Shared by the server,
// which enforces every rule, and the pages, which only show what the server allows.

import { DEFAULT_SOURCES } from './candidates.js';
import { type Committee, type CommitteeId, emptyCommittee, RETENTION_YEARS_DEFAULT, RETENTION_YEARS_MAX, RETENTION_YEARS_MIN } from './hiring.js';
import { LINK_DAYS_DEFAULT, LINK_DAYS_MAX } from './orgResume.js';
import { DEFAULT_TEMPLATE, isPhase, RESPONSIBLES, type TemplateItem } from './onboarding.js';
import { toPersianDigits } from './jalali.js';

/** The official form this request is the electronic copy of; kept on every request for quality audits. */
export const STAFFING_FORM = { code: 'F-HR-010', revision: '02', title: 'فرم درخواست نیرو' } as const;

/** P-HR-001: grade 1 goes through the committees and a psychology interview, grade 2 takes the short path. */
export type Grade = 1 | 2;
export const GRADES: { id: Grade; label: string; hint: string }[] = [
  { id: 1, label: 'ردهٔ ۱', hint: 'معاونین، مدیران، سرپرستان و کارشناسان' },
  { id: 2, label: 'ردهٔ ۲', hint: 'کارمندان و کارگران' },
];
export const gradeLabel = (grade: Grade | null | undefined) => GRADES.find((g) => g.id === grade)?.label ?? '';
export const isGrade = (value: unknown): value is Grade => value === 1 || value === 2;

/** Where the need came from: the unit itself, or a resolution of the HR high committee (P-HR-001, note to 5-1). */
export type RequestOrigin = 'unit' | 'committee';
export const ORIGINS: { id: RequestOrigin; label: string }[] = [
  { id: 'unit', label: 'نیاز واحد' },
  { id: 'committee', label: 'مصوبهٔ کمیتهٔ عالی منابع انسانی' },
];
export const originLabel = (origin: RequestOrigin) => ORIGINS.find((o) => o.id === origin)?.label ?? '';

export type RequestStatus = 'pending' | 'returned' | 'rejected' | 'approved' | 'cancelled' | 'closed';
export const STATUS_LABELS: Record<RequestStatus, string> = {
  pending: 'در گردش تأیید',
  returned: 'برگشت برای اصلاح',
  rejected: 'رد شد',
  approved: 'تأیید شد، پست باز است',
  cancelled: 'لغو شد',
  closed: 'بسته شد',
};
/** Requests still moving: someone has to act on them. */
export const OPEN_STATUSES: RequestStatus[] = ['pending', 'returned'];

/** The steps after the unit's own request, in the order of the paper form. */
export type ApprovalStep = 'deputy' | 'hr' | 'final';
export const STEP_LABELS: Record<ApprovalStep, string> = {
  deputy: 'بررسی و نظر معاونت واحد',
  hr: 'بررسی و نظر مدیر منابع انسانی',
  final: 'نظر مدیرعامل / قائم‌مقام',
};
/** Who signs each box of the paper form. */
export const STEP_SIGNERS: Record<ApprovalStep, string> = {
  deputy: 'معاون واحد',
  hr: 'مدیر منابع انسانی',
  final: 'مدیرعامل / قائم‌مقام',
};

export type Decision = 'approve' | 'reject' | 'return';
export const DECISIONS: Decision[] = ['approve', 'reject', 'return'];

/** What happened on a request, in order; the history is only ever added to. */
export type EventAction = 'submitted' | 'resubmitted' | 'approved' | 'auto_approved' | 'rejected' | 'returned' | 'cancelled' | 'closed';
export const ACTION_LABELS: Record<EventAction, string> = {
  submitted: 'ثبت و ارسال درخواست',
  resubmitted: 'اصلاح و ارسال دوباره',
  approved: 'تأیید',
  auto_approved: 'تأیید با ثبت درخواست',
  rejected: 'رد',
  returned: 'برگشت برای اصلاح',
  cancelled: 'لغو درخواست',
  closed: 'بستن پست',
};

/** A deputyship (معاونت) and the units under it; their requests go past the deputy before HR. */
export interface Deputyship {
  id: string;
  title: string;
  personId: string | null;
  departments: string[];
}

/** «یکی کافی است» or «همه باید تأیید کنند», for the final step (the CEO and the deputy CEO). */
export type FinalRule = 'any' | 'all';

export interface RecruitmentSettings {
  deputies: Deputyship[];
  /** The HR manager(s): one of them reviews each request and settles its grade. */
  hrApproverIds: string[];
  /** The CEO and deputy CEO. */
  finalApproverIds: string[];
  finalRule: FinalRule;
  /** S-HR-001: where resumes come from, offered for each candidate. */
  sources: string[];
  /** The HR technical and high committees: chair, secretary and members. */
  committees: Record<CommitteeId, Committee>;
  /** Years a candidate's personal data is kept after their last application closed. */
  retentionYears: number;
  /** The portal's address on the internet, for candidates' personal links (APP_URL is the office one). */
  publicUrl: string;
  /** Days a new personal link stays good. */
  linkDays: number;
  /** Phase 3: who prepares a new colleague's computer, phone and accounts («انفورماتیک»). */
  itPersonId: string | null;
  /** Phase 3: the onboarding items every new plan starts from (F-HR-033). */
  onboardingTemplate: TemplateItem[];
}

export const DEFAULT_RECRUITMENT_SETTINGS: RecruitmentSettings = {
  deputies: [{ id: 'sales', title: 'معاونت فروش', personId: null, departments: [] }],
  hrApproverIds: [],
  finalApproverIds: [],
  finalRule: 'any',
  sources: DEFAULT_SOURCES,
  committees: { technical: emptyCommittee(), high: emptyCommittee() },
  retentionYears: RETENTION_YEARS_DEFAULT,
  publicUrl: '',
  linkDays: LINK_DAYS_DEFAULT,
  itPersonId: null,
  onboardingTemplate: DEFAULT_TEMPLATE,
};

const committeeOf = (stored: Partial<Committee> | undefined): Committee => ({
  chairId: stored?.chairId ?? null,
  secretaryId: stored?.secretaryId ?? null,
  memberIds: stored?.memberIds ?? [],
});

/** The stored settings with the built-in defaults for whatever was never saved. */
export function recruitmentSettings(stored: Partial<RecruitmentSettings> | null | undefined): RecruitmentSettings {
  return {
    deputies: stored?.deputies ?? DEFAULT_RECRUITMENT_SETTINGS.deputies,
    hrApproverIds: stored?.hrApproverIds ?? [],
    finalApproverIds: stored?.finalApproverIds ?? [],
    finalRule: stored?.finalRule === 'all' ? 'all' : 'any',
    sources: stored?.sources?.length ? stored.sources : DEFAULT_SOURCES,
    committees: { technical: committeeOf(stored?.committees?.technical), high: committeeOf(stored?.committees?.high) },
    retentionYears:
      typeof stored?.retentionYears === 'number' && stored.retentionYears >= RETENTION_YEARS_MIN && stored.retentionYears <= RETENTION_YEARS_MAX
        ? stored.retentionYears
        : RETENTION_YEARS_DEFAULT,
    publicUrl: typeof stored?.publicUrl === 'string' ? stored.publicUrl : '',
    linkDays: typeof stored?.linkDays === 'number' && stored.linkDays >= 1 && stored.linkDays <= LINK_DAYS_MAX ? stored.linkDays : LINK_DAYS_DEFAULT,
    itPersonId: typeof stored?.itPersonId === 'string' ? stored.itPersonId : null,
    onboardingTemplate: Array.isArray(stored?.onboardingTemplate)
      ? stored.onboardingTemplate.filter((t) => t && typeof t.title === 'string' && isPhase(t.phase) && RESPONSIBLES.some((r) => r.id === t.responsible))
      : DEFAULT_TEMPLATE,
  };
}

/** Everyone on a committee: its chair, secretary and members. */
export const committeePeople = (c: Committee) => [...new Set([c.chairId, c.secretaryId, ...c.memberIds].filter((id): id is string => Boolean(id)))];

/** The deputyship a unit is under, if it has someone in it. */
export function deputyshipOf(settings: RecruitmentSettings, department: string): Deputyship | undefined {
  return settings.deputies.find((d) => d.personId && d.departments.includes(department));
}

/** The steps a request of this unit goes through: the deputy only for units under a deputyship. */
export function approvalChain(settings: RecruitmentSettings, department: string): ApprovalStep[] {
  return deputyshipOf(settings, department) ? ['deputy', 'hr', 'final'] : ['hr', 'final'];
}

/** Who acts on a step of a request of this unit. */
export function stepApprovers(settings: RecruitmentSettings, step: ApprovalStep, department: string): string[] {
  if (step === 'deputy') {
    const deputy = deputyshipOf(settings, department);
    return deputy?.personId ? [deputy.personId] : [];
  }
  return step === 'hr' ? settings.hrApproverIds : settings.finalApproverIds;
}

/** Whether a step needs every approver ('all') or one of them. */
export const stepRule = (settings: RecruitmentSettings, step: ApprovalStep): FinalRule => (step === 'final' ? settings.finalRule : 'any');

/** «۱۴۰۵/۰۱۲»: the year and the request's place in it; also the «شماره فرم طرح‌ریزی» of the later forms. */
export const requestNumber = (year: number | string, sequence: number) => `${year}/${String(sequence).padStart(3, '0')}`;
export const requestNumberLabel = (num: string) => toPersianDigits(num);

/** A request that waits on its step longer than this many working days is a reminder to its approvers. */
export const REMIND_AFTER_WORKDAYS = 2;
/** Reminders go out on a working morning from this hour. */
export const REMIND_HOUR = 9;

export const JOB_TITLE_MAX = 120;
export const TEXT_MAX = 3000;
export const COMMENT_MAX = 1500;
export const HEADCOUNT_MAX = 50;
export const DEPUTY_TITLE_MAX = 80;
export const DEPUTIES_MAX = 10;
export const APPROVERS_MAX = 10;

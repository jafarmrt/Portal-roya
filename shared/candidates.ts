// «جذب و استخدام», phase 2.1: candidates and their files for an approved staffing request. Shared by the
// server, which enforces every rule, and the pages, which only show what the server allows.

/**
 * Where a candidate is in the selection, in the order of the columns of the F-HR-024 tracker, so the
 * dashboard can be built from the data. Interviews and the decision get their own forms in phase 2.2.
 */
export type ApplicationStage = 'received' | 'sent_to_manager' | 'contacted' | 'first_interview' | 'second_interview' | 'decision' | 'hired';
export const STAGES: { id: ApplicationStage; label: string }[] = [
  { id: 'received', label: 'دریافت رزومه' },
  { id: 'sent_to_manager', label: 'ارسال برای مدیر' },
  { id: 'contacted', label: 'تماس اولیه' },
  { id: 'first_interview', label: 'مصاحبهٔ اولیه' },
  { id: 'second_interview', label: 'مصاحبهٔ ثانویه' },
  { id: 'decision', label: 'تصمیم نهایی' },
  { id: 'hired', label: 'استخدام' },
];
export const stageLabel = (stage: ApplicationStage) => STAGES.find((s) => s.id === stage)?.label ?? stage;
export const stageIndex = (stage: ApplicationStage) => STAGES.findIndex((s) => s.id === stage);
/** The stages HR moves a candidate through by hand, once the unit's manager accepted the resume. */
export const MANUAL_STAGES: ApplicationStage[] = ['contacted', 'first_interview', 'second_interview'];

/** «مردود»، «انصراف» and «لیست انتظار» can happen at any stage (P-HR-001). */
export type ApplicationStatus = 'active' | 'rejected' | 'withdrawn' | 'waitlist' | 'hired';
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  active: 'در جریان',
  rejected: 'مردود',
  withdrawn: 'انصراف',
  waitlist: 'لیست انتظار',
  hired: 'استخدام شد',
};

/** The resume grade against the weighted criteria of F-HR-011, given with every screening. */
export type ResumeGrade = 'A' | 'B' | 'C' | 'D' | 'E';
export const RESUME_GRADES: ResumeGrade[] = ['A', 'B', 'C', 'D', 'E'];
export const isResumeGrade = (value: unknown): value is ResumeGrade => RESUME_GRADES.includes(value as ResumeGrade);

/** HR's screening of the resume (P-HR-001 5-3): a rejection always says why, for the audit. */
export type Screening = 'pending' | 'accepted' | 'rejected';
export const SCREENING_LABELS: Record<Screening, string> = { pending: 'بررسی نشده', accepted: 'قبول', rejected: 'مردود' };

/** The unit manager's look at the resumes HR accepted. */
export type ManagerReview = 'none' | 'pending' | 'approved' | 'rejected';
export const MANAGER_REVIEW_LABELS: Record<ManagerReview, string> = {
  none: '',
  pending: 'منتظر نظر مدیر واحد',
  approved: 'تأیید مدیر واحد',
  rejected: 'رد مدیر واحد',
};

/** What happened on a candidate's application, in order; the history is only ever added to. */
export type ApplicationAction =
  | 'added'
  | 'screened'
  | 'sent'
  | 'manager_approved'
  | 'manager_rejected'
  | 'stage'
  | 'rejected'
  | 'withdrawn'
  | 'waitlisted'
  | 'reactivated'
  | 'note';
export const APPLICATION_ACTION_LABELS: Record<ApplicationAction, string> = {
  added: 'ثبت متقاضی',
  screened: 'گریدبندی رزومه',
  sent: 'ارسال برای مدیر واحد',
  manager_approved: 'تأیید مدیر واحد',
  manager_rejected: 'رد مدیر واحد',
  stage: 'تغییر مرحله',
  rejected: 'مردود',
  withdrawn: 'انصراف متقاضی',
  waitlisted: 'لیست انتظار',
  reactivated: 'بازگشت به جریان',
  note: 'یادداشت',
};

/** S-HR-001: where a resume came from; the list is editable in the recruitment settings. */
export const DEFAULT_SOURCES = ['ایمیل', 'سایت شرکت', 'جابینجا', 'ای‌استخدام', 'لینکدین', 'معرفی همکاران', 'مراجعهٔ حضوری', 'سایر'];
export const SOURCE_MAX = 60;
export const SOURCES_MAX = 30;

export type CandidateFileKind = 'resume' | 'photo' | 'other';
export const FILE_KIND_LABELS: Record<CandidateFileKind, string> = { resume: 'رزومه', photo: 'عکس', other: 'پیوست' };

/** Received resumes: PDF, Word or a picture of the paper; each is checked by its first bytes, not its name. */
export const CANDIDATE_FILE_TYPES: Record<string, string> = {
  'application/pdf': 'PDF',
  'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
};
export const CANDIDATE_FILE_ACCEPT = '.pdf,.doc,.docx,.jpg,.jpeg,.png';
/** Files in one bulk upload; each file becomes one candidate. */
export const FILES_PER_BATCH = 30;

export const NAME_MAX = 120;
export const MOBILE_MAX = 20;
export const EMAIL_MAX = 160;
export const REASON_MAX = 1000;

/** Persian and Arabic digits to Latin, and everything but digits away: «۰۹۱۲ ۳۴۵ ۶۷۸۹» → «09123456789». */
export function normalizeMobile(value: string): string {
  const latin = value.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  let digits = latin.replace(/\D/g, '');
  if (digits.startsWith('0098')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('98') && digits.length === 12) digits = `0${digits.slice(2)}`;
  else if (digits.length === 10 && digits.startsWith('9')) digits = `0${digits}`;
  return digits;
}

/** The first Iranian mobile number and e-mail address in a resume's text, to fill in a new candidate. */
export function contactsInText(text: string): { mobile: string; email: string } {
  const latin = text.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const mobile = latin.match(/(?:\+98|0098|0)?9\d{2}[\s-]?\d{3}[\s-]?\d{4}/)?.[0] ?? '';
  const email = latin.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] ?? '';
  return { mobile: mobile ? normalizeMobile(mobile) : '', email: email.toLowerCase() };
}

/** A file name without its extension and the usual job-site noise, as the first guess of a candidate's name. */
export function nameFromFileName(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\b(cv|resume|rezume)\b/gi, '')
    .replace(/رزومه/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}

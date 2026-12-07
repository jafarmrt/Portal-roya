import moment from 'moment-jalaali';

// «جذب و استخدام», phase 3: the onboarding («جامعه‌پذیری», W-HR-007) of a new colleague. Each hire (or an
// existing colleague who needs it again) gets a plan: the F-HR-033 items, each with who does it and when,
// done only when the one who did it and the colleague both confirm; the documents to bring (F-HR-002) and
// the letter that introduces them to their unit (F-HR-007). The CEO approves the plan.

export const ONBOARDING_FORM = { code: 'F-HR-033', revision: '01', title: 'فرم طرح‌ریزی جامعه‌پذیری' } as const;
export const DOCUMENTS_FORM = { code: 'F-HR-002', revision: '01', title: 'فرم مدارک مورد نیاز پرسنل' } as const;
export const INTRO_FORM = { code: 'F-HR-007', revision: '001', title: 'فرم معرفی به کار' } as const;

/** When an item is due: before the first day, on it, or in one of the probation's twelve weeks. */
export type Phase = 'before' | 'day1' | 'W1' | 'W2' | 'W3' | 'W4' | 'W5' | 'W6' | 'W7' | 'W8' | 'W9' | 'W10' | 'W11' | 'W12';
export const PHASES: { id: Phase; label: string }[] = [
  { id: 'before', label: 'پیش از ورود' },
  { id: 'day1', label: 'روز نخست' },
  ...Array.from({ length: 12 }, (_, i) => ({ id: `W${i + 1}` as Phase, label: `هفتهٔ ${(i + 1).toLocaleString('fa-IR')}` })),
];
export const phaseLabel = (p: Phase) => PHASES.find((x) => x.id === p)?.label ?? p;
export const isPhase = (p: unknown): p is Phase => PHASES.some((x) => x.id === p);

/** Days from the first working day to an item's due date. */
export function phaseOffset(p: Phase) {
  if (p === 'before') return -1;
  if (p === 'day1') return 0;
  return Number(p.slice(1)) * 7 - 1;
}

/** Who an item of the template falls to, before the plan names people. */
export type Responsible = 'hr' | 'owner' | 'it' | 'buddy' | 'evaluators';
export const RESPONSIBLES: { id: Responsible; label: string }[] = [
  { id: 'hr', label: 'واحد اداری و منابع انسانی' },
  { id: 'owner', label: 'متولی جامعه‌پذیری در واحد' },
  { id: 'it', label: 'انفورماتیک' },
  { id: 'buddy', label: 'همراه' },
  { id: 'evaluators', label: 'متولیان ارزیابی' },
];

export interface TemplateItem {
  title: string;
  details: string;
  phase: Phase;
  responsible: Responsible;
  /** Only for grade 1 (the tour, the career path). */
  gradeOneOnly?: boolean;
}

/** The F-HR-033 rows, as the default template; HR edits it in the settings and in each plan. */
export const DEFAULT_TEMPLATE: TemplateItem[] = [
  { title: 'طرح‌ریزی آموزش‌های تخصصی', details: 'مشخص کردن آموزش‌های مورد نیاز در مسیر جامعه‌پذیری', phase: 'before', responsible: 'hr' },
  { title: 'فراهم‌سازی ملزومات اداری', details: 'میز، صندلی، دفتر مدیریت زمان، کارت ویزیت، سایر ملزومات اداری، البسه و وسایل حفاظت فردی', phase: 'before', responsible: 'hr' },
  { title: 'فراهم‌سازی سخت‌افزار', details: 'رایانه، تلفن و شمارهٔ داخلی', phase: 'before', responsible: 'it' },
  { title: 'فراهم‌سازی نرم‌افزار و دسترسی‌ها', details: 'نرم‌افزارهای مورد نیاز، نام کاربری و رمز عبور، ایمیل، سطح دسترسی در نرم‌افزارهای عمومی شرکت', phase: 'before', responsible: 'it' },
  { title: 'معرفی فرد و اطلاع‌رسانی زمان آغاز به کار', details: 'اطلاع به مدیر واحد به‌عنوان متولی جامعه‌پذیری و معرفی فرد به سایر پرسنل (سیستمی یا روی بُرد)', phase: 'before', responsible: 'hr' },
  { title: 'تعریف شمارهٔ پرسنلی و شمارهٔ کارت', details: 'در نرم‌افزار تردد و نرم‌افزار گردش کار', phase: 'day1', responsible: 'hr' },
  { title: 'تعریف اثرانگشت', details: 'برای کنترل حضور و غیاب', phase: 'day1', responsible: 'hr' },
  { title: 'تشریح مسیر جامعه‌پذیری', details: 'آموزش‌ها، جلسات گفتمان و زمان ارزیابی بعد از دورهٔ آزمایشی', phase: 'day1', responsible: 'hr' },
  { title: 'تشریح ارزش‌های سازمان و شناخت واحد', details: 'ارزش‌های سازمان و واحد، ویژگی‌های افراد واحد، نقش فعال فرد در مسیر جامعه‌پذیری', phase: 'day1', responsible: 'hr' },
  { title: 'تحویل دفترچهٔ آموزش‌های بدو استخدام', details: 'مرور کلی هدف و سرفصل‌ها', phase: 'day1', responsible: 'hr' },
  { title: 'برگزاری تور آشناسازی', details: 'حضور در واحدها و معرفی متقابل', phase: 'day1', responsible: 'hr', gradeOneOnly: true },
  { title: 'استقرار فرد در واحد', details: 'تحویل ملزومات اداری، سخت‌افزاری و نرم‌افزاری', phase: 'day1', responsible: 'hr' },
  { title: 'تشریح شرح وظایف و انتظارات', details: 'شرح وظایف، انتظارات، تقسیم وظایف در واحد و مسیر شغلی', phase: 'day1', responsible: 'owner' },
  { title: 'اجرای آموزش‌ها', details: 'طبق طرح‌ریزی و دفترچهٔ آموزش‌های بدو استخدام', phase: 'W2', responsible: 'hr' },
  { title: 'ارزیابی بعد از دورهٔ آزمایشی', details: 'ارزیابی تخصصی و روانشناختی بر اساس استاندارد شایستگی شغل', phase: 'W12', responsible: 'evaluators' },
];

/** F-HR-002: the documents a new colleague brings to HR. */
export const DOCUMENTS: { id: string; label: string; menOnly?: boolean }[] = [
  { id: 'birthCert', label: 'کپی تمام صفحات شناسنامه' },
  { id: 'dependants', label: 'کپی صفحهٔ اول شناسنامهٔ افراد تحت تکفل' },
  { id: 'degrees', label: 'کپی مدارک تحصیلی' },
  { id: 'courses', label: 'کپی مدارک آموزشی' },
  { id: 'records', label: 'کپی سوابق کاری مرتبط و غیرمرتبط' },
  { id: 'health', label: 'کپی صفحهٔ اول دفترچهٔ خدمات درمانی' },
  { id: 'clearance', label: 'اصل برگهٔ عدم سوء پیشینه' },
  { id: 'medical', label: 'اصل فرم معاینات پزشکی بدو استخدام' },
  { id: 'military', label: 'کپی کارت پایان خدمت یا معافیت', menOnly: true },
  { id: 'license', label: 'کپی گواهینامهٔ وسیلهٔ نقلیه' },
  { id: 'insurance', label: 'کپی دفترچهٔ بیمه' },
  { id: 'photos', label: '۲ قطعه عکس ۳×۴' },
  { id: 'bank', label: 'شمارهٔ حساب کارت عابر بانک' },
  { id: 'nationalCard', label: 'کپی کارت ملی' },
  { id: 'guarantee', label: 'چک یا سفته با تأیید ضامن' },
];

export type PlanStatus = 'draft' | 'pending' | 'active' | 'returned' | 'done' | 'cancelled';
export const ONBOARDING_STATUS_LABELS: Record<PlanStatus, string> = {
  draft: 'پیش‌نویس',
  pending: 'منتظر تأیید مدیرعامل',
  active: 'در جریان',
  returned: 'برگشت برای اصلاح',
  done: 'پایان یافته',
  cancelled: 'لغو شده',
};

export type OnboardingAction =
  | 'created'
  | 'submitted'
  | 'approved'
  | 'returned'
  | 'item_done'
  | 'item_confirmed'
  | 'concern'
  | 'concern_answered'
  | 'finished'
  | 'cancelled'
  | 'reopened'
  | 'review_opened'
  | 'review_written'
  | 'review_sent'
  | 'review_reopened'
  | 'review_decided';
export const ONBOARDING_ACTION_LABELS: Record<OnboardingAction, string> = {
  created: 'ساخت برنامه',
  submitted: 'ارسال برای تأیید',
  approved: 'تأیید مدیرعامل',
  returned: 'برگشت برای اصلاح',
  item_done: 'انجام آیتم',
  item_confirmed: 'تأیید همکار',
  concern: 'ثبت دغدغه',
  concern_answered: 'پاسخ به دغدغه',
  finished: 'پایان برنامه',
  cancelled: 'لغو برنامه',
  reopened: 'بازگشایی برای اصلاح',
  review_opened: 'شروع ارزیابی دورهٔ آزمایشی',
  review_written: 'ثبت ارزیابی',
  review_sent: 'ارسال نتیجهٔ ارزیابی برای مدیرعامل',
  review_reopened: 'بازگشت ارزیابی برای تکمیل',
  review_decided: 'تصمیم مدیرعامل دربارهٔ دورهٔ آزمایشی',
};

export const ITEMS_MAX = 60;
export const ITEM_TITLE_MAX = 150;
export const ITEM_DETAILS_MAX = 500;
export const NOTE_MAX = 1000;
export const ATTENDEES_MAX = 15;
export const CONCERN_MAX = 2000;

/** A Jalali date some days later (or earlier). */
export const addDaysJalali = (date: string, days: number) => moment(date, 'jYYYY/jMM/jDD').add(days, 'days').format('jYYYY/jMM/jDD');

/** The last day of a probation of some months that starts on a day. */
export const probationEndOf = (start: string, months: number) =>
  moment(start, 'jYYYY/jMM/jDD').add(months, 'jMonth').subtract(1, 'day').format('jYYYY/jMM/jDD');

/** An item's due date in a plan that starts on a day. */
export const dueDateOf = (start: string, phase: Phase) => addDaysJalali(start, phaseOffset(phase));

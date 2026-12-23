import { DEFAULT_HR_SETTINGS, LIST_DAY_MAX, LIST_DAYS_MAX, MAX_PER_MONTH_LIMIT, ORG_ROLE_MAX, ORG_ROLES, PROBATION_MONTHS_MAX } from './hrServices.js';
import { CASE_ROLE_MAX, CASE_ROLES } from './hrCases.js';
import { INSURANCE_PLANS_MAX, INSURANCE_TEXT_MAX } from './hrInsurance.js';
import { DEFAULT_MEETING_SETTINGS, SCREEN_FOLLOW_UPS, WEEKDAYS } from './meetings.js';
import { DEFAULT_RECRUITMENT_SETTINGS, REMIND_DAYS_MAX } from './recruitment.js';
import { SOURCE_MAX, SOURCES_MAX } from './candidates.js';
import { RETENTION_YEARS_MAX, RETENTION_YEARS_MIN } from './hiring.js';
import { LINK_DAYS_MAX } from './orgResume.js';
import { DEFAULT_RAHKARAN_SETTINGS, RAHKARAN_LIMITS } from './rahkaran.js';
import { FEATURE_STATES, FEATURES } from './features.js';
import { DEFAULT_KUDOS_EMOJIS } from './kudos.js';
import { allBoxNames } from './suggestions.js';
import { FIRST_WEEK_EXTRA_LENGTH, FIRST_WEEK_EXTRA_MAX } from './firstWeek.js';
import { toPersianDigits } from './jalali.js';
import type { Permission } from './permissions.js';

// «مرکز تنظیمات»: every setting of the portal, described once. The page draws its controls from this list,
// the search box looks in it, the server names and words each change with it, and the change history can put
// an old value back because every setting has a key. A new setting is one more line here.

// ——— Where the values live, and who may change them ———

/** The parts of the server that keep settings; the first half of every key («hr.maxPerMonth»). */
export const SETTINGS_SCOPES = {
  portal: ['settings.manage'],
  systems: ['systems.manage'],
  feature: ['settings.manage'],
  pilot: ['settings.manage'],
  org: ['hr.manage'],
  hr: ['hr.manage'],
  caseRoles: ['hr.manage'],
  recruitment: ['recruitment.manage'],
  meetings: ['meetings.manage'],
  rahkaran: ['users.manage'],
  /** Access levels; only the administrator changes who may do what. */
  role: [],
} as const satisfies Record<string, readonly Permission[]>;
export type SettingsScopeId = keyof typeof SETTINGS_SCOPES;

export interface SettingsViewer {
  isAdmin: boolean;
  can: (permission: Permission) => boolean;
}

export const mayChangeScope = (scope: SettingsScopeId, viewer: SettingsViewer) => viewer.isAdmin || SETTINGS_SCOPES[scope].some((p) => viewer.can(p));

export const scopeOf = (key: string) => key.slice(0, key.indexOf('.')) as SettingsScopeId;
export const isSettingsScope = (value: string): value is SettingsScopeId => Object.hasOwn(SETTINGS_SCOPES, value);

// ——— The groups and their pages ———

export const SETTINGS_GROUPS = [
  { id: 'org', label: 'سازمان و نقش‌ها' },
  { id: 'access', label: 'کاربران و دسترسی' },
  { id: 'menu', label: 'منو، داشبورد و امکانات' },
  { id: 'forms', label: 'فرم‌ها و گردش کار' },
  { id: 'recruitment', label: 'جذب و جامعه‌پذیری' },
  { id: 'meetings', label: 'جلسه‌ها' },
  { id: 'culture', label: 'ارتباطات و فرهنگ' },
  { id: 'connections', label: 'اتصال‌ها' },
  { id: 'server', label: 'سرور و پشتیبان' },
] as const;
export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]['id'];

export interface SettingsPageInfo {
  id: string;
  group: SettingsGroupId;
  label: string;
  hint: string;
  /** Words someone may search it by, besides those of its settings. */
  keywords?: string;
  /** One of these opens it; [] = the administrator only. */
  needs: readonly Permission[];
}

/** Each page opens at its own address, #admin/<id>. Short pages: none is much longer than two screens. */
export const SETTINGS_PAGES = [
  { id: 'units', group: 'org', label: 'واحدها', hint: 'فهرست واحدهای سازمان، مسئول هر واحد و معاونتش', needs: ['settings.manage'] },
  { id: 'locations', group: 'org', label: 'محل‌های استقرار', hint: 'شعبه، انبار یا طبقه‌ای که همکاران در آن کار می‌کنند', needs: ['settings.manage'] },
  { id: 'roles', group: 'org', label: 'نقش‌ها', hint: 'چه کسی درخواست‌ها را تأیید، پرداخت یا امضا می‌کند', needs: ['hr.manage'] },
  { id: 'deputies', group: 'org', label: 'معاونت‌ها', hint: 'معاون‌ها و واحدهای زیر نظر هر کدام', needs: ['hr.manage'] },
  { id: 'committees', group: 'org', label: 'کمیته‌ها', hint: 'رئیس، دبیر و اعضای کمیته‌های منابع انسانی', needs: ['recruitment.manage'] },
  { id: 'substitutes', group: 'org', label: 'جانشین‌ها', hint: 'جانشین همکارانی که در مرخصی‌اند', keywords: 'جانشین نماینده مرخصی تفویض اختیار', needs: ['hr.manage'] },

  { id: 'access', group: 'access', label: 'جدول دسترسی', hint: 'هر سطح دسترسی چه کاری می‌تواند بکند', keywords: 'نقش سطح دسترسی مجوز اجازه ادمین کاربر', needs: [] },
  { id: 'guest', group: 'access', label: 'مهمان و مدت ورود', hint: 'دیدن پرتال بدون ورود، و اینکه هر ورود چند روز بماند', needs: ['settings.manage'] },

  { id: 'features', group: 'menu', label: 'بخش‌های پرتال', hint: 'هر بخش روشن، پیش‌نمایش یا خاموش است', needs: ['settings.manage'] },
  { id: 'pilot', group: 'menu', label: 'گروه آزمایشی', hint: 'چه کسانی بخش‌های «پیش‌نمایش» را می‌بینند', needs: ['settings.manage'] },
  { id: 'dashboard', group: 'menu', label: 'کارت‌های داشبورد', hint: 'کارت‌هایی که همه می‌بینند و ترتیب آن‌ها', needs: ['settings.manage'] },
  { id: 'look', group: 'menu', label: 'لوگو و ظاهر', hint: 'لوگوی شرکت در هدر و برگه‌های چاپی', needs: ['settings.manage'] },

  { id: 'forms', group: 'forms', label: 'فرم‌ها', hint: 'فرم‌ساز، مسیر تأیید و یادآوری هر فرم', keywords: 'فرم‌ساز گردش کار مسیر تأیید مرحله یادآوری مأموریت مساعده', needs: ['forms.manage'] },
  { id: 'advance', group: 'forms', label: 'مساعده و بیمه', hint: 'قاعده‌های مساعدهٔ حقوق، طرح‌های بیمه و سامانهٔ حضور و غیاب', needs: ['hr.manage'] },

  { id: 'hiring', group: 'recruitment', label: 'جذب', hint: 'تأیید نهایی، یادآوری، منابع رزومه و نگهداری اطلاعات', needs: ['recruitment.manage'] },
  { id: 'applicant-link', group: 'recruitment', label: 'لینک متقاضی', hint: 'آدرسی که متقاضی از خانه باز می‌کند', needs: ['recruitment.manage'] },
  { id: 'onboarding', group: 'recruitment', label: 'جامعه‌پذیری', hint: 'الگوی برنامهٔ همکار تازه و مسئول انفورماتیک', needs: ['recruitment.manage'] },

  { id: 'meet-reminders', group: 'meetings', label: 'یادآوری‌ها', hint: 'یادآوری اقدام‌ها و جلسه‌ها', needs: ['meetings.manage'] },
  { id: 'meet-approval', group: 'meetings', label: 'تأیید و تمدید', hint: 'مهلت تأیید، تمدید موعد و دسترسی', needs: ['meetings.manage'] },
  { id: 'meet-numbers', group: 'meetings', label: 'شماره و سوابق', hint: 'شماره‌گذاری جلسه‌ها، سری‌ها و ورود سوابق', needs: ['meetings.manage'] },
  { id: 'meet-digest', group: 'meetings', label: 'خلاصهٔ هفتگی', hint: 'گزارش هفتگی اقدام‌ها و گیرنده‌هایش', needs: ['meetings.manage'] },
  { id: 'meet-screen', group: 'meetings', label: 'نمایشگر اتاق', hint: 'صفحهٔ بزرگ اتاق جلسه', needs: ['meetings.manage'] },
  { id: 'meet-ocr', group: 'meetings', label: 'خواندن اسکن', hint: 'خواندن متن اسکن‌ها برای جست‌وجو', needs: ['meetings.manage'] },

  { id: 'categories', group: 'culture', label: 'دسته‌ها', hint: 'دسته‌های خبر، سند و دورهٔ آموزشی', needs: ['settings.manage'] },
  { id: 'boxes', group: 'culture', label: 'صندوق‌های پیشنهاد', hint: 'صندوق‌های انتقادات و پیشنهادات و نام آن‌ها', needs: ['settings.manage'] },
  { id: 'occasions', group: 'culture', label: 'مناسبت‌ها', hint: 'سالگرد تأسیس و هفتهٔ اول همکار تازه', needs: ['settings.manage'] },
  { id: 'emojis', group: 'culture', label: 'ایموجی‌ها', hint: 'ایموجی‌هایی که همکاران آنلاین برای هم می‌فرستند', needs: ['settings.manage'] },
  { id: 'thanks', group: 'culture', label: 'سپاس و شروع روز', hint: 'قواعد سکه‌ها، ارزش‌ها و پرسش‌های روز', keywords: 'سکه ارزش قدردانی حال‌وهوا پرسش روز', needs: ['recognition.manage', 'mood.manage'] },

  { id: 'connections', group: 'connections', label: 'وضعیت اتصال‌ها', hint: 'راهکاران، حساب شبکه، ایمیل، اعلان گوشی و خواندن اسکن', keywords: 'SQL Server LDAP اکتیو دایرکتوری ایمیل SMTP اعلان گوشی OCR آزمایش وصل قطع', needs: ['settings.manage', 'users.manage'] },
  { id: 'rahkaran', group: 'connections', label: 'راهکاران', hint: 'غیرفعال کردن همکارانی که در راهکاران نیستند', needs: ['users.manage'] },
  { id: 'systems', group: 'connections', label: 'سامانه‌ها', hint: 'لینک سامانه‌های سازمانی', needs: ['systems.manage'] },

  { id: 'server', group: 'server', label: 'وضعیت سرور', hint: 'نسخه، دیسک و پشتیبان‌ها', keywords: 'پشتیبان بکاپ بیرونی رمز بازیابی دیسک فضا نسخه بیلد', needs: ['settings.manage'] },
  { id: 'jobs', group: 'server', label: 'کارهای زمان‌بندی‌شده', hint: 'کارهایی که پرتال خودش انجام می‌دهد و آخرین اجرای آن‌ها', keywords: 'زمان‌بندی خودکار کرون یادآوری همگام‌سازی', needs: ['settings.manage'] },
  { id: 'errors', group: 'server', label: 'خطاها', hint: 'خطاهای سرور از آخرین روشن شدن', keywords: 'خطا لاگ مشکل', needs: ['settings.manage'] },
] as const satisfies readonly SettingsPageInfo[];
export type SettingsPageId = (typeof SETTINGS_PAGES)[number]['id'];

/** «سابقهٔ تغییرها» stands under the groups, for everyone who may change something. */
export const HISTORY_PAGE = 'history';

/** Addresses from before the centre, and those of the settings pages that moved into it. */
const OLD_ADDRESSES: Record<string, SettingsPageId> = { general: 'look', lists: 'units' };

export const pageInfo = (id: string | null | undefined): SettingsPageInfo | undefined => SETTINGS_PAGES.find((p) => p.id === ((id && OLD_ADDRESSES[id]) || id));
export const mayOpenPage = (page: SettingsPageInfo, viewer: SettingsViewer) => viewer.isAdmin || page.needs.some((p) => viewer.can(p));
export const visiblePages = (viewer: SettingsViewer): SettingsPageInfo[] => SETTINGS_PAGES.filter((p) => mayOpenPage(p, viewer));
/** Whether «مرکز تنظیمات» has anything for this person (the menu item's condition). */
export const settingsVisible = (viewer: SettingsViewer) => visiblePages(viewer).length > 0;

// ——— The settings themselves ———

interface FieldBase {
  key: string;
  page: SettingsPageId;
  /** The card it stands in on its page. */
  section?: string;
  label: string;
  hint?: string;
  /** Other words someone may search it by. */
  keywords?: string;
  /** The switch it means nothing without. */
  onlyWith?: string;
}

/** `custom` settings have an editor of their own on their page; the rest are drawn from what is said here. */
export type SettingField = FieldBase &
  (
    | { kind: 'toggle' }
    | { kind: 'number'; min: number; max: number; unit?: string; zero?: string }
    | { kind: 'days'; min: number; max: number; count: number }
    | { kind: 'select'; options: readonly { id: string | number; label: string }[] }
    | { kind: 'text'; max: number; ltr?: boolean; placeholder?: string; long?: boolean }
    | { kind: 'lines'; count: number; max: number }
    | { kind: 'people'; count: number }
    | { kind: 'custom' }
  );

const hours = Array.from({ length: 24 }, (_, h) => ({ id: h, label: `ساعت ${toPersianDigits(h)}` }));

const FEATURE_FIELDS: SettingField[] = FEATURES.filter((f) => f.key !== 'suggestions').map((f) => ({
  key: `feature.${f.key}`,
  page: 'group' in f ? 'boxes' : 'features',
  label: f.label,
  hint: f.hint,
  keywords: 'روشن خاموش پیش‌نمایش امکانات بخش منو',
  kind: 'select',
  options: FEATURE_STATES,
}));

const ROLE_FIELDS: SettingField[] = [
  ...ORG_ROLES.map((r) => ({ key: `org.${r.key}`, page: 'roles' as const, section: 'تأیید و پرداخت درخواست‌ها', label: r.label, hint: r.hint, keywords: 'نقش تأییدکننده مدیر مسیر تأیید', kind: 'people' as const, count: ORG_ROLE_MAX })),
  ...CASE_ROLES.map((r) => ({ key: `caseRoles.${r.key}`, page: 'roles' as const, section: 'فرم‌های مدیران', label: r.label, hint: r.hint, keywords: 'نقش امضا تسویه‌حساب جابه‌جایی تغییر حقوق', kind: 'people' as const, count: CASE_ROLE_MAX })),
];

export const SETTING_FIELDS: readonly SettingField[] = [
  // سازمان و نقش‌ها
  { key: 'portal.departments', page: 'units', label: 'واحدهای سازمانی', keywords: 'واحد دپارتمان بخش فهرست تغییر نام ادغام', kind: 'custom' },
  { key: 'portal.locations', page: 'locations', label: 'محل‌های استقرار', keywords: 'محل شعبه انبار طبقه دفتر شیراز مشهد', kind: 'custom' },
  ...ROLE_FIELDS,
  { key: 'org.deputies', page: 'deputies', label: 'معاونت‌ها', keywords: 'معاون معاونت فروش واحدهای زیر نظر', kind: 'custom' },
  { key: 'recruitment.committees', page: 'committees', label: 'کمیته‌های منابع انسانی', keywords: 'کمیته فنی عالی رئیس دبیر اعضا صورتجلسه', kind: 'custom' },

  // کاربران و دسترسی
  { key: 'portal.guestAccess', page: 'guest', section: 'دسترسی مهمان (بدون ورود)', label: 'نمایش پرتال به کاربران واردنشده', hint: 'اخبار و اطلاعیه‌های عمومی، نظرسنجی‌ها (بدون پاسخ‌های متنی)، اسناد، آموزش، تقویم و سامانه‌ها.', keywords: 'مهمان بدون ورود عمومی', kind: 'toggle' },
  { key: 'portal.guestDirectory', onlyWith: 'portal.guestAccess', page: 'guest', section: 'دسترسی مهمان (بدون ورود)', label: 'نمایش دفتر تلفن و چارت سازمانی به مهمان', hint: 'نام، سمت، واحد، داخلی و ایمیل همکاران و کارت‌های تولد و خوش‌آمد. شمارهٔ همراه و نام کاربری هرگز نشان داده نمی‌شود.', keywords: 'مهمان دفتر تلفن چارت', kind: 'toggle' },
  { key: 'portal.sessionDays', page: 'guest', section: 'مدت ورود', label: 'خروج خودکار پس از چند روز استفاده نکردن', hint: 'هر بار که همکار پرتال را باز می‌کند این مدت از نو شروع می‌شود. ورودهای فعلی با همان مدت قبلی می‌مانند تا نوبت تمدیدشان برسد.', keywords: 'مهلت خروج نشست ورود لاگین سشن', kind: 'number', min: 1, max: 365, unit: 'روز' },

  // منو، داشبورد و امکانات
  ...FEATURE_FIELDS,
  { key: 'pilot.roles', page: 'pilot', label: 'سطح‌های دسترسی گروه آزمایشی', keywords: 'پایلوت پیش‌نمایش آزمایش', kind: 'custom' },
  { key: 'pilot.people', page: 'pilot', label: 'همکاران گروه آزمایشی', keywords: 'پایلوت پیش‌نمایش آزمایش', kind: 'people', count: 300 },
  { key: 'portal.dashboardCards', page: 'dashboard', label: 'کارت‌های داشبورد', keywords: 'داشبورد خانه کارت تولد تقویم سامانه‌ها خوش‌آمد', kind: 'custom' },
  { key: 'portal.dashboardDefaultOrder', page: 'dashboard', label: 'ترتیب پیش‌فرض کارت‌های داشبورد', keywords: 'چیدمان داشبورد خانه جابه‌جایی', kind: 'custom' },
  { key: 'portal.logoUrl', page: 'look', label: 'لوگوی شرکت', keywords: 'لوگو آرم هدر سربرگ تصویر ظاهر', kind: 'custom' },

  // فرم‌ها و گردش کار
  { key: 'hr.listDays', page: 'advance', section: 'مساعدهٔ حقوق (F-FI-006)', label: 'روزهای بستن فهرست مساعده و ارسال برای مالی', hint: 'در این روزهای ماه به مدیر منابع انسانی یادآوری می‌شود که فهرست را ببندد.', keywords: 'مساعده حقوق فهرست مالی', kind: 'days', min: 1, max: LIST_DAY_MAX, count: LIST_DAYS_MAX },
  { key: 'hr.maxPerMonth', page: 'advance', section: 'مساعدهٔ حقوق (F-FI-006)', label: 'از حقوق هر ماه، حداکثر چند بار', hint: 'سقف مبلغ، نصف حقوق ناخالص ماه است؛ پرتال فقط آن را یادآوری می‌کند.', keywords: 'مساعده سقف تعداد', kind: 'number', min: 1, max: MAX_PER_MONTH_LIMIT, unit: 'بار' },
  { key: 'hr.probationMonths', page: 'advance', section: 'مساعدهٔ حقوق (F-FI-006)', label: 'بدون مساعده در ماه‌های اول همکاری', hint: 'دورهٔ آزمایشی.', keywords: 'مساعده دورهٔ آزمایشی همکار تازه', kind: 'number', min: 0, max: PROBATION_MONTHS_MAX, unit: 'ماه', zero: 'بدون محدودیت' },
  { key: 'hr.insurancePlans', page: 'advance', section: 'بیمهٔ تکمیلی (F-HR-032)', label: 'طرح‌های بیمهٔ تکمیلی', hint: `طرح‌هایی که همکاران برای خودشان و افراد تحت تکفل انتخاب می‌کنند؛ هر طرح در یک خط، حداکثر ${toPersianDigits(INSURANCE_PLANS_MAX)}. اگر خالی باشد، همکار نام طرح را خودش می‌نویسد.`, keywords: 'بیمه تکمیلی طرح درمان', kind: 'lines', count: INSURANCE_PLANS_MAX, max: INSURANCE_TEXT_MAX },
  { key: 'hr.attendanceUrl', page: 'advance', section: 'سامانهٔ حضور و غیاب', label: 'آدرس سامانهٔ حضور و غیاب', hint: 'مرخصی، اضافه‌کار و مأموریت درون‌شهری در این سامانه ثبت می‌شود. با گذاشتن آدرس، کارت آن در صفحهٔ «درخواست تازه» دیده می‌شود.', keywords: 'مرخصی اضافه‌کار تردد لینک', kind: 'text', max: 300, ltr: true, placeholder: 'https://' },

  // جذب و جامعه‌پذیری
  { key: 'recruitment.finalRule', page: 'hiring', section: 'درخواست نیرو', label: 'اگر تأییدکنندهٔ نهایی بیش از یک نفر باشد', hint: 'مدیرعامل و قائم‌مقام را در «نقش‌ها» تعیین کنید.', keywords: 'تأیید نهایی مدیرعامل قائم‌مقام', kind: 'select', options: [{ id: 'any', label: 'تأیید یکی کافی است' }, { id: 'all', label: 'همه باید تأیید کنند' }] },
  { key: 'recruitment.remindAfterDays', page: 'hiring', section: 'درخواست نیرو', label: 'یادآوری کارهای منتظر، پس از چند روز کاری', hint: 'طرح‌ریزی، صورتجلسهٔ کمیته، رزومه‌ها، نتیجهٔ مصاحبه، تصمیم نهایی، جامعه‌پذیری و پایان دورهٔ آزمایشی. هر بار پس از همین مدت تکرار می‌شود. یادآوری خود «درخواست نیرو» در فرم‌ساز است.', keywords: 'یادآوری جذب مصاحبه', kind: 'number', min: 0, max: REMIND_DAYS_MAX, unit: 'روز کاری', zero: 'بدون یادآوری' },
  { key: 'recruitment.sources', page: 'hiring', section: 'متقاضیان', label: 'منابع رزومه (S-HR-001)', hint: 'برای هر متقاضی ثبت می‌شود که رزومه‌اش از کجا آمده است. هر منبع در یک خط.', keywords: 'رزومه جاب کاریابی منبع', kind: 'lines', count: SOURCES_MAX, max: SOURCE_MAX },
  { key: 'recruitment.retentionYears', page: 'hiring', section: 'متقاضیان', label: 'مدت نگهداری اطلاعات متقاضیان', hint: 'این مدت پس از بسته شدن آخرین پرونده، نام، تماس، فایل‌ها و یادداشت‌ها خودکار پاک می‌شود. آمار می‌ماند و پروندهٔ استخدام‌شده‌ها پاک نمی‌شود.', keywords: 'حذف اطلاعات شخصی نگهداری سال', kind: 'number', min: RETENTION_YEARS_MIN, max: RETENTION_YEARS_MAX, unit: 'سال' },
  { key: 'recruitment.publicUrl', page: 'applicant-link', label: 'آدرس اینترنتی پرتال', hint: 'متقاضی فرم رزومهٔ سازمانی (F-HR-017) را با یک لینک شخصی از خانه پر می‌کند. اگر خالی بماند، لینک فقط از شبکهٔ داخلی شرکت کار می‌کند.', keywords: 'لینک متقاضی اینترنت بیرون دامنه', kind: 'text', max: 200, ltr: true, placeholder: 'https://portal.example.com' },
  { key: 'recruitment.linkDays', page: 'applicant-link', label: 'اعتبار هر لینک', keywords: 'لینک متقاضی اعتبار مهلت', kind: 'number', min: 1, max: LINK_DAYS_MAX, unit: 'روز' },
  { key: 'recruitment.itPersonId', page: 'onboarding', label: 'مسئول انفورماتیک', hint: 'کارهای «انفورماتیک» هر برنامهٔ جامعه‌پذیری به او می‌رسد: رایانه، تلفن و حساب‌های همکار تازه.', keywords: 'انفورماتیک رایانه حساب همکار تازه', kind: 'custom' },
  { key: 'recruitment.onboardingTemplate', page: 'onboarding', label: 'الگوی جامعه‌پذیری (F-HR-033)', keywords: 'جامعه‌پذیری همکار تازه الگو برنامه آیتم', kind: 'custom' },

  // جلسه‌ها
  { key: 'meetings.remindBeforeDays', page: 'meet-reminders', section: 'یادآوری اقدام‌ها', label: 'چند روز پیش از موعد یادآوری شود', hint: 'چند عدد هم می‌شود؛ روز موعد هم همیشه یادآوری می‌شود.', keywords: 'موعد مصوبه', kind: 'days', min: 1, max: 60, count: 5 },
  { key: 'meetings.remindHour', page: 'meet-reminders', section: 'یادآوری اقدام‌ها', label: 'ساعت فرستادن یادآوری‌ها', kind: 'select', options: hours },
  { key: 'meetings.secretaryAfterDays', page: 'meet-reminders', section: 'یادآوری اقدام‌ها', label: 'چند روز پس از موعد، دبیر باخبر شود', kind: 'number', min: 0, max: 60, unit: 'روز', zero: 'همان روز' },
  { key: 'meetings.managerAfterDays', page: 'meet-reminders', section: 'یادآوری اقدام‌ها', label: 'چند روز پس از موعد، مدیرِ مسئول باخبر شود', kind: 'number', min: 0, max: 90, unit: 'روز', zero: 'مدیر باخبر نمی‌شود' },
  { key: 'meetings.lateWindowDays', page: 'meet-reminders', section: 'یادآوری اقدام‌ها', label: 'تا چند روز پس از موعد یادآوری ادامه یابد', hint: 'پس از آن یادآوری خودکار نمی‌رود؛ اقدام در «پیگیری» عقب‌افتاده می‌ماند.', kind: 'number', min: 1, max: 365, unit: 'روز' },
  { key: 'meetings.lateFinalizeDays', page: 'meet-reminders', section: 'یادآوری اقدام‌ها', label: 'موعدِ گذشته هنگام نهایی شدن: امروز به‌اضافهٔ', hint: 'اقدامی که موعدش پیش از نهایی شدن صورت‌جلسه گذشته، این مهلت را می‌گیرد؛ موعد اول در سابقه می‌ماند.', kind: 'number', min: 1, max: 60, unit: 'روز' },
  { key: 'meetings.skipHolidays', page: 'meet-reminders', section: 'همهٔ یادآوری‌ها', label: 'جمعه و روز تعطیل یادآوری نرود', hint: 'روز کاری بعد فرستاده می‌شود.', keywords: 'تعطیلی', kind: 'toggle' },
  { key: 'meetings.email', page: 'meet-reminders', section: 'همهٔ یادآوری‌ها', label: 'اعلان‌ها ایمیل هم بشوند', keywords: 'ایمیل', kind: 'toggle' },
  { key: 'meetings.meetingReminderDays', page: 'meet-reminders', section: 'همهٔ یادآوری‌ها', label: 'چند روز پیش از جلسه، دعوت‌شدگان یادآوری شوند', hint: 'ساعتش همان ساعت یادآوری‌هاست.', keywords: 'دعوت', kind: 'number', min: 0, max: 14, unit: 'روز', zero: 'بدون یادآوری' },
  { key: 'meetings.approvalDays', page: 'meet-approval', section: 'تأیید صورت‌جلسه', label: 'مهلت تأیید حاضران', hint: 'پس از آن، سکوت یعنی تأیید.', kind: 'number', min: 0, max: 30, unit: 'روز', zero: 'همان روز' },
  { key: 'meetings.requireEvidence', page: 'meet-approval', section: 'تأیید صورت‌جلسه', label: 'برای «انجام شد» پیوست مدرک لازم باشد', keywords: 'مدرک پیوست', kind: 'toggle' },
  { key: 'meetings.ownersSeeMinutes', page: 'meet-approval', section: 'تأیید صورت‌جلسه', label: 'مسئولِ اقدامی که در جلسه نبوده، کل صورت‌جلسه را ببیند', keywords: 'دسترسی دیدن', kind: 'toggle' },
  { key: 'meetings.freeExtensions', page: 'meet-approval', section: 'تمدید موعد', label: 'چند تمدید بدون تأیید دبیر', hint: 'از تمدید بعدی، دبیر باید تاریخ تازه را تأیید کند.', kind: 'number', min: 0, max: 10, unit: 'بار', zero: 'همه با تأیید دبیر' },
  { key: 'meetings.extensionReminders', page: 'meet-approval', section: 'تمدید موعد', label: 'هر روز تمدیدهای منتظر تأیید به دبیر یادآوری شود', kind: 'toggle' },
  { key: 'meetings.extensionEscalateDays', page: 'meet-approval', section: 'تمدید موعد', label: 'تمدید منتظر تأیید: پس از چند روز رئیس جلسه هم باخبر شود', kind: 'number', min: 0, max: 30, unit: 'روز', zero: 'فقط دبیر یادآوری می‌گیرد' },
  { key: 'meetings.internalNumberFormat', page: 'meet-numbers', section: 'شماره‌گذاری', label: 'شمارهٔ جلسه‌های داخلی', keywords: 'قالب شماره', kind: 'custom' },
  { key: 'meetings.externalNumberFormat', page: 'meet-numbers', section: 'شماره‌گذاری', label: 'شمارهٔ جلسه‌های خارجی', keywords: 'قالب شماره', kind: 'custom' },
  { key: 'meetings.numberPerBranch', page: 'meet-numbers', section: 'شماره‌گذاری', label: 'هر شعبه (محل برگزاری) شمارهٔ جدای خودش را داشته باشد', hint: 'شمارهٔ جلسه وقتی داده می‌شود که صورت‌جلسه برای تأیید فرستاده، نهایی یا دعوتش فرستاده شود؛ پیش‌نویس شماره ندارد.', keywords: 'شعبه', kind: 'toggle' },
  { key: 'meetings.carryOverMeetings', page: 'meet-numbers', section: 'سری جلسات و سوابق', label: 'اقدام‌های باز چند جلسهٔ قبلی سری به جلسهٔ تازه بیاید', keywords: 'سری کمیته پیگیری', kind: 'number', min: 0, max: 50, unit: 'جلسه', zero: 'همهٔ جلسه‌های قبلی' },
  { key: 'meetings.importUndoDays', page: 'meet-numbers', section: 'سری جلسات و سوابق', label: 'تا چند روز بتوان ورود سوابق را برگرداند', keywords: 'اکسل ورود سوابق', kind: 'number', min: 1, max: 90, unit: 'روز' },
  { key: 'meetings.digestEnabled', page: 'meet-digest', section: 'زمان', label: 'هر هفته خلاصهٔ اقدام‌های باز و عقب‌افتاده فرستاده شود', keywords: 'گزارش هفتگی', kind: 'toggle' },
  { key: 'meetings.digestWeekday', onlyWith: 'meetings.digestEnabled', page: 'meet-digest', section: 'زمان', label: 'روز فرستادن خلاصه', kind: 'select', options: WEEKDAYS.map((label, id) => ({ id, label })) },
  { key: 'meetings.digestHour', onlyWith: 'meetings.digestEnabled', page: 'meet-digest', section: 'زمان', label: 'از ساعت', kind: 'select', options: hours },
  { key: 'meetings.dueSoonDays', page: 'meet-digest', section: 'زمان', label: '«موعد نزدیک» یعنی تا چند روز آینده', hint: 'در خلاصهٔ هفتگی و گزارش‌ها.', kind: 'number', min: 1, max: 60, unit: 'روز' },
  { key: 'meetings.digestSecretaries', onlyWith: 'meetings.digestEnabled', page: 'meet-digest', section: 'گیرنده‌ها', label: 'دبیران (اقدام‌های جلسه‌های خودشان)', keywords: 'خلاصه هفتگی گیرنده', kind: 'toggle' },
  { key: 'meetings.digestManagers', onlyWith: 'meetings.digestEnabled', page: 'meet-digest', section: 'گیرنده‌ها', label: 'مدیران (اقدام‌های همکارانشان)', keywords: 'خلاصه هفتگی گیرنده', kind: 'toggle' },
  { key: 'meetings.digestAdmins', onlyWith: 'meetings.digestEnabled', page: 'meet-digest', section: 'گیرنده‌ها', label: 'مسئول صورت‌جلسات (همهٔ جلسه‌ها)', keywords: 'خلاصه هفتگی گیرنده', kind: 'toggle' },
  { key: 'meetings.screenFollowUp', page: 'meet-screen', label: 'زیر «پیگیری جلسه‌های قبل» چه بیاید', hint: 'جلسه‌های محرمانهٔ دیگر هیچ‌وقت روی صفحه نمی‌آیند.', keywords: 'تلویزیون نمایشگر', kind: 'select', options: SCREEN_FOLLOW_UPS },
  { key: 'meetings.screenRotateSeconds', page: 'meet-screen', label: 'هر صفحه چند ثانیه بماند', hint: 'برای فهرست‌های بلند و حالت «خودکار».', keywords: 'تلویزیون نمایشگر', kind: 'number', min: 5, max: 600, unit: 'ثانیه' },
  { key: 'meetings.screenRowsPerPage', page: 'meet-screen', label: 'چند ردیف اقدام در هر صفحه', keywords: 'تلویزیون نمایشگر', kind: 'number', min: 3, max: 20, unit: 'ردیف' },
  { key: 'meetings.screenHours', page: 'meet-screen', label: 'تلویزیون تا چند ساعت وصل بماند', hint: 'پس از آن کد تازه نشان می‌دهد.', keywords: 'نمایشگر کد', kind: 'number', min: 1, max: 72, unit: 'ساعت' },
  { key: 'meetings.screenShowOwners', page: 'meet-screen', label: 'نام مسئول هر اقدام روی صفحه نشان داده شود', keywords: 'تلویزیون نمایشگر', kind: 'toggle' },
  { key: 'meetings.ocr', page: 'meet-ocr', label: 'اسکن‌ها و عکس‌های پیوست خوانده شوند', hint: 'روی همین سرور و بدون اینترنت خوانده می‌شوند تا جست‌وجو کلمه‌های آن‌ها را هم پیدا کند.', keywords: 'OCR Tesseract اسکن متن', kind: 'toggle' },
  { key: 'meetings.ocrLanguages', onlyWith: 'meetings.ocr', page: 'meet-ocr', label: 'زبان‌ها', hint: 'فارسی تنها بهتر خوانده می‌شود: fas. برای متن انگلیسی: fas+eng.', keywords: 'OCR Tesseract', kind: 'text', max: 60, ltr: true },
  { key: 'meetings.ocrMaxPages', onlyWith: 'meetings.ocr', page: 'meet-ocr', label: 'حداکثر صفحه از هر PDF', keywords: 'OCR', kind: 'number', min: 1, max: 200, unit: 'صفحه' },
  { key: 'meetings.ocrDpi', onlyWith: 'meetings.ocr', page: 'meet-ocr', label: 'دقت تصویر صفحه‌ها', hint: 'بیشتر یعنی نوشتهٔ ریز بهتر خوانده می‌شود، ولی کندتر.', keywords: 'OCR DPI', kind: 'number', min: 100, max: 600, unit: 'DPI' },
  { key: 'meetings.ocrPageTimeout', onlyWith: 'meetings.ocr', page: 'meet-ocr', label: 'مهلت خواندن هر صفحه', keywords: 'OCR', kind: 'number', min: 10, max: 900, unit: 'ثانیه' },
  { key: 'meetings.ocrMinConfidence', onlyWith: 'meetings.ocr', page: 'meet-ocr', label: 'کمترین اطمینان برای هر کلمه', hint: 'کلمه‌ای که با اطمینان کمتر خوانده شود کنار می‌رود.', keywords: 'OCR', kind: 'number', min: 0, max: 95, unit: 'درصد' },
  { key: 'meetings.ocrMinSure', onlyWith: 'meetings.ocr', page: 'meet-ocr', label: 'کمترین سهم کلمه‌های مطمئن در صفحه', hint: 'صفحه‌ای که کمتر از این باشد دست‌نویس حساب می‌شود و کنار می‌رود.', keywords: 'OCR دست‌نویس', kind: 'number', min: 0, max: 95, unit: 'درصد' },

  // ارتباطات و فرهنگ
  { key: 'portal.newsCategories', page: 'categories', label: 'دسته‌های اخبار و اطلاعیه‌ها', hint: 'فیلترهای صفحهٔ اخبار.', keywords: 'دسته خبر اطلاعیه بخشنامه', kind: 'custom' },
  { key: 'portal.documentCategories', page: 'categories', label: 'دسته‌های اسناد و فرم‌ها', hint: 'گروه‌بندی کتابخانهٔ اسناد.', keywords: 'دسته سند آیین‌نامه', kind: 'custom' },
  { key: 'portal.trainingCategories', page: 'categories', label: 'دسته‌های دوره‌های آموزشی', hint: 'فیلترهای صفحهٔ آموزش.', keywords: 'دسته دوره آموزش', kind: 'custom' },
  { key: 'portal.suggestionBoxNames', page: 'boxes', label: 'نام صندوق‌ها و گیرندهٔ هر کدام', keywords: 'صندوق انتقاد پیشنهاد مدیریت مدیرعامل منابع انسانی', kind: 'custom' },
  { key: 'portal.foundingDate', page: 'occasions', section: 'سالگرد تأسیس شرکت', label: 'تاریخ تأسیس', hint: 'هر سال در این روز پیام زیر بالای داشبورد همه می‌آید و ساعت ۸ صبح برای همه اعلان می‌رود. خالی یعنی هیچ‌کدام.', keywords: 'سالگرد تأسیس تولد شرکت', kind: 'custom' },
  { key: 'portal.foundingMessage', page: 'occasions', section: 'سالگرد تأسیس شرکت', label: 'متن پیام سالگرد', hint: 'اگر خالی بماند، متن پیش‌فرض با تعداد سال‌ها استفاده می‌شود.', keywords: 'سالگرد تأسیس تبریک', kind: 'custom' },
  { key: 'portal.firstWeekSteps', page: 'occasions', section: '«هفتهٔ اول من» برای همکار تازه', label: 'مرحله‌های اضافه', hint: `همکار تازه روی داشبوردش فهرست کوتاهی از کارهای روزهای اول می‌بیند؛ این مرحله‌ها آخر همان فهرست می‌آیند. هر خط یک مرحله، حداکثر ${toPersianDigits(FIRST_WEEK_EXTRA_MAX)}.`, keywords: 'هفته اول همکار جدید تازه ورود آشنایی', kind: 'lines', count: FIRST_WEEK_EXTRA_MAX, max: FIRST_WEEK_EXTRA_LENGTH },
  { key: 'portal.kudosEmojis', page: 'emojis', label: 'ایموجی‌های همکاران آنلاین', keywords: 'ایموجی آنلاین گل تشکر شکلک', kind: 'custom' },

  // اتصال‌ها
  { key: 'rahkaran.autoDeactivate', page: 'rahkaran', label: 'غیرفعال کردن خودکار همکارانی که در راهکاران نیستند', keywords: 'خروج ترک کار حساب', kind: 'toggle' },
  { key: 'rahkaran.graceDays', onlyWith: 'rahkaran.autoDeactivate', page: 'rahkaran', label: 'مهلت پیش از غیرفعال شدن', hint: 'از اولین همگام‌سازی‌ای که همکار در آن نبود؛ همان روز به مدیران خبر داده می‌شود.', kind: 'number', ...RAHKARAN_LIMITS.graceDays, unit: 'روز' },
  { key: 'rahkaran.maxPeople', onlyWith: 'rahkaran.autoDeactivate', page: 'rahkaran', label: 'حداکثر چند نفر هم‌زمان', hint: 'اگر بیشتر از این تعداد یک‌باره نباشند، خطای راهکاران حساب می‌شود و کسی غیرفعال نمی‌شود.', kind: 'number', ...RAHKARAN_LIMITS.maxPeople, unit: 'نفر' },
  { key: 'rahkaran.maxDropPercent', onlyWith: 'rahkaran.autoDeactivate', page: 'rahkaran', label: 'حداکثر کوتاه شدن فهرست', hint: 'اگر فهرست راهکاران بیشتر از این کوتاه شده باشد، کسی غیرفعال نمی‌شود.', kind: 'number', ...RAHKARAN_LIMITS.maxDropPercent, unit: 'درصد' },
  { key: 'systems.systems', page: 'systems', label: 'لینک سامانه‌ها', keywords: 'CRM اتوماسیون سامانه لینک میان‌بر', kind: 'custom' },
];

const BY_KEY = new Map(SETTING_FIELDS.map((f) => [f.key, f]));
export const settingField = (key: string) => BY_KEY.get(key);
export const fieldsOf = (page: SettingsPageId) => SETTING_FIELDS.filter((f) => f.page === page);

// ——— Defaults ———

const DEFAULTS: Partial<Record<SettingsScopeId, object>> = {
  portal: { guestAccess: true, guestDirectory: false, dashboardCards: {}, dashboardDefaultOrder: [], logoUrl: '', foundingMessage: '', suggestionBoxNames: allBoxNames({}), kudosEmojis: DEFAULT_KUDOS_EMOJIS },
  hr: DEFAULT_HR_SETTINGS,
  recruitment: DEFAULT_RECRUITMENT_SETTINGS,
  meetings: DEFAULT_MEETING_SETTINGS,
  rahkaran: DEFAULT_RAHKARAN_SETTINGS,
};
/** People have no default, and neither have the organisation's own lists. */
const WITHOUT_DEFAULT = new Set(['recruitment.committees', 'recruitment.itPersonId', 'recruitment.deputies', 'recruitment.publicUrl', 'hr.attendanceUrl', 'hr.insurancePlans']);

/** The value a setting starts with; undefined where there is none to go back to. */
export function defaultSetting(key: string): unknown {
  if (WITHOUT_DEFAULT.has(key)) return undefined;
  const values = DEFAULTS[scopeOf(key)] as Record<string, unknown> | undefined;
  return values?.[key.slice(key.indexOf('.') + 1)];
}

// ——— Comparing and wording values ———

/** Equal as stored: the order of an object's keys does not matter (jsonb does not keep it). */
export function sameSetting(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameSetting(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((k) => sameSetting((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}

/** A value in words, for the default beside a changed setting and for the change history. */
export function settingText(field: SettingField, value: unknown, nameOf: (id: string) => string = () => 'همکار'): string {
  switch (field.kind) {
    case 'toggle':
      return value ? 'روشن' : 'خاموش';
    case 'number':
      return value === 0 && field.zero ? field.zero : `${toPersianDigits(Number(value))}${field.unit ? ` ${field.unit}` : ''}`;
    case 'days':
      return (value as number[]).map((n) => toPersianDigits(n)).join('، ') || 'هیچ روز';
    case 'select':
      return field.options.find((o) => o.id === value)?.label ?? String(value ?? '');
    case 'text':
      return String(value ?? '') || 'خالی';
    case 'lines':
      return (value as string[]).join('، ') || 'خالی';
    case 'people':
      return (value as string[]).map(nameOf).join('، ') || 'هیچ‌کس';
    case 'custom':
      if (typeof value === 'string') return value || 'خالی';
      return Array.isArray(value) ? `${toPersianDigits(value.length)} مورد` : '';
  }
}

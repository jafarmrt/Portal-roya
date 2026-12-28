import { DEFAULT_HR_SETTINGS, LIST_DAY_MAX, LIST_DAYS_MAX, MAX_PER_MONTH_LIMIT, PROBATION_MONTHS_MAX } from './hrServices.js';
import { INSURANCE_PLANS_MAX, INSURANCE_TEXT_MAX } from './hrInsurance.js';
import { DEFAULT_MEETING_SETTINGS, SCREEN_FOLLOW_UPS, WEEKDAYS } from './meetings.js';
import { DEFAULT_RECRUITMENT_SETTINGS, REMIND_DAYS_MAX } from './recruitment.js';
import { SOURCE_MAX, SOURCES_MAX } from './candidates.js';
import { RETENTION_YEARS_MAX, RETENTION_YEARS_MIN } from './hiring.js';
import { LINK_DAYS_MAX } from './orgResume.js';
import { DEFAULT_RAHKARAN_SETTINGS, RAHKARAN_LIMITS } from './rahkaran.js';
import { CRM_LIMITS, DEFAULT_CRM_SETTINGS } from './crm.js';
import { DEFAULT_SALES_SETTINGS, MEASURE_LABELS, MEASURES, SALES_LIMITS } from './sales.js';
import { FEATURE_STATES, FEATURES, type FeatureState, isOfHomePage } from './features.js';
import { DEFAULT_KUDOS_EMOJIS } from './kudos.js';
import { gridOf } from './dashboardGrid.js';
import { DEFAULT_FIXED, DEFAULT_LAYOUTS, HOME_ROWS } from './homeCards.js';
import { allBoxNames } from './suggestions.js';
import { FIRST_WEEK_EXTRA_LENGTH, FIRST_WEEK_EXTRA_MAX } from './firstWeek.js';
import { toPersianDigits } from './jalali.js';
import { scopeOf, type SettingsPageId, type SettingsScopeId } from './settingsPages.js';

// «مرکز تنظیمات»: every setting of the portal, described once. The page draws its controls from this list,
// the search box looks in it, the server names and words each change with it, and the change history can put
// an old value back because every setting has a key. A new setting is one more line here.

export * from './settingsPages.js';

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

/** The settings of the home page by role («خانهٔ تازه بر اساس نقش»). */
const OF_ROLE_HOME: readonly string[] = ['feature.roleHome', 'portal.homeLayouts', 'portal.homeFixed', 'portal.homeRows'];

/**
 * Whether the settings show a field. The cards have a switch each, so the switch that replaces the whole page is not
 * offered any more: it and its arrangements are shown only where it was left on or in preview, to be switched off.
 */
export const isOffered = (key: string, roleHome: FeatureState) => roleHome !== 'off' || !OF_ROLE_HOME.includes(key);

const FEATURE_FIELDS: SettingField[] = FEATURES.filter((f) => f.key !== 'suggestions').map((f) => ({
  key: `feature.${f.key}`,
  page: 'group' in f ? 'boxes' : isOfHomePage(f.key) ? 'dashboard' : 'features',
  label: f.label,
  hint: f.hint,
  keywords: 'روشن خاموش پیش‌نمایش امکانات بخش منو',
  kind: 'select',
  options: FEATURE_STATES,
}));

export const SETTING_FIELDS: readonly SettingField[] = [
  // سازمان و نقش‌ها
  { key: 'portal.departments', page: 'unit-list', label: 'واحدهای سازمانی', keywords: 'واحد دپارتمان بخش فهرست تغییر نام ادغام', kind: 'custom' },
  { key: 'portal.locations', page: 'locations', label: 'محل‌های استقرار', keywords: 'محل شعبه انبار طبقه دفتر شیراز مشهد', kind: 'custom' },

  // کاربران و دسترسی
  { key: 'portal.guestAccess', page: 'guest', section: 'دسترسی مهمان (بدون ورود)', label: 'نمایش پرتال به کاربران واردنشده', hint: 'اخبار و اطلاعیه‌های عمومی، نظرسنجی‌ها (بدون پاسخ‌های متنی)، اسناد، آموزش، تقویم و سامانه‌ها.', keywords: 'مهمان بدون ورود عمومی', kind: 'toggle' },
  { key: 'portal.guestDirectory', onlyWith: 'portal.guestAccess', page: 'guest', section: 'دسترسی مهمان (بدون ورود)', label: 'نمایش دفتر تلفن و چارت سازمانی به مهمان', hint: 'نام، سمت، واحد، داخلی و ایمیل همکاران و کارت‌های تولد و خوش‌آمد. شمارهٔ همراه و نام کاربری هرگز نشان داده نمی‌شود.', keywords: 'مهمان دفتر تلفن چارت', kind: 'toggle' },
  { key: 'portal.sessionDays', page: 'guest', section: 'مدت ورود', label: 'خروج خودکار پس از چند روز استفاده نکردن', hint: 'هر بار که همکار پرتال را باز می‌کند این مدت از نو شروع می‌شود. ورودهای فعلی با همان مدت قبلی می‌مانند تا نوبت تمدیدشان برسد.', keywords: 'مهلت خروج نشست ورود لاگین سشن', kind: 'number', min: 1, max: 365, unit: 'روز' },

  // منو، داشبورد و امکانات
  { key: 'portal.menu', page: 'menu-builder', label: 'منوی پرتال', hint: 'ترتیب، نام، گروه و نمایش گزینه‌ها.', keywords: 'منو ترتیب نام گروه پنهان', kind: 'custom' },
  ...FEATURE_FIELDS,
  { key: 'pilot.roles', page: 'pilot', label: 'سطح‌های دسترسی گروه آزمایشی', keywords: 'پایلوت پیش‌نمایش آزمایش', kind: 'custom' },
  { key: 'pilot.people', page: 'pilot', label: 'همکاران گروه آزمایشی', keywords: 'پایلوت پیش‌نمایش آزمایش', kind: 'people', count: 300 },
  { key: 'portal.homeLayouts', page: 'dashboard', label: 'خانهٔ هر نقش', hint: 'کارت‌ها و ترتیب آن‌ها برای هر میز.', keywords: 'داشبورد خانه میز فروش نقش چیدمان کارت', kind: 'custom' },
  { key: 'portal.homeFixed', page: 'dashboard', label: 'کارت‌هایی که هیچ‌کس نمی‌تواند پنهان کند', keywords: 'داشبورد خانه ثابت اجباری سازمان', kind: 'custom' },
  { key: 'portal.homeRows', page: 'dashboard', label: 'چند ردیف کارت پیش از «کارت‌های بیشتر»', hint: 'روی رایانه؛ کمتر یعنی خانهٔ کوتاه‌تر.', keywords: 'داشبورد خانه ردیف کوتاه بلند', kind: 'number', min: HOME_ROWS.min, max: HOME_ROWS.max, unit: 'ردیف' },
  { key: 'portal.dashboardCards', page: 'dashboard', label: 'کارت‌های داشبورد', keywords: 'داشبورد خانه کارت تولد تقویم سامانه‌ها خوش‌آمد', kind: 'custom' },
  { key: 'portal.dashboardDefaultOrder', page: 'dashboard', label: 'ترتیب پیش‌فرض کارت‌های داشبورد', keywords: 'چیدمان داشبورد خانه جابه‌جایی', kind: 'custom' },
  { key: 'portal.dashboardDefaultGrid', page: 'dashboard', label: 'چیدمان اولیهٔ کارت‌ها', hint: 'اندازه و جای هر کارت برای همکارانی که چیدمان خودشان را ندارند.', keywords: 'چیدمان داشبورد خانه اندازه ردیف عرض یک سوم دو سوم کشیدن', kind: 'custom' },
  { key: 'portal.desks', page: 'work', label: 'میزهای نقش در منو', keywords: 'میز فروش مالی انبار مدیریت پیوند سامانه لیست قیمت کاتالوگ', kind: 'custom' },
  { key: 'portal.deskExtras', page: 'work', label: 'پیوندهای جدای هر نقش در میز', keywords: 'میز فروش پروژه نمایندگی اوت‌لت نمونه پروژه نقش', kind: 'custom' },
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
  { key: 'meetings.assumedMinutes', page: 'meet-reminders', section: 'هشدار تداخل هنگام دعوت', label: 'جلسه‌ای که ساعت پایان ندارد، چند دقیقه حساب شود', hint: 'فقط وقتی به کار می‌آید که «هشدار تداخل هنگام دعوت» در «بخش‌های پرتال» روشن باشد.', keywords: 'تداخل هم‌زمان دعوت مدت', kind: 'number', min: 15, max: 480, unit: 'دقیقه' },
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
  { key: 'sales.unitsForAll', page: 'sales', section: 'چه کسی چه می‌بیند', label: 'همکاران دیگر از هر واحد فروش چه ببینند', hint: 'اعضا و مدیران هر واحد همیشه مبلغ، تعداد و درصد واحد خودشان را می‌بینند. تارگت هر نفر همیشه فقط برای خودش و مدیرانش است.', keywords: 'مبلغ درصد محرمانه', kind: 'select', options: [{ id: 'none', label: 'هیچ' }, { id: 'percent', label: 'فقط درصد' }, { id: 'amount', label: 'مبلغ، تعداد و درصد' }] },
  { key: 'sales.managers', page: 'sales', label: 'مدیر هر واحد فروش', keywords: 'مدیر واحد فروش سرپرست', kind: 'custom' },
  { key: 'sales.main', page: 'sales', section: 'نمایش', label: 'تارگت اصلی', hint: 'سازمان دو تارگت دارد و هر دو دیده می‌شوند. اصلی اول می‌آید و لحظه‌های جشن با آن حساب می‌شوند.', keywords: 'مبلغ تعداد ریالی عددی دو تارگت', kind: 'select', options: MEASURES.map((id) => ({ id, label: MEASURE_LABELS[id] })) },
  { key: 'sales.currency', page: 'sales', section: 'نمایش', label: 'واحد پول', hint: 'راهکاران ریالی است؛ پرتال تبدیل می‌کند.', keywords: 'تومان ریال', kind: 'select', options: [{ id: 'toman', label: 'تومان' }, { id: 'rial', label: 'ریال' }] },
  { key: 'sales.tolerance', page: 'sales', section: 'نمایش', label: 'تا چند درصد اختلاف «طبق برنامه» باشد', hint: 'بیشتر از این، «جلوتر از برنامه» یا «عقب‌تر از برنامه» است.', keywords: 'عقب جلو برنامه', kind: 'number', ...SALES_LIMITS.tolerance, unit: 'درصد' },
  { key: 'sales.powerBiUrl', page: 'sales', section: 'نمایش', label: 'لینک گزارش Power BI', hint: 'در صفحهٔ «تارگت فروش» برای جزئیات بیشتر می‌آید.', keywords: 'Power BI پاور بی آی گزارش', kind: 'text', max: 500, ltr: true, placeholder: 'https://' },
  { key: 'sales.sample', page: 'sales', section: 'نمایش', label: 'عددهای نمونه تا وصل شدن راهکاران', hint: 'فقط ادمین، فقط وقتی «تارگت فروش» در پیش‌نمایش است و ویوها هنوز تنظیم نشده‌اند. روی هر کارت «نمونه» نوشته می‌شود.', keywords: 'آزمایشی نمونه ساختگی', kind: 'toggle' },
  { key: 'sales.moments', page: 'sales', section: 'لحظه‌های جشن', label: 'رسیدن شرکت و واحدها به تارگت ماه', hint: 'یک اعلان و یک خط روی کارت‌ها تا سه روز. رسیدن هر نفر به تارگتش فقط به خودش گفته می‌شود.', keywords: 'تبریک جشن اعلان', kind: 'select', options: [{ id: 'steps', label: 'در ۵۰٪، ۷۵٪ و ۱۰۰٪' }, { id: 'full', label: 'فقط در ۱۰۰٪' }, { id: 'off', label: 'خاموش' }] },
  { key: 'sales.momentsFor', page: 'sales', section: 'لحظه‌های جشن', label: 'جشن هر واحد برای چه کسانی', keywords: 'تبریک جشن اعلان همه', kind: 'select', options: [{ id: 'unit', label: 'اعضا و مدیران همان واحد' }, { id: 'all', label: 'همهٔ همکاران' }] },
  { key: 'sales.everyMinutes', page: 'sales', section: 'خواندن از راهکاران', label: 'در طول روز، هر چند دقیقه', hint: 'دو ماه اخیر دوباره خوانده می‌شود؛ هر شب هم یک بار همه‌چیز.', keywords: 'همگام‌سازی زمان‌بندی ساعت', kind: 'number', ...SALES_LIMITS.everyMinutes, unit: 'دقیقه' },
  { key: 'sales.fromHour', page: 'sales', section: 'خواندن از راهکاران', label: 'از ساعت', keywords: 'همگام‌سازی زمان‌بندی', kind: 'select', options: hours },
  { key: 'sales.toHour', page: 'sales', section: 'خواندن از راهکاران', label: 'تا ساعت', keywords: 'همگام‌سازی زمان‌بندی', kind: 'select', options: hours },
  { key: 'sales.staleHours', page: 'sales', section: 'خواندن از راهکاران', label: 'عدد کهنه پس از چند ساعت پنهان شود', hint: 'اگر راهکاران در دسترس نباشد، آخرین عدد با ساعتش می‌ماند؛ پس از این مدت کارت‌ها پنهان می‌شوند و به ادمین خبر داده می‌شود.', keywords: 'قطع کهنه قدیمی', kind: 'number', ...SALES_LIMITS.staleHours, unit: 'ساعت' },
  { key: 'crm.sources', page: 'crm', label: 'چه چیزی از CRM خوانده شود', keywords: 'فیلد کار تماس جلسه سرنخ موضوع تاریخ مسئول وضعیت', kind: 'custom' },
  { key: 'crm.links', page: 'crm', label: 'هر کاربر CRM کدام همکار است', keywords: 'کاربر فروشنده وصل', kind: 'custom' },
  { key: 'crm.pastDays', page: 'crm', section: 'نمایش', label: 'عقب‌افتاده‌ها و سرنخ‌ها تا چند روز قبل', hint: 'قدیمی‌تر از این در پرتال نمی‌آید و فقط در CRM می‌ماند.', keywords: 'عقب‌افتاده قدیمی', kind: 'number', ...CRM_LIMITS.pastDays, unit: 'روز' },
  { key: 'crm.aheadDays', page: 'crm', section: 'نمایش', label: 'پیگیری‌های چند روز آینده', keywords: 'روزهای بعد آینده', kind: 'number', ...CRM_LIMITS.aheadDays, unit: 'روز' },
  { key: 'crm.recordUrl', page: 'crm', section: 'نمایش', label: 'آدرس باز کردن هر مورد در CRM', hint: 'آدرس یک رکورد را از مرورگر بردارید و به جای شناسه‌اش {id} و به جای نام بخش {module} بگذارید. خالی یعنی بدون لینک.', keywords: 'لینک رکورد', kind: 'text', max: 500, ltr: true, placeholder: 'https://' },
  { key: 'crm.sample', page: 'crm', section: 'نمایش', label: 'ردیف‌های نمونه تا وصل شدن CRM', hint: 'فقط ادمین، فقط وقتی «پیگیری مشتریان» در پیش‌نمایش است و CRM هنوز تنظیم نشده است.', keywords: 'آزمایشی نمونه ساختگی', kind: 'toggle' },
  { key: 'crm.everyMinutes', page: 'crm', section: 'زمان خواندن', label: 'هر چند دقیقه', keywords: 'همگام‌سازی زمان‌بندی', kind: 'number', ...CRM_LIMITS.everyMinutes, unit: 'دقیقه' },
  { key: 'crm.fromHour', page: 'crm', section: 'زمان خواندن', label: 'از ساعت', keywords: 'همگام‌سازی زمان‌بندی', kind: 'select', options: hours },
  { key: 'crm.toHour', page: 'crm', section: 'زمان خواندن', label: 'تا ساعت', keywords: 'همگام‌سازی زمان‌بندی', kind: 'select', options: hours },
  { key: 'crm.staleHours', page: 'crm', section: 'زمان خواندن', label: 'فهرست کهنه پس از چند ساعت پنهان شود', hint: 'اگر CRM جواب ندهد، آخرین فهرست با ساعتش می‌ماند تا این مدت بگذرد.', keywords: 'قطع کهنه قدیمی', kind: 'number', ...CRM_LIMITS.staleHours, unit: 'ساعت' },
  { key: 'systems.systems', page: 'systems', label: 'لینک سامانه‌ها', keywords: 'CRM اتوماسیون سامانه لینک میان‌بر', kind: 'custom' },
];

const BY_KEY = new Map(SETTING_FIELDS.map((f) => [f.key, f]));
export const settingField = (key: string) => BY_KEY.get(key);
export const fieldsOf = (page: SettingsPageId) => SETTING_FIELDS.filter((f) => f.page === page);

// ——— Defaults ———

const DEFAULTS: Partial<Record<SettingsScopeId, object>> = {
  portal: { guestAccess: true, guestDirectory: false, dashboardCards: {}, dashboardDefaultOrder: [], dashboardDefaultGrid: gridOf(), homeLayouts: DEFAULT_LAYOUTS, homeFixed: DEFAULT_FIXED, homeRows: HOME_ROWS.default, logoUrl: '', foundingMessage: '', suggestionBoxNames: allBoxNames({}), kudosEmojis: DEFAULT_KUDOS_EMOJIS },
  hr: DEFAULT_HR_SETTINGS,
  recruitment: DEFAULT_RECRUITMENT_SETTINGS,
  meetings: DEFAULT_MEETING_SETTINGS,
  rahkaran: DEFAULT_RAHKARAN_SETTINGS,
  sales: DEFAULT_SALES_SETTINGS,
  crm: DEFAULT_CRM_SETTINGS,
};
/** People have no default, and neither have the organisation's own lists. */
const WITHOUT_DEFAULT = new Set(['recruitment.publicUrl', 'hr.attendanceUrl', 'hr.insurancePlans']);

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

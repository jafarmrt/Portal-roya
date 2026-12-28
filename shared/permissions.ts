// Permissions are granted to roles; every user has exactly one role. The admin
// role always holds every permission and cannot be edited, so the portal can
// never be locked out of its own settings.

export const PERMISSIONS = [
  { key: 'news.manage', label: 'انتشار و مدیریت اخبار و اطلاعیه‌ها', hint: 'ثبت، ویرایش و حذف اطلاعیه‌ها، دیدن اطلاعیه‌های زمان‌بندی‌شده و آمار خوانده‌شدن' },
  { key: 'polls.manage', label: 'مدیریت نظرسنجی‌ها', hint: 'ایجاد، بستن و حذف نظرسنجی‌ها و دیدن نظرسنجی همهٔ واحدها' },
  { key: 'trainings.manage', label: 'مدیریت دوره‌های آموزشی', hint: 'ثبت و حذف دوره‌ها' },
  { key: 'calendar.manage', label: 'مدیریت تقویم', hint: 'ثبت رویداد و تعیین تعطیلات سازمانی' },
  { key: 'documents.manage', label: 'مدیریت اسناد، فرم‌ها و راهنماها', hint: 'بارگذاری، نسخهٔ جدید و حذف اسناد؛ نوشتن و ویرایش راهنماها' },
  { key: 'systems.manage', label: 'مدیریت لینک سامانه‌ها', hint: 'افزودن و ویرایش لینک سامانه‌های سازمانی' },
  { key: 'comments.moderate', label: 'مدیریت پیام‌های همکاران', hint: 'حذف پیام‌های تبریک تولد و خوش‌آمدگویی' },
  { key: 'reports.view', label: 'مشاهدهٔ گزارش‌ها', hint: 'گزارش مشارکت و حال‌وهوای کلی سازمان (روند، واحدها و پرسش‌های روز؛ فقط جمع پاسخ‌ها)' },
  { key: 'users.manage', label: 'مدیریت کارکنان و حساب‌های پرتال', hint: 'صفحهٔ مدیریت کارکنان: ثبت همکار، ویرایش مشخصات، ساختن یا برداشتن حساب پرتال، تعیین سطح دسترسی، غیرفعال‌سازی و بازنشانی رمز' },
  { key: 'suggestions.management', label: 'خواندن صندوق انتقادات و پیشنهادات مدیریت', hint: 'دیدن و پاسخ دادن به پیام‌هایی که همکاران برای مدیریت می‌فرستند' },
  { key: 'suggestions.hr', label: 'خواندن صندوق انتقادات و پیشنهادات منابع انسانی', hint: 'دیدن و پاسخ دادن به پیام‌هایی که همکاران برای واحد منابع انسانی می‌فرستند' },
  { key: 'events.manage', label: 'مدیریت رویدادهای ویژه', hint: 'ساختن رویدادهایی مثل شب یلدا، تعیین تاریخ‌ها، برگزارکنندگان و هیئت داوران، و فعال کردن صفحهٔ رویداد برای همه' },
  { key: 'settings.manage', label: 'تنظیمات پرتال', hint: '«مرکز تنظیمات»: واحدها، بخش‌ها و داشبورد، مهمان، دسته‌ها، اتصال‌ها و سرور. نقش‌ها، جذب و جلسه‌ها اجازهٔ جدا دارند.' },
  { key: 'recognition.manage', label: 'مسئول برنامهٔ «سپاس»', hint: 'صفحهٔ «برنامهٔ سپاس»: ارزش‌ها، سهمیه و سقف‌های سکه، گزارش‌های همکاران و برگرداندن یک قدردانی با ذکر دلیل' },
  { key: 'recruitment.manage', label: 'مدیریت جذب و استخدام', hint: 'دیدن همهٔ درخواست‌های نیرو، ثبت درخواست برای هر واحد، لغو درخواست و بستن پست، و گروه «جذب و جامعه‌پذیری» و کمیته‌ها در «مرکز تنظیمات». تأیید هر مرحله فقط با کسانی است که در «نقش‌ها» نام برده شده‌اند.' },
  { key: 'recruitment.view', label: 'کارشناس جذب', hint: 'دیدن همهٔ درخواست‌های نیرو و گردش تأیید آن‌ها، بدون تأیید یا تغییر.' },
  { key: 'hr.manage', label: 'مدیریت اداری و منابع انسانی', hint: 'نقش‌ها، معاونت‌ها، جانشین‌ها و مساعده و بیمه در «مرکز تنظیمات»، دیدن همهٔ درخواست‌ها و بستن فهرست مساعده. تأیید هر مرحله فقط با کسانی است که در «نقش‌ها» نام برده شده‌اند.' },
  { key: 'hr.prepare', label: 'کارشناس اداری و منابع انسانی', hint: 'دیدن همهٔ درخواست‌های اداری و فرم‌های مدیران، فرستادن فرم برای همهٔ واحدها و بستن فهرست مساعده. فرم «تغییر حقوق» و فرم‌های محرمانه را نشان نمی‌دهد، و به‌جای مدیر منابع انسانی تأیید یا لغو نمی‌کند.' },
  { key: 'forms.manage', label: 'ساخت و ویرایش فرم‌ها', hint: '«فرم‌ساز» در «اداری و منابع انسانی»: ساختن فرم تازه، تعیین فیلدها و مسیر تأیید، و انتشار آن. درخواست‌های دیگران را نشان نمی‌دهد. مدیر اداری و منابع انسانی این دسترسی را بدون این گزینه هم دارد.' },
  { key: 'meetings.manage', label: 'مسئول صورت‌جلسات', hint: 'تنظیمات «صورت‌جلسات» (یادآوری‌ها، تمدید، مهلت تأیید، شماره‌گذاری)، دیدن همهٔ جلسات غیرمحرمانه و پیگیری مصوباتشان، و ورود صورت‌جلسات قبلی از اکسل. جلسه‌های محرمانه را فقط اهل همان جلسه می‌بینند.' },
  { key: 'sales.view', label: 'مشاهدهٔ تارگت همهٔ واحدها', hint: '«تارگت فروش»: مبلغ تارگت و فروش همهٔ واحدهای فروش و همهٔ فروشنده‌ها؛ برای مدیر فروش و مدیرعامل. هر کس بدون این دسترسی فقط تارگت خودش، واحدش و همکاران زیر نظرش را می‌بیند.' },
  { key: 'mood.manage', label: 'مسئول «شروع روز»', hint: 'صفحهٔ «برنامهٔ شروع روز»: بانک پرسش‌های روز. پاسخ هیچ همکاری را نمی‌بیند.' },
] as const;

export type Permission = (typeof PERMISSIONS)[number]['key'];

export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.key);

export const ADMIN_ROLE_ID = 'admin';
export const MANAGER_ROLE_ID = 'manager';
export const DEFAULT_ROLE_ID = 'employee';

export function isPermission(value: string): value is Permission {
  return (ALL_PERMISSIONS as string[]).includes(value);
}

/** Effective permissions of a role: admin always has everything, unknown keys are dropped. */
export function effectivePermissions(roleId: string, stored: readonly string[]): Permission[] {
  if (roleId === ADMIN_ROLE_ID) return [...ALL_PERMISSIONS];
  return ALL_PERMISSIONS.filter((p) => stored.includes(p));
}

/**
 * Whether someone may give a role, or change the account of someone holding it: an admin always,
 * anyone else only when they hold every permission of the role themselves. So managing staff cannot
 * be used to gain more access, or to borrow it through someone else's account.
 */
export function coversRole(
  holder: { role: string; permissions: readonly string[] },
  role: { id: string; permissions: readonly string[] },
) {
  if (holder.role === ADMIN_ROLE_ID) return true;
  if (role.id === ADMIN_ROLE_ID) return false;
  return effectivePermissions(role.id, role.permissions).every((p) => holder.permissions.includes(p));
}

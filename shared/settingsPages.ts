import type { Permission } from './permissions.js';

// The groups and pages of «مرکز تنظیمات» and who may open them. Apart from the settings themselves
// (shared/settingsCentre.ts), because the menu needs only this much.

// ——— Where the values live, and who may change them ———

/** The parts of the server that keep settings; the first half of every key («hr.maxPerMonth»). */
export const SETTINGS_SCOPES = {
  portal: ['settings.manage'],
  systems: ['systems.manage'],
  feature: ['settings.manage'],
  pilot: ['settings.manage'],
  hr: ['hr.manage'],
  recruitment: ['recruitment.manage'],
  meetings: ['meetings.manage'],
  rahkaran: ['users.manage'],
  sales: ['settings.manage'],
  crm: ['settings.manage'],
  /** Access levels; only the administrator changes who may do what. */
  role: [],
  /** The organisation's roles: what one is called and lets its holders do. */
  orgRole: [],
  /** Who holds a role, and what a unit is under: changed on their own pages, and put back from the history. */
  holder: ['hr.manage'],
  unit: ['settings.manage'],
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
  { id: 'units', group: 'org', label: 'واحدها', hint: 'هر واحد زیر کدام معاونت است و چه کسی مسئول آن است', keywords: 'واحد معاونت معاون شعبه مدیر واحد مسئول ساختار چارت زیر نظر', needs: ['settings.manage', 'hr.manage'] },
  { id: 'unit-list', group: 'org', label: 'فهرست واحدها', hint: 'ترتیب، تغییر نام، ادغام و حذف واحدها', keywords: 'دپارتمان بخش', needs: ['settings.manage'] },
  { id: 'locations', group: 'org', label: 'محل‌های استقرار', hint: 'شعبه، انبار یا طبقه‌ای که همکاران در آن کار می‌کنند', needs: ['settings.manage'] },
  { id: 'roles', group: 'org', label: 'نقش‌ها', hint: 'هر همکار چه نقشی دارد و چه کسی درخواست‌ها را تأیید، پرداخت یا امضا می‌کند', keywords: 'نقش سمت تأییدکننده تایید مسیر تأیید معاون کمیته رئیس دبیر فروشنده میز فهرست بررسی بدون نقش', needs: ['hr.manage'] },
  { id: 'substitutes', group: 'org', label: 'جانشین‌ها', hint: 'جانشین همکارانی که در مرخصی‌اند', keywords: 'جانشین نماینده مرخصی تفویض اختیار', needs: ['hr.manage'] },

  { id: 'access', group: 'access', label: 'جدول دسترسی', hint: 'هر سطح دسترسی چه کاری می‌تواند بکند', keywords: 'نقش سطح دسترسی مجوز اجازه ادمین کاربر', needs: [] },
  { id: 'guest', group: 'access', label: 'مهمان و مدت ورود', hint: 'دیدن پرتال بدون ورود، و اینکه هر ورود چند روز بماند', needs: ['settings.manage'] },

  { id: 'menu-builder', group: 'menu', label: 'منوساز', hint: 'ترتیب، نام، گروه و نمایش گزینه‌های منو، با پیش‌نمایش پیش از انتشار', keywords: 'منو ساز نوار گزینه گروه ترتیب نام پنهان نمایش چیدمان انتشار', needs: ['settings.manage'] },
  { id: 'features', group: 'menu', label: 'بخش‌های پرتال', hint: 'هر بخش روشن، پیش‌نمایش یا خاموش است', needs: ['settings.manage'] },
  { id: 'pilot', group: 'menu', label: 'گروه آزمایشی', hint: 'چه کسانی بخش‌های «پیش‌نمایش» را می‌بینند', needs: ['settings.manage'] },
  { id: 'dashboard', group: 'menu', label: 'صفحهٔ اول', hint: 'کارت‌ها، ترتیب آن‌ها و هر کلیدی که صفحهٔ اول را عوض می‌کند', keywords: 'داشبورد خانه کارت چیدمان ترتیب قدم به قدم منتظر من', needs: ['settings.manage'] },
  { id: 'work', group: 'menu', label: '«کار من» و میزها', hint: 'خلاصهٔ صبح، «واحد من» و پیوندهای میز هر نقش در منو', keywords: 'کار من خلاصهٔ صبح ساعت اعلان واحد من میز فروش مالی انبار منو پیوند', needs: ['settings.manage'] },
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
  { id: 'events', group: 'culture', label: 'رویدادهای ویژه', hint: 'نتیجه‌ها و آرشیو رویدادهای قبلی، و ساختن رویداد تازه', keywords: 'یلدا مسابقه جشن آرشیو نتیجه برنده رویداد نشان', needs: ['events.manage'] },
  { id: 'thanks', group: 'culture', label: 'سپاس و شروع روز', hint: 'قواعد سکه‌ها، ارزش‌ها و پرسش‌های روز', keywords: 'سکه ارزش قدردانی حال‌وهوا پرسش روز', needs: ['recognition.manage', 'mood.manage'] },

  { id: 'connections', group: 'connections', label: 'وضعیت اتصال‌ها', hint: 'راهکاران، حساب شبکه، ایمیل، اعلان گوشی و خواندن اسکن', keywords: 'SQL Server LDAP اکتیو دایرکتوری ایمیل SMTP اعلان گوشی OCR آزمایش وصل قطع', needs: ['settings.manage', 'users.manage'] },
  { id: 'rahkaran', group: 'connections', label: 'راهکاران', hint: 'غیرفعال کردن همکارانی که در راهکاران نیستند', needs: ['users.manage'] },
  { id: 'sales', group: 'connections', label: 'تارگت فروش', hint: 'خواندن تارگت و فروش از راهکاران و اینکه هر کس چه می‌بیند', keywords: 'تارگت هدف فروش راهکاران Power BI واحد فروش مدیر فروش جشن نمونه', needs: ['settings.manage'] },
  { id: 'crm', group: 'connections', label: 'پیگیری مشتریان', hint: 'خواندن پیگیری‌ها از CRM: کدام فیلدها، و هر کاربر CRM کدام همکار است', keywords: 'CRM سرو پیگیری مشتری سرنخ تماس کار جلسه فیلد کاربر', needs: ['settings.manage'] },
  { id: 'systems', group: 'connections', label: 'سامانه‌ها', hint: 'لینک سامانه‌های سازمانی', needs: ['systems.manage'] },

  { id: 'server', group: 'server', label: 'وضعیت سرور', hint: 'نسخه، دیسک و پشتیبان‌ها', keywords: 'پشتیبان بکاپ بیرونی رمز بازیابی دیسک فضا نسخه بیلد', needs: ['settings.manage'] },
  { id: 'jobs', group: 'server', label: 'کارهای زمان‌بندی‌شده', hint: 'کارهایی که پرتال خودش انجام می‌دهد و آخرین اجرای آن‌ها', keywords: 'زمان‌بندی خودکار کرون یادآوری همگام‌سازی', needs: ['settings.manage'] },
  { id: 'errors', group: 'server', label: 'خطاها', hint: 'خطاهای سرور از آخرین روشن شدن', keywords: 'خطا لاگ مشکل', needs: ['settings.manage'] },
] as const satisfies readonly SettingsPageInfo[];
export type SettingsPageId = (typeof SETTINGS_PAGES)[number]['id'];

/** «سابقهٔ تغییرها» stands under the groups, for everyone who may change something. */
export const HISTORY_PAGE = 'history';

/** Addresses from before the centre, and those of the settings pages that moved into it. */
const OLD_ADDRESSES: Record<string, SettingsPageId> = { general: 'look', lists: 'unit-list', org: 'roles', deputies: 'units', committees: 'roles' };

export const pageInfo = (id: string | null | undefined): SettingsPageInfo | undefined => SETTINGS_PAGES.find((p) => p.id === ((id && OLD_ADDRESSES[id]) || id));
export const mayOpenPage = (page: SettingsPageInfo, viewer: SettingsViewer) => viewer.isAdmin || page.needs.some((p) => viewer.can(p));
export const visiblePages = (viewer: SettingsViewer): SettingsPageInfo[] => SETTINGS_PAGES.filter((p) => mayOpenPage(p, viewer));
/** Whether «مرکز تنظیمات» has anything for this person (the menu item's condition). */
export const settingsVisible = (viewer: SettingsViewer) => visiblePages(viewer).length > 0;

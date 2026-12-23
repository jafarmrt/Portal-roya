import type { FeatureKey } from './features.js';
import type { Permission } from './permissions.js';
import { settingsVisible } from './settingsPages.js';

// Every page («بخش») of the portal, registered in one place: its address, name, place in the menu and who
// may open it. The menu, the search box, the page itself and the switches of «امکانات» are made from this
// list. A new page is added here, and its icon and component in src/moduleIcons.tsx and src/modulePages.tsx
// (the type checker asks for both).

/** The menu's groups, in their order. Everyone has them in the same order, so colleagues can direct each other. */
export const MENU_GROUPS = [
  { id: 'home', label: 'خانه' },
  { id: 'work', label: 'کار من' },
  { id: 'desk', label: 'میز من' },
  { id: 'requests', label: 'درخواست‌ها و فرم‌ها' },
  { id: 'org', label: 'سازمان' },
  { id: 'knowledge', label: 'دانش' },
  { id: 'manage', label: 'مدیریت' },
] as const;

export type MenuGroupId = (typeof MENU_GROUPS)[number]['id'];

/**
 * Who may open a page: everyone (visitors too), visitors only when the phone book is open to them
 * («directory»), signed-in colleagues, the holders of a permission, whoever has a page of their own in
 * «مرکز تنظیمات», or the administrator. What the server answers is checked there; this decides what is offered.
 */
export type ModuleAccess = 'everyone' | 'directory' | 'signedIn' | 'settings' | 'admin' | { permission: Permission };

export interface ModuleInfo {
  /** The page's address: #id. Never changed, so links that were sent keep working. */
  id: string;
  label: string;
  /** Its name inside its group of the menu, when the group's name already says part of it. */
  menuLabel?: string;
  /** One line about it, for the search box and the phone's menu. */
  hint: string;
  /** Its group in the menu; null for a page that is reached another way (the header, a button). */
  group: MenuGroupId | null;
  access: ModuleAccess;
  /** The switch in «امکانات» it belongs to; none for a page that is always there. */
  feature?: FeatureKey;
  /** What a visitor reads in its place when it needs signing in. */
  guestNote?: string;
  /** Other words people look for it with. */
  words?: string;
}

export const MODULES = [
  { id: 'dashboard', label: 'داشبورد', menuLabel: 'خانه', hint: 'صفحهٔ اصلی و برنامهٔ امروز', group: 'home', access: 'everyone', words: 'خانه صفحه اصلی' },

  // کار من
  {
    id: 'work',
    label: 'کار من',
    menuLabel: 'منتظر من و سپرده‌ها',
    hint: 'هر چیزی که منتظر پاسخ شماست، از همهٔ بخش‌ها',
    group: 'work',
    access: 'signedIn',
    feature: 'myWork',
    guestNote: 'برای دیدن کارهای خود وارد حساب کاربری شوید.',
    words: 'کارتابل منتظر من تأیید سپرده صندوق',
  },
  {
    id: 'tasks',
    label: 'کارهای ارجاعی',
    hint: 'کارهایی که به من سپرده‌اند و کارهایی که سپرده‌ام',
    group: 'work',
    access: 'signedIn',
    feature: 'tasks',
    guestNote: 'برای دیدن کارهای ارجاعی وارد حساب کاربری شوید.',
    words: 'کار وظیفه سپردن ارجاع',
  },
  {
    id: 'meetings',
    label: 'صورت‌جلسات',
    hint: 'جلسه‌ها، مصوبه‌ها و اقدام‌های من',
    group: 'work',
    access: 'signedIn',
    feature: 'meetings',
    guestNote: 'برای دیدن صورت‌جلسات و اقدام‌های خود وارد حساب کاربری شوید.',
    words: 'جلسه مصوبه اقدام دبیر',
  },
  {
    id: 'todos',
    label: 'یادداشت‌های من',
    hint: 'یادداشت‌های شخصی با تاریخ و یادآوری',
    group: 'work',
    access: 'signedIn',
    feature: 'todos',
    guestNote: 'برای دیدن یادداشت‌های خود وارد حساب کاربری شوید.',
    words: 'یادداشت یادآوری شخصی',
  },
  { id: 'calendar', label: 'تقویم', hint: 'تعطیلات رسمی و برنامه‌های سازمانی', group: 'work', access: 'everyone', words: 'رویداد تعطیلی' },

  // میز نقش
  {
    id: 'desk',
    label: 'میز من',
    hint: 'لیست قیمت، کاتالوگ، فرم‌ها و سامانه‌های نقش شما، یک‌جا',
    group: 'desk',
    access: 'signedIn',
    feature: 'roleHome',
    guestNote: 'برای دیدن میز کار خود وارد حساب کاربری شوید.',
    words: 'میز فروش لیست قیمت کاتالوگ شرایط فروش ابزار',
  },
  {
    id: 'recruitment',
    label: 'جذب و استخدام',
    hint: 'درخواست نیرو، متقاضیان، مصاحبه و جامعه‌پذیری',
    group: 'desk',
    access: 'signedIn',
    feature: 'recruitment',
    guestNote: 'برای دیدن بخش جذب و استخدام وارد حساب کاربری شوید.',
    words: 'رزومه مصاحبه متقاضی نیرو',
  },
  {
    id: 'sales',
    label: 'تارگت فروش',
    hint: 'مسیر سال شرکت، تارگت واحد و تارگت من',
    group: 'desk',
    access: 'signedIn',
    feature: 'salesTarget',
    guestNote: 'برای دیدن تارگت فروش وارد حساب کاربری شوید.',
    words: 'تارگت هدف فروش محقق مانده واحد فروش راهکاران Power BI',
  },
  {
    id: 'followups',
    label: 'پیگیری مشتریان',
    hint: 'کارها، تماس‌ها و سرنخ‌های امروز از CRM',
    group: 'desk',
    access: 'signedIn',
    feature: 'crmFollowUps',
    guestNote: 'برای دیدن پیگیری‌ها وارد حساب کاربری شوید.',
    words: 'پیگیری مشتری CRM سرو سرنخ تماس لید',
  },

  // درخواست‌ها و فرم‌ها
  {
    id: 'hr',
    label: 'اداری و منابع انسانی',
    hint: 'مساعده، مأموریت و پیگیری درخواست‌ها',
    group: 'requests',
    access: 'signedIn',
    feature: 'hrServices',
    guestNote: 'برای فرستادن درخواست مساعده یا مأموریت وارد حساب کاربری شوید.',
    words: 'درخواست فرم کارتابل',
  },

  // سازمان
  { id: 'news', label: 'اخبار و اطلاعیه‌ها', hint: 'خبرها، اطلاعیه‌ها و بخشنامه‌ها', group: 'org', access: 'everyone', words: 'بخشنامه خبر' },
  { id: 'colleagues', label: 'دفتر تلفن', hint: 'شماره و داخلی همکاران', group: 'org', access: 'directory', words: 'همکاران داخلی پرسنل دفترچه' },
  { id: 'orgchart', label: 'چارت سازمانی', hint: 'ساختار واحدها و مدیران', group: 'org', access: 'directory' },
  { id: 'departments', label: 'واحدها', hint: 'مسئول هر واحد و کارهایی که انجام می‌دهد', group: 'org', access: 'directory', feature: 'departmentPages', words: 'واحد سازمان' },
  { id: 'polls', label: 'نظرسنجی‌ها', hint: 'مشارکت در تصمیم‌گیری‌ها', group: 'org', access: 'everyone', feature: 'polls', words: 'رأی' },
  {
    id: 'thanks',
    label: 'سپاس',
    hint: 'قدردانی از همکاران و دیوار سپاس',
    group: 'org',
    access: 'signedIn',
    feature: 'recognition',
    guestNote: 'برای دیدن قدردانی‌های خود وارد حساب کاربری شوید.',
    words: 'قدردانی سکه تشکر',
  },
  {
    id: 'suggestions',
    label: 'انتقادات و پیشنهادات',
    hint: 'پیام به مدیریت یا منابع انسانی، با نام یا ناشناس',
    group: 'org',
    access: 'signedIn',
    feature: 'suggestions',
    guestNote: 'برای فرستادن انتقاد یا پیشنهاد وارد حساب کاربری شوید.',
    words: 'صندوق انتقاد پیشنهاد ناشناس',
  },
  { id: 'event', label: 'رویداد ویژه', hint: 'صفحهٔ مناسبت‌هایی مثل شب یلدا', group: 'org', access: 'everyone', feature: 'specialEvents', words: 'یلدا مسابقه' },

  // دانش
  { id: 'documents', label: 'اسناد و فرم‌ها', hint: 'آیین‌نامه‌ها، فرم‌ها و دستورالعمل‌ها', group: 'knowledge', access: 'everyone', words: 'سند آیین‌نامه' },
  { id: 'guides', label: 'راهنماها و پرسش‌های رایج', hint: 'چطور انجامش بدهم؟ با چه کسی تماس بگیرم؟', group: 'knowledge', access: 'everyone', feature: 'guides', words: 'راهنما پرسش سؤال' },
  { id: 'training', label: 'آموزش', hint: 'دوره‌ها، ثبت‌نام و دوره‌های من', group: 'knowledge', access: 'everyone', feature: 'training', words: 'دوره کلاس' },

  // مدیریت
  { id: 'people', label: 'مدیریت کارکنان', hint: 'ثبت همکار، حساب پرتال و دسترسی', group: 'manage', access: { permission: 'users.manage' }, words: 'کاربر حساب' },
  { id: 'reports', label: 'گزارش‌ها', hint: 'اطلاع‌رسانی، مشارکت و حال‌وهوای سازمان', group: 'manage', access: { permission: 'reports.view' }, words: 'آمار' },
  { id: 'admin', label: 'تنظیمات', hint: 'همهٔ تنظیم‌های پرتال، دسترسی‌ها، اتصال‌ها و سرور', group: 'manage', access: 'settings', words: 'مرکز تنظیمات امکانات' },
  { id: 'thanks-admin', label: 'برنامهٔ سپاس', hint: 'ارزش‌ها، سهمیه و گزارش‌های «سپاس»', group: 'manage', access: { permission: 'recognition.manage' }, words: 'سکه' },
  { id: 'day-admin', label: 'برنامهٔ شروع روز', hint: 'بانک پرسش‌های روز', group: 'manage', access: { permission: 'mood.manage' }, words: 'پرسش روز' },
  { id: 'audit', label: 'تاریخچهٔ تغییرات', hint: 'چه کسی چه چیزی را عوض کرد', group: 'manage', access: 'admin', words: 'سابقه' },

  // بیرون از گروه‌ها
  { id: 'systems', label: 'سامانه‌ها', hint: 'اتوماسیون، حضور و غیاب و سامانه‌های دیگر', group: null, access: 'everyone', words: 'سامانه لینک اتوماسیون' },
  { id: 'notifications', label: 'اعلان‌های من', hint: 'همهٔ اعلان‌ها', group: null, access: 'signedIn', guestNote: 'برای دیدن اعلان‌های خود وارد حساب کاربری شوید.', words: 'زنگوله' },
  { id: 'menu', label: 'منو', hint: 'همهٔ بخش‌های پرتال', group: null, access: 'everyone', feature: 'myWork' },
  { id: 'search', label: 'جستجو', hint: 'جستجو در همهٔ پرتال', group: null, access: 'everyone' },
] as const satisfies readonly ModuleInfo[];

export type ModuleId = (typeof MODULES)[number]['id'];

const BY_ID = new Map<string, ModuleInfo>(MODULES.map((m) => [m.id, m]));

export const isModuleId = (value: string): value is ModuleId => BY_ID.has(value);

export const moduleInfo = (id: ModuleId): ModuleInfo => BY_ID.get(id)!;

/** Who is asking for a page: a visitor, or a colleague with their permissions. */
export interface ModuleViewer {
  isGuest: boolean;
  isAdmin: boolean;
  can: (permission: Permission) => boolean;
  /** Whether visitors may open the phone book. */
  guestDirectory: boolean;
}

/** Whether this person may open a page, whatever its switch in «امکانات» says. */
export function mayOpen(id: ModuleId, viewer: ModuleViewer): boolean {
  const { access } = moduleInfo(id);
  if (access === 'everyone') return true;
  if (access === 'directory') return !viewer.isGuest || viewer.guestDirectory;
  if (viewer.isGuest) return false;
  if (access === 'signedIn') return true;
  if (access === 'settings') return settingsVisible(viewer);
  if (access === 'admin') return viewer.isAdmin;
  return viewer.isAdmin || viewer.can(access.permission);
}

/** How many pages a colleague keeps at the top of the dashboard. */
export const PINNED_MAX = 5;
/** Pages that make no sense there: the dashboard itself, and what is on every page anyway. */
export const mayPin = (id: string): id is ModuleId => isModuleId(id) && !['dashboard', 'menu', 'search', 'notifications'].includes(id);

/** The switch in «امکانات» a page belongs to, and the pages of a switch. */
export const moduleFeature = (tab: string): FeatureKey | undefined => BY_ID.get(tab)?.feature;
export const modulesOf = (key: FeatureKey): ModuleId[] => MODULES.filter((m) => (m as ModuleInfo).feature === key).map((m) => m.id);

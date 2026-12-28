// Notifications on phones and computers (Web Push): the kinds a colleague can switch off one by one.
// Every kind is on until the colleague switches it off; the in-portal bell always gets everything.

export interface PushCategory {
  id: string;
  label: string;
  /** Notification types (server/notify.ts) of this kind. */
  types: string[];
}

export const PUSH_CATEGORIES: PushCategory[] = [
  { id: 'work', label: 'خلاصهٔ صبح «کار من»', types: ['work', 'morning'] },
  { id: 'tasks', label: 'کارهای ارجاعی', types: ['task'] },
  { id: 'recruitment', label: 'جذب و استخدام', types: ['recruitment'] },
  { id: 'hr', label: 'اداری و منابع انسانی', types: ['hr'] },
  { id: 'sales', label: 'تارگت فروش', types: ['sales'] },
  { id: 'notices', label: 'تابلوی اعلانات', types: ['notice'] },
  { id: 'events', label: 'رویدادهای ویژه و مسابقات', types: ['event'] },
  { id: 'news', label: 'خبرها، بخشنامه‌ها و سندها', types: ['announcement', 'document'] },
  { id: 'calendar', label: 'رویدادها و دوره‌های آموزشی', types: ['calendar', 'training'] },
  { id: 'polls', label: 'نظرسنجی‌ها', types: ['poll'] },
  { id: 'todos', label: 'یادآوری کارهای من و «شروع روز»', types: ['todo', 'dayStart'] },
  { id: 'people', label: 'تولد، همکار جدید و تبریک‌ها', types: ['birthday', 'welcome', 'kudos', 'recognition'] },
  { id: 'other', label: 'پیام‌های پرتال و انتقادات و پیشنهادات', types: ['system', 'profile', 'suggestion'] },
];

export const PUSH_CATEGORY_IDS = PUSH_CATEGORIES.map((c) => c.id);

/** The kind a notification type belongs to; types not listed go with «other». */
export const pushCategoryOf = (type: string) => PUSH_CATEGORIES.find((c) => c.types.includes(type))?.id ?? 'other';

/**
 * The kinds one notification belongs to: a morning message is of the kinds of its reminders, and of the summary
 * of «کار من» when it has that too. It goes to a device while any of them is wanted there.
 */
export const pushKinds = <T extends { type: string; linkTab?: string | null }>(n: T, items?: readonly { type: string; linkTab?: string | null }[]) =>
  items?.length ? [...(n.linkTab ? [n] : []), ...items] : [n];

/** The address a notification opens, as in the portal's own links (#tab/id). */
export const pushUrl = (linkTab?: string | null, linkId?: string | null) =>
  linkTab ? `/#${linkTab}${linkId ? `/${encodeURIComponent(linkId)}` : ''}` : '/#notifications';

/**
 * The tag of a device notification: that of the bell notification it shows, the same for the server's
 * Web Push and the open page's own layer, so one notification never shows twice and two never replace
 * each other.
 */
export const pushTag = (notificationId: number | string) => `portal-${notificationId}`;

import type { FeatureKey } from './features.js';
import { DESKS } from './org.js';

// The home page of every role is made from this one library of cards («خانهٔ تازه بر اساس نقش»). Three layers decide
// what a person sees: the organisation's fixed cards, which nobody can take away; the arrangement of their
// role's desk, set in «مرکز تنظیمات»; and their own changes on top (order, hidden and added cards).
// To add a card: one entry here (the type checker then asks for its view in src/homeCards.tsx), and its id in
// DEFAULT_LAYOUTS for the desks that start with it.

/** Work always stands above news; inside each of the two the order is free. */
export type HomeBand = 'work' | 'news';

export interface HomeCardInfo {
  id: string;
  label: string;
  /** One line about it, where cards are chosen. */
  hint: string;
  band: HomeBand;
  /** How many of the three columns of a computer screen it asks for; 3 is the thin strip under all cards. */
  size: 1 | 2 | 3;
  /** The line it becomes when it has nothing to show; a card without one simply goes away. */
  empty?: string;
  /** The switch in «امکانات» it needs. */
  feature?: FeatureKey;
}

export const HOME_CARDS = [
  { id: 'myTasks', label: 'منتظر من', hint: 'هر چیزی که منتظر پاسخ همکار است، با دکمهٔ پاسخ در همان‌جا.', band: 'work', size: 2, empty: 'کاری منتظر شما نیست' },
  { id: 'today', label: 'امروز و فردا', hint: 'جلسه‌ها، رویدادها، دوره‌ها و یادداشت‌های امروز و فردا، با تابلوی اعلانات.', band: 'work', size: 1, empty: 'برای امروز و فردا برنامه‌ای نیست' },
  { id: 'firstWeek', label: 'هفتهٔ اول من', hint: 'کارهای روزهای اول؛ فقط برای همکار تازه.', band: 'work', size: 1, feature: 'firstWeek' },
  { id: 'onboarding', label: 'جامعه‌پذیری', hint: 'برنامهٔ جامعه‌پذیری همکار تازه و کارهای دیگران در آن؛ فقط وقتی چیزی هست.', band: 'work', size: 1, feature: 'recruitment' },
  { id: 'tools', label: 'ابزار میز', hint: 'صفحه‌ها، فرم‌ها و سامانه‌های میز هر نقش، با یک لمس.', band: 'work', size: 1 },
  { id: 'salesTarget', label: 'تارگت من', hint: 'تارگت این ماه خود فروشنده، آنچه مانده و روزی چقدر؛ فقط خود فرد آن را می‌بیند.', band: 'work', size: 1, feature: 'salesTarget' },
  { id: 'followUps', label: 'پیگیری مشتریان', hint: 'پیگیری‌های عقب‌افتاده و امروز از CRM، و تعدادشان برای مدیر.', band: 'work', size: 1, feature: 'crmFollowUps', empty: 'پیگیری بازی برای امروز ندارید' },
  { id: 'yearPath', label: 'مسیر سال', hint: 'شرکت کجای تارگت امسال است و هر ماه چقدر فروخته است.', band: 'work', size: 1, feature: 'salesTarget' },
  { id: 'unitTarget', label: 'تارگت واحد', hint: 'تارگت این ماه واحد فروش؛ برای اعضا و مدیر آن.', band: 'work', size: 1, feature: 'salesTarget' },
  { id: 'unit', label: 'واحد من', hint: 'وضعیت کارهای واحد؛ فقط برای مدیر همان واحد.', band: 'work', size: 1, feature: 'myWork' },
  { id: 'posts', label: 'درخواست‌های نیروی من', hint: 'درخواست‌های باز نیرو و جای هرکدام؛ فقط برای کسی که درخواست باز دارد.', band: 'work', size: 1, feature: 'recruitment' },
  { id: 'hr', label: 'درخواست‌های اداری من', hint: 'درخواست‌های در جریان و دو فرم مساعده و مأموریت.', band: 'work', size: 1, feature: 'hrServices' },
  { id: 'todos', label: 'یادداشت‌های من', hint: 'یادداشت‌های شخصی با تاریخ؛ فقط خود فرد آن را می‌بیند.', band: 'work', size: 1, empty: 'یادداشت بازی ندارید' },
  { id: 'systems', label: 'سامانه‌ها', hint: 'میان‌بر سامانه‌های سازمان.', band: 'work', size: 1 },
  { id: 'calendar', label: 'تقویم', hint: 'تقویم ماه با تعطیلات و رویدادها.', band: 'work', size: 2 },
  { id: 'news', label: 'خبرهای سازمان', hint: 'تازه‌ترین خبرها در یک خط، پایین همهٔ کارت‌ها.', band: 'news', size: 3 },
  { id: 'welcome', label: 'خوش‌آمد همکاران جدید', hint: 'معرفی همکاران تازه‌وارد و پیام‌های خوش‌آمد.', band: 'news', size: 1 },
  { id: 'birthdays', label: 'تولد همکاران', hint: 'تولدها و سالگردهای پیش‌رو و فرستادن کارت تبریک.', band: 'news', size: 1 },
  { id: 'training', label: 'دورهٔ آموزشی پیش‌رو', hint: 'نزدیک‌ترین دوره برای ثبت‌نام.', band: 'news', size: 1 },
  { id: 'thanks', label: 'سپاس', hint: 'سکه‌های این ماه و قدردانی‌های رسیده.', band: 'news', size: 1 },
  { id: 'online', label: 'همکاران آنلاین', hint: 'همکارانی که الان پرتال را باز دارند.', band: 'news', size: 1 },
  { id: 'profile', label: 'تکمیل کارت من', hint: 'یادآوری آنچه از کارت همکار مانده است؛ با کامل شدن می‌رود.', band: 'news', size: 1 },
  { id: 'mood', label: 'حال‌وهوای روزانه', hint: 'تا وقتی «شروع روز» روشن نیست؛ بعد از آن در کادر خوش‌آمد پرسیده می‌شود.', band: 'news', size: 1 },
] as const satisfies readonly HomeCardInfo[];

export type HomeCardId = (typeof HOME_CARDS)[number]['id'];

const BY_ID = new Map<string, HomeCardInfo>(HOME_CARDS.map((c) => [c.id, c]));
export const isHomeCard = (id: string): id is HomeCardId => BY_ID.has(id);
export const homeCard = (id: HomeCardId): HomeCardInfo => BY_ID.get(id)!;

/** Known cards, each once, the work band first; the order inside a band is kept. */
export function cleanCards(ids: readonly string[]): HomeCardId[] {
  const known = [...new Set(ids)].filter(isHomeCard);
  return [...known.filter((id) => homeCard(id).band === 'work'), ...known.filter((id) => homeCard(id).band === 'news')];
}

// ——— The role's layer ———

/** Whose arrangement it is: a desk (shared/org.ts), everyone without a desk, or one role that differs from its desk. */
export type LayoutKey = string;
export const EVERYONE = 'all';
export const roleLayout = (roleId: string): LayoutKey => `role:${roleId}`;
export const LAYOUT_OWNERS: { id: LayoutKey; label: string }[] = [...DESKS.map((d) => ({ id: d.id, label: `میز ${d.label}` })), { id: EVERYONE, label: 'بقیهٔ همکاران' }];
/** Role ids are made by the portal (letters, digits, dashes). */
export const isLayoutKey = (key: string) => LAYOUT_OWNERS.some((o) => o.id === key) || /^role:[\w-]{1,60}$/.test(key);

export type HomeLayouts = Partial<Record<LayoutKey, HomeCardId[]>>;

/** Around every desk's own cards: what waits and the day's programme first, what is there for everyone after. */
const desk = (...own: HomeCardId[]): HomeCardId[] =>
  cleanCards(['myTasks', 'today', 'firstWeek', 'onboarding', ...own, 'todos', 'hr', 'posts', 'systems', 'calendar', 'news', 'welcome', 'birthdays', 'training', 'thanks', 'online', 'profile', 'mood']);

/** What each desk starts with, until it is arranged in «مرکز تنظیمات». */
export const DEFAULT_LAYOUTS: Record<string, HomeCardId[]> = {
  management: desk('unit', 'unitTarget', 'yearPath', 'posts', 'tools'),
  sales: desk('tools', 'salesTarget', 'followUps', 'yearPath'),
  branch: desk('tools', 'unit', 'unitTarget', 'followUps'),
  hr: desk('tools', 'unit'),
  finance: desk('tools'),
  warehouse: desk('tools'),
  [EVERYONE]: desk('unit'),
};

/** Every arrangement: the desks', and the roles that have their own. */
export const allLayouts = (stored: HomeLayouts | null | undefined): Record<LayoutKey, HomeCardId[]> => ({
  ...DEFAULT_LAYOUTS,
  ...Object.fromEntries(Object.entries(stored ?? {}).map(([key, ids]) => [key, cleanCards(ids ?? [])])),
});

/** Only what differs from the start is kept, so a desk nobody arranged gets the cards of a later version too. */
export const changedLayouts = (layouts: HomeLayouts): HomeLayouts =>
  Object.fromEntries(Object.entries(layouts).filter(([key, ids]) => JSON.stringify(cleanCards(ids ?? [])) !== JSON.stringify(DEFAULT_LAYOUTS[key])));

// ——— «میز من» ———

/** What everyone's desk begins with; these stay in their place on a quiet day too. */
export const DESK_CARDS = ['myTasks', 'today', 'todos'] as const satisfies readonly HomeCardId[];
/** These are about the whole organisation and stay on the first page. */
const OF_FIRST_PAGE: readonly HomeCardId[] = ['systems', 'calendar'];
/** For anyone they hold something for, whatever their role: a card with nothing for a person takes no room. */
const DESK_REST: readonly HomeCardId[] = ['salesTarget', 'followUps', 'unitTarget', 'unit', 'posts', 'hr', 'tools'];

/** The cards of «میز من» in «کار من»: the person's work first, then what their roles' desks hold. */
export function deskCards({ roles, offered }: Pick<HomeChoice, 'roles' | 'offered'>): HomeCardId[] {
  const own = roleCards({ layouts: {}, fixed: [], roles, offered }).filter((id) => homeCard(id).band === 'work' && !OF_FIRST_PAGE.includes(id));
  const all: HomeCardId[] = ['myTasks', 'today', 'firstWeek', 'onboarding', 'todos', ...own, ...DESK_REST];
  return [...new Set(all)].filter(offered);
}

// ——— The organisation's layer ———

export const DEFAULT_FIXED: HomeCardId[] = ['myTasks', 'today'];

/** Rows of cards a computer screen shows before «کارت‌های بیشتر». */
export const HOME_ROWS = { default: 2, min: 1, max: 6 };

// ——— The person's layer ———

export interface MyHome {
  /** Their own order; cards it does not name keep their place after the card before them. */
  order: string[];
  hidden: string[];
  added: string[];
}
export const EMPTY_HOME: MyHome = { order: [], hidden: [], added: [] };
export const isEmptyHome = (home: MyHome) => home.order.length + home.hidden.length + home.added.length === 0;

/** `list` in the order of `wanted`; what `wanted` does not name follows the card it stood after. */
export function reorder<T extends string>(list: readonly T[], wanted: readonly string[]): T[] {
  const result = wanted.filter((id): id is T => (list as readonly string[]).includes(id));
  list.forEach((id, i) => {
    if (result.includes(id)) return;
    result.splice(i === 0 ? 0 : result.indexOf(list[i - 1]) + 1, 0, id);
  });
  return result;
}

export interface HomeChoice {
  layouts: HomeLayouts;
  fixed: readonly string[];
  mine: MyHome;
  /** The person's roles, the main one first. */
  roles: readonly { roleId: string; desk: string }[];
  /** Whether a card is switched on for this person. */
  offered: (id: HomeCardId) => boolean;
}

/** The cards of the person's roles, before their own changes: those of the main role first. */
export function roleCards({ layouts, fixed, roles, offered }: Omit<HomeChoice, 'mine'>): HomeCardId[] {
  const all = allLayouts(layouts);
  const own = roles.flatMap((r) => all[roleLayout(r.roleId)] ?? (r.desk ? all[r.desk] : undefined) ?? []);
  const base = own.length > 0 ? own : all[EVERYONE];
  return cleanCards([...cleanCards(fixed).filter((id) => !base.includes(id)), ...base]).filter(offered);
}

/** What a person sees, in order, and the other cards they may add. */
export function homeOf(choice: HomeChoice): { shown: HomeCardId[]; others: HomeCardId[] } {
  const { mine, fixed, offered } = choice;
  const base = roleCards(choice);
  const visible = cleanCards([...base, ...mine.added]).filter((id) => offered(id) && (fixed.includes(id) || !mine.hidden.includes(id)));
  const shown = cleanCards(reorder(visible, mine.order));
  return { shown, others: HOME_CARDS.map((c) => c.id).filter((id) => offered(id) && !shown.includes(id)) };
}

/** The person's changes that turn `base` (their role's cards) into `shown`; nothing when they are the same. */
export function myHomeFrom(base: readonly HomeCardId[], shown: readonly HomeCardId[]): MyHome {
  const hidden = base.filter((id) => !shown.includes(id));
  const added = shown.filter((id) => !base.includes(id));
  const plain = cleanCards([...base.filter((id) => shown.includes(id)), ...added]);
  return { order: plain.join() === shown.join() ? [] : [...shown], hidden, added };
}

// ——— The rows of a computer screen ———

export interface HomeCell {
  id: HomeCardId;
  /** Of six columns. */
  span: 2 | 3 | 4 | 6;
}

/**
 * Puts cards into rows of three columns, in order; a card that does not fit lets a later small one fill the
 * row, and the cards of a row share all of it, so there is never a hole.
 */
export function homeRows(ids: readonly HomeCardId[]): HomeCell[][] {
  const left = ids.map((id) => ({ id, size: Math.min(homeCard(id).size, 2) }));
  const rows: HomeCell[][] = [];
  while (left.length > 0) {
    const row: typeof left = [];
    let room = 3;
    for (let i = 0; i < left.length && room > 0; ) {
      if (left[i].size <= room) {
        room -= left[i].size;
        row.push(...left.splice(i, 1));
      } else i++;
    }
    const used = 3 - room;
    rows.push(row.map(({ id, size }) => ({ id, span: ((size * 6) / used) as HomeCell['span'] })));
  }
  return rows;
}

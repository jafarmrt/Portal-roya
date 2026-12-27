import { isModuleId, MENU_GROUPS, type MenuGroupId, type ModuleId, moduleInfo, MODULES } from './modules.js';

// «منوساز»: the menu an administrator arranges and publishes. Until one is published everyone keeps the menu
// that is built in; from then on the menu changes only when someone publishes it again. A page that comes with
// a later version is not in what was published, so it waits in «منوساز» for its place and moves nothing.

export interface MenuPageEntry {
  page: ModuleId;
  /** The administrator's own name for it; none for the page's own name. */
  name?: string;
  hidden?: boolean;
}

export interface MenuGroupEntry {
  /** Its id; those of the built-in groups keep their icon and what belongs to them (the links of a desk). */
  group: string;
  name: string;
  hidden?: boolean;
  pages: MenuPageEntry[];
}

export type MenuEntry = MenuPageEntry | MenuGroupEntry;
export interface MenuLayout {
  entries: MenuEntry[];
}

export const isGroup = (entry: MenuEntry): entry is MenuGroupEntry => 'group' in entry;
export const entryId = (entry: MenuEntry) => (isGroup(entry) ? `group:${entry.group}` : `page:${entry.page}`);

export const MENU_NAME_MAX = 40;
export const MENU_GROUPS_MAX = 20;
/** The group the links of a person's desk come into. */
export const DESK_GROUP = 'desk';
/** The group that stays at the end of the bar when not everything fits. */
export const MANAGE_GROUP = 'manage';

/** Every page the menu can hold; the others are reached from the header or a button. */
export const MENU_PAGES: ModuleId[] = MODULES.filter((m) => m.group !== null).map((m) => m.id);
const isMenuPage = (id: string): id is ModuleId => isModuleId(id) && moduleInfo(id).group !== null;

/** Nobody can take these out of the menu: without them there is no way home, or back to «منوساز». */
export const ALWAYS_SHOWN: readonly ModuleId[] = ['dashboard', 'admin'];
export const mayHide = (entry: MenuEntry) => (isGroup(entry) ? !entry.pages.some((p) => ALWAYS_SHOWN.includes(p.page)) : !ALWAYS_SHOWN.includes(entry.page));

const page = (id: ModuleId): MenuPageEntry => ({ page: id });
const groupName = (id: MenuGroupId) => MENU_GROUPS.find((g) => g.id === id)!.label;
const pagesOfGroup = (id: MenuGroupId) => MODULES.filter((m) => m.group === id).map((m) => page(m.id));

/** The two built-in menus, to start from. */
export const MENU_TEMPLATES: { id: 'classic' | 'grouped'; label: string; hint: string; layout: MenuLayout }[] = [
  {
    id: 'classic',
    label: 'منوی قبلی',
    hint: 'هر بخش دکمهٔ خودش را دارد؛ هر چه جا نشود در «بیشتر» می‌رود.',
    layout: {
      entries: [
        ...(['dashboard', 'work', 'event', 'news', 'polls', 'hr'] as const).map(page),
        { group: 'library', name: 'اسناد و راهنماها', pages: [page('documents'), page('guides')] },
        { group: 'colleagues', name: 'همکاران', pages: [page('colleagues'), page('orgchart'), page('departments')] },
        ...(['training', 'calendar', 'todos', 'tasks', 'meetings', 'thanks', 'suggestions'] as const).map(page),
        { group: DESK_GROUP, name: groupName('desk'), pages: [page('desk'), page('sales'), page('followups')] },
        { group: MANAGE_GROUP, name: groupName('manage'), pages: [page('recruitment'), ...pagesOfGroup('manage')] },
      ],
    },
  },
  {
    id: 'grouped',
    label: 'منوی گروهی',
    hint: 'چند گروه ثابت: کار من، درخواست‌ها، سازمان، دانش و مدیریت.',
    layout: {
      entries: MENU_GROUPS.map((g): MenuEntry => (g.id === 'home' ? { page: 'dashboard', name: groupName('home') } : { group: g.id, name: g.label, pages: pagesOfGroup(g.id) })),
    },
  },
];

export const pagesOf = (layout: MenuLayout): MenuPageEntry[] => layout.entries.flatMap((e) => (isGroup(e) ? e.pages : [e]));

/** The pages of this version that a layout does not know yet. */
export const unplacedPages = (layout: MenuLayout): ModuleId[] => {
  const placed = new Set(pagesOf(layout).map((p) => p.page));
  return MENU_PAGES.filter((id) => !placed.has(id));
};

/**
 * A layout as it is kept: every page once, unknown ones left out, and what nobody may hide shown. With `complete`
 * the pages not placed yet come at the end, hidden: whoever publishes has seen them and left them out.
 */
export function cleanLayout(layout: { entries: ({ page: string; name?: string; hidden?: boolean } | { group: string; name: string; hidden?: boolean; pages: { page: string; name?: string; hidden?: boolean }[] })[] }, complete = false): MenuLayout {
  const pages = new Set<string>();
  const groups = new Set<string>();
  const cleanPage = (p: { page: string; name?: string; hidden?: boolean }): MenuPageEntry[] => {
    if (!isMenuPage(p.page) || pages.has(p.page)) return [];
    pages.add(p.page);
    const name = p.name?.trim();
    return [{ page: p.page, ...(name && (name !== moduleInfo(p.page).label || moduleInfo(p.page).menuLabel) ? { name } : {}), ...(p.hidden && !ALWAYS_SHOWN.includes(p.page) ? { hidden: true } : {}) }];
  };
  const entries = layout.entries.flatMap((e): MenuEntry[] => {
    if (!('group' in e)) return cleanPage(e);
    if (groups.has(e.group)) return e.pages.flatMap(cleanPage);
    groups.add(e.group);
    const group: MenuGroupEntry = { group: e.group, name: e.name.trim(), pages: e.pages.flatMap(cleanPage) };
    return [e.hidden && mayHide(group) ? { ...group, hidden: true } : group];
  });
  const missing = MENU_PAGES.filter((id) => !pages.has(id) && (complete || ALWAYS_SHOWN.includes(id))).map((id): MenuPageEntry => (ALWAYS_SHOWN.includes(id) ? { page: id } : { page: id, hidden: true }));
  return { entries: [...entries, ...missing] };
}

/** What of a layout is in the menu of someone who is offered these pages: without what is hidden, or a group left with nothing. */
export function shownMenu(layout: MenuLayout, offered: (id: ModuleId) => boolean, keepEmpty: (group: string) => boolean = () => false): MenuEntry[] {
  const show = (p: MenuPageEntry) => !p.hidden && offered(p.page);
  return layout.entries.flatMap((e): MenuEntry[] => {
    if (!isGroup(e)) return show(e) ? [e] : [];
    if (e.hidden) return [];
    const pages = e.pages.filter(show);
    return pages.length > 0 || keepEmpty(e.group) ? [{ ...e, pages }] : [];
  });
}

/** Whether a page is out of a published menu, itself or with its group. */
export const hiddenInMenu = (layout: MenuLayout, id: ModuleId) =>
  !layout.entries.some((e) => !e.hidden && (isGroup(e) ? e.pages.some((p) => p.page === id && !p.hidden) : e.page === id));

// ——— What «منوساز» does to a layout ———

const swap = <T,>(list: T[], at: number, by: -1 | 1): T[] => {
  const to = at + by;
  if (at < 0 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
};

/** Moves a page inside its group, or a group or a page outside groups along the menu. */
export function moveEntry(layout: MenuLayout, id: string, by: -1 | 1): MenuLayout {
  const at = layout.entries.findIndex((e) => entryId(e) === id);
  if (at >= 0) return { entries: swap(layout.entries, at, by) };
  return { entries: layout.entries.map((e) => (isGroup(e) ? { ...e, pages: swap(e.pages, e.pages.findIndex((p) => entryId(p) === id), by) } : e)) };
}

/** Changes the name or the visibility of one entry, wherever it is. */
export function editEntry(layout: MenuLayout, id: string, change: { name?: string; hidden?: boolean }): MenuLayout {
  const edit = <T extends MenuEntry>(e: T): T => {
    if (entryId(e) !== id) return e;
    const next = { ...e, ...change };
    if (!next.hidden) delete next.hidden;
    if (!isGroup(next) && next.name === undefined) delete next.name;
    return next;
  };
  return { entries: layout.entries.map((e) => (isGroup(e) ? edit({ ...e, pages: e.pages.map(edit) }) : edit(e))) };
}

/** Adds to the end of the menu, before «مدیریت» when that is the last. */
function beforeManage(layout: MenuLayout, entry: MenuEntry): MenuLayout {
  const last = layout.entries.at(-1);
  const at = last && isGroup(last) && last.group === MANAGE_GROUP ? layout.entries.length - 1 : layout.entries.length;
  return { entries: [...layout.entries.slice(0, at), entry, ...layout.entries.slice(at)] };
}

/** Puts a page at the end of a group, or (null) outside the groups, right after the one it was in. */
export function placePage(layout: MenuLayout, id: ModuleId, group: string | null): MenuLayout {
  const moved = pagesOf(layout).find((p) => p.page === id) ?? page(id);
  const from = layout.entries.findIndex((e) => isGroup(e) && e.pages.some((p) => p.page === id));
  if (from < 0 && group === null) return pagesOf(layout).includes(moved) ? layout : beforeManage(layout, moved);
  const entries: MenuEntry[] = [];
  layout.entries.forEach((e, i) => {
    if (isGroup(e)) {
      const pages = e.pages.filter((p) => p.page !== id);
      entries.push({ ...e, pages: e.group === group ? [...pages, moved] : pages });
    } else if (e.page !== id) entries.push(e);
    if (group === null && i === from) entries.push(moved);
  });
  return { entries };
}

/** A new group with nothing in it yet. */
export function addGroup(layout: MenuLayout, name: string): MenuLayout {
  const used = new Set(layout.entries.filter(isGroup).map((g) => g.group));
  let n = 1;
  while (used.has(`g${n}`)) n++;
  return beforeManage(layout, { group: `g${n}`, name, pages: [] });
}

/** Takes a group away and leaves its pages in its place. */
export const removeGroup = (layout: MenuLayout, group: string): MenuLayout => ({
  entries: layout.entries.flatMap((e): MenuEntry[] => (isGroup(e) && e.group === group ? e.pages.map((p) => (e.hidden && !ALWAYS_SHOWN.includes(p.page) ? { ...p, hidden: true } : p)) : [e])),
});

export const mayRemoveGroup = (group: string) => group !== DESK_GROUP;

/** Why a layout cannot be published yet. */
export function layoutProblem(layout: MenuLayout): string | null {
  const groups = layout.entries.filter(isGroup);
  if (groups.some((g) => !g.name.trim())) return 'نام هر گروه را بنویسید.';
  const names = groups.map((g) => g.name.trim());
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) return `دو گروه نام «${twice}» دارند.`;
  return null;
}

/** The change of a published menu in words, for the history. */
export function layoutChange(before: MenuLayout | null, after: MenuLayout | null): string {
  if (!after) return 'برگشت به منوی اولیهٔ پرتال';
  if (!before) return 'انتشار منوی منوساز';
  const nameOf = (l: MenuLayout, id: ModuleId) => pagesOf(l).find((p) => p.page === id)?.name ?? moduleInfo(id).label;
  const quote = (names: string[]) => names.map((n) => `«${n}»`).join('، ');
  const ids = MENU_PAGES;
  const hid = ids.filter((id) => !hiddenInMenu(before, id) && hiddenInMenu(after, id));
  const showed = ids.filter((id) => hiddenInMenu(before, id) && !hiddenInMenu(after, id));
  const groupsOf = (l: MenuLayout) => new Map(l.entries.filter(isGroup).map((g) => [g.group, g.name]));
  const [old, fresh] = [groupsOf(before), groupsOf(after)];
  const renamed = [
    ...ids.filter((id) => nameOf(before, id) !== nameOf(after, id)).map((id) => `«${nameOf(before, id)}» ← «${nameOf(after, id)}»`),
    ...[...fresh].filter(([id, name]) => old.has(id) && old.get(id) !== name).map(([id, name]) => `«${old.get(id)}» ← «${name}»`),
  ];
  const added = [...fresh].filter(([id]) => !old.has(id)).map(([, name]) => name);
  const removed = [...old].filter(([id]) => !fresh.has(id)).map(([, name]) => name);
  return (
    [
      hid.length ? `پنهان: ${quote(hid.map((id) => nameOf(after, id)))}` : '',
      showed.length ? `نمایش: ${quote(showed.map((id) => nameOf(after, id)))}` : '',
      renamed.length ? `نام: ${renamed.join('، ')}` : '',
      added.length ? `گروه تازه: ${quote(added)}` : '',
      removed.length ? `گروه حذف‌شده: ${quote(removed)}` : '',
    ]
      .filter(Boolean)
      .join('؛ ') || 'ترتیب و جای گزینه‌ها'
  );
}

import { createElement, useMemo, type ReactNode } from 'react';
import { House } from 'lucide-react';
import { deskLabel, desksOf } from '../../shared/desks';
import { DESK_GROUP, isGroup, shownMenu } from '../../shared/menuLayout';
import { MENU_GROUPS, type MenuGroupId, moduleInfo, MODULES, type ModuleId } from '../../shared/modules';
import { useMeetingsSummary } from '../components/meetings/meetingsStore';
import { useOpenReports } from '../components/thanks/ownerStore';
import { useThanks } from '../components/thanks/thanksStore';
import { usePortal } from '../context/PortalContext';
import { ModuleIcon } from '../moduleIcons';
import { tabLabelBadge } from './features';
import { useInbox } from './inboxStore';
import { todayJalali } from './jalali';
import { groupIcon } from './menuIcons';
import { unreadTotal, useSuggestionSummary } from './suggestionSummary';
import { useDeskLinks } from './useDeskLinks';
import { useModules } from './useModules';
import { useShelves } from './useShelves';

// The menu with fixed groups («منوی تازه»): the bar on a computer, the bottom bar and the «منو» page on a
// phone are all made from this one list, itself made from shared/modules.ts. Two rules keep it calm: only
// «کار من» has a number, and it means «so many things wait on you»; anything new elsewhere is just a dot.

export interface MenuItem {
  /** Its own mark in the menu; the same page may be there twice, with a place inside it. */
  key: string;
  id: ModuleId;
  /** A place inside the page. */
  focus?: string;
  /** The address of one of «سامانه‌ها», opened beside the portal. */
  href?: string;
  /** The title it stands under inside its group: the desk it belongs to, for someone who has more than one. */
  desk?: string;
  /** One of the links of a desk, for a page that has a place of its own as well. */
  linked?: boolean;
  label: string;
  hint: string;
  icon: ReactNode;
  /** It has the name an administrator gave it. */
  renamed?: boolean;
  /** How many things wait on this person; only «منتظر من» has it. */
  count?: number;
  /** Something new to look at, in words for a screen reader. */
  news?: string;
  /** «جدید», «پیش‌نمایش», «زنده»: what the page is, not something that waits. */
  mark?: { text: string; tone: 'new' | 'preview' | 'live' };
}

export interface MenuGroup {
  /** One of the built-in groups, a group made in «منوساز», or «page-…» for a page that stands by itself. */
  id: string;
  label: string;
  icon: ReactNode;
  items: MenuItem[];
}

/** A group of one page opens it at once. */
export const isDirect = (group: MenuGroup) => group.items.length === 1;
/** A page that stands in the menu by itself. */
export const isSingle = (group: MenuGroup) => group.id.startsWith('page-');

/**
 * The place of a page in the menu; none for the pages reached from the header. A page that is on a desk too
 * is found in its own group, so the same page always lights the same name.
 */
export function placeOf(groups: MenuGroup[], id: ModuleId): { group: MenuGroup; item: MenuItem } | undefined {
  const all = groups.flatMap((group) => group.items.filter((i) => i.id === id && !i.focus && !i.href).map((item) => ({ group, item })));
  return all.find((p) => !p.item.linked) ?? all[0];
}

/** A group's items as the menu writes them: apart under the name of each desk for someone with several. */
export function partsOf(group: MenuGroup): { label: string | null; items: MenuItem[] }[] {
  const parts: { label: string | null; items: MenuItem[] }[] = [];
  for (const item of group.items) {
    const label = item.desk ?? null;
    const last = parts[parts.length - 1];
    if (last && last.label === label) last.items.push(item);
    else parts.push({ label, items: [item] });
  }
  return parts;
}

export function useMenu(): { groups: MenuGroup[]; count: number; open: (item: MenuItem) => void } {
  const { isGuest, currentUser, can, appSettings, news, todos, specialEvent, setActiveTab, featureOn } = usePortal();
  // The page «کار من» then opens on «میز من», so nothing else in the menu has that name.
  const deskOn = featureOn('myDesk');
  const offered = useModules();
  const inbox = useInbox();
  const count = inbox?.count ?? 0;
  const links = useDeskLinks();
  const shelves = useShelves();
  const roles = currentUser?.orgRoles;
  const { wallet } = useThanks();
  const suggestions = unreadTotal(useSuggestionSummary());
  const reports = useOpenReports(Boolean(currentUser) && can('recognition.manage'));
  const meetings = useMeetingsSummary();
  const event = specialEvent?.event ?? null;

  const unreadNews = !isGuest && news.some((n) => n.status === 'published' && !n.isRead);
  const today = todayJalali();
  const dueNotes = !isGuest && todos.some((t) => !t.doneAt && t.dueDate !== null && t.dueDate <= today);
  const sealed = !isGuest && (wallet?.received.sealed ?? 0) > 0;
  const lateMeetings = !isGuest && (meetings?.late ?? 0) > 0;

  const groups = useMemo(() => {
    const dots: Partial<Record<ModuleId, string>> = {
      ...(unreadNews ? { news: 'خبر نخوانده' } : {}),
      ...(dueNotes ? { todos: 'یادداشت برای امروز' } : {}),
      ...(lateMeetings ? { meetings: 'مصوبهٔ عقب‌افتاده' } : {}),
      ...(sealed ? { thanks: 'سپاس تازه' } : {}),
      ...(suggestions > 0 ? { suggestions: 'پیام تازه' } : {}),
      ...(reports > 0 ? { 'thanks-admin': 'گزارش تازه' } : {}),
    };
    const itemOf = (id: ModuleId): MenuItem => {
      const info = moduleInfo(id);
      const feature = tabLabelBadge(appSettings, id);
      // The page of the desks is named after what is on it: «لیست قیمت و کاتالوگ».
      const onDesk = id === 'desk' ? shelves.slice(0, 2).map((s) => s.category).join(' و ') : '';
      const live = id === 'event' && event?.phase === 'live';
      return {
        key: id,
        id,
        label: id === 'event' && event ? event.title : onDesk || (id === 'work' && deskOn ? 'میز من و کارها' : (info.menuLabel ?? info.label)),
        hint: info.hint,
        icon: createElement(ModuleIcon, { id }),
        ...(id === 'work' && count > 0 ? { count } : {}),
        ...(dots[id] ? { news: dots[id] } : {}),
        ...(live
          ? { mark: { text: 'زنده', tone: 'live' as const } }
          : id === 'event' && event?.status === 'draft'
            ? { mark: { text: 'پیش‌نویس', tone: 'preview' as const } }
            : feature === 'new'
              ? { mark: { text: 'جدید', tone: 'new' as const } }
              : feature === 'preview' && id !== 'work'
                ? { mark: { text: 'پیش‌نمایش', tone: 'preview' as const } }
                : {}),
      };
    };
    const layout = appSettings?.menu;
    const pages = (group: MenuGroupId) => MODULES.filter((m) => m.group === group && offered(m.id)).map((m) => itemOf(m.id));
    /** What this person's desks hold and they may open, each link once. */
    const desks = desksOf(roles ?? []);
    const deskItems = () =>
      links.filter((l) => l.id !== 'desk').map(({ link, desk, empty: _empty, ...item }): MenuItem => ({
        ...(item.focus || item.href ? { key: link, ...item } : { ...itemOf(item.id), label: item.label, count: undefined }),
        linked: true,
        ...(desks.length > 1 ? { desk: `میز ${deskLabel(desk)}` } : {}),
      }));
    /** «میز من» under its built-in name is called after the person's one desk, or the one page on it. */
    const deskGroup = (name: string, items: MenuItem[], hasDesk: boolean): MenuGroup => {
      const plain = name === MENU_GROUPS.find((g) => g.id === DESK_GROUP)?.label;
      const only = plain && items.length === 1 ? items[0] : null;
      return { id: DESK_GROUP, label: only?.label ?? (plain && hasDesk && desks.length === 1 ? `میز ${deskLabel(desks[0])}` : plain && deskOn ? 'ابزار میز' : name), icon: only?.icon ?? groupIcon(DESK_GROUP), items };
    };
    if (layout) {
      // The menu published in «منوساز»: its order, names and groups. The links of a desk still come with the person's roles.
      const own = deskItems();
      const groups = shownMenu(layout, offered, (group) => group === DESK_GROUP && own.length > 0).map((e): MenuGroup => {
        if (!isGroup(e)) {
          const item = { ...itemOf(e.page), ...(e.name ? { label: e.name, renamed: true } : e.page === 'event' || e.page === 'desk' ? {} : { label: moduleInfo(e.page).label }) };
          return e.page === 'dashboard' ? { id: 'home', label: item.label, icon: createElement(House, { className: 'w-4 h-4' }), items: [item] } : { id: `page-${e.page}`, label: item.label, icon: item.icon, items: [item] };
        }
        const items = e.pages.map((p) => ({ ...itemOf(p.page), ...(p.name ? { label: p.name, renamed: true } : {}) }));
        return e.group === DESK_GROUP ? deskGroup(e.name, [...items.filter((i) => !own.some((o) => o.key === i.key)), ...own], own.length > 0) : { id: e.group, label: e.name, icon: groupIcon(e.group, e.pages[0]?.page), items };
      });
      // A visitor has no «سامانه‌ها» in the header.
      return isGuest ? [...groups, { id: 'page-systems', label: moduleInfo('systems').label, icon: createElement(ModuleIcon, { id: 'systems' }), items: [itemOf('systems')] }] : groups;
    }
    return MENU_GROUPS.map((g): MenuGroup => {
      let items = pages(g.id);
      if (g.id === 'desk') {
        const own = deskItems();
        // Someone who takes part in recruitment without a desk for it still finds it here, before their desks.
        return deskGroup(g.label, [...items.filter((i) => !own.some((o) => o.key === i.key)), ...own], own.length > 0);
      }
      // A visitor has no work of their own and no «سامانه‌ها» in the header: both are found under «سازمان».
      if (isGuest && g.id === 'work') items = [];
      if (isGuest && g.id === 'org') items = [...items, ...pages('work'), itemOf('systems')];
      return { id: g.id, label: g.label, icon: g.id === 'home' ? createElement(House, { className: 'w-4 h-4' }) : groupIcon(g.id), items };
    }).filter((g) => g.items.length > 0);
  }, [appSettings, offered, isGuest, count, event, unreadNews, dueNotes, lateMeetings, sealed, suggestions, reports, roles, links, shelves, deskOn]);
  const open = (item: MenuItem) => {
    if (item.href) window.open(item.href, '_blank', 'noopener,noreferrer');
    else setActiveTab(item.id, item.focus);
  };
  return { groups, count, open };
}

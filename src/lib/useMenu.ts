import { createElement, useMemo, type ReactNode } from 'react';
import { BookOpen, Building, FileSignature, House, ListChecks, ShieldCheck, Store, UsersRound } from 'lucide-react';
import { deskLabel, deskLinks, desksOf, parseDeskLink } from '../../shared/desks';
import { MENU_GROUPS, type MenuGroupId, moduleInfo, MODULES, type ModuleId } from '../../shared/modules';
import { useHrSection } from '../components/hr/hrSection';
import { useMeetingsSummary } from '../components/meetings/meetingsStore';
import { iconMap } from '../components/systems/SystemIcon';
import { useOpenReports } from '../components/thanks/ownerStore';
import { useThanks } from '../components/thanks/thanksStore';
import { usePortal } from '../context/PortalContext';
import { ModuleIcon } from '../moduleIcons';
import type { ExternalSystem } from '../types';
import { tabLabelBadge } from './features';
import { useInbox } from './inboxStore';
import { todayJalali } from './jalali';
import { unreadTotal, useSuggestionSummary } from './suggestionSummary';
import { useModules } from './useModules';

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
  /** The desk it belongs to, for someone who has more than one. */
  desk?: string;
  label: string;
  hint: string;
  icon: ReactNode;
  /** How many things wait on this person; only «منتظر من» has it. */
  count?: number;
  /** Something new to look at, in words for a screen reader. */
  news?: string;
  /** «جدید», «پیش‌نمایش», «زنده»: what the page is, not something that waits. */
  mark?: { text: string; tone: 'new' | 'preview' | 'live' };
}

/** The faces of a desk's links, here and where the administrator arranges them. */
export const systemIcon = (system: ExternalSystem) => createElement(iconMap[system.iconName] ?? iconMap.ExternalLink, { className: 'w-4 h-4' });
export const placeIcon = ({ module, focus }: { module: ModuleId; focus: string }) =>
  focus === 'unit' ? createElement(UsersRound, { className: 'w-4 h-4' }) : createElement(ModuleIcon, { id: module });

export interface MenuGroup {
  id: MenuGroupId;
  label: string;
  icon: ReactNode;
  items: MenuItem[];
}

const GROUP_ICONS = { home: House, work: ListChecks, desk: Store, requests: FileSignature, org: Building, knowledge: BookOpen, manage: ShieldCheck } as const;

/** Groups that open their one page at once; the others open a list even when they hold a single page today. */
const DIRECT = new Set<MenuGroupId>(['home', 'requests']);
export const isDirect = (group: MenuGroup) => DIRECT.has(group.id) || group.items.length === 1;

/**
 * The place of a page in the menu; none for the pages reached from the header. A page that is on a desk too
 * is found in its own group, so the same page always lights the same name.
 */
export function placeOf(groups: MenuGroup[], id: ModuleId): { group: MenuGroup; item: MenuItem } | undefined {
  const all = groups.flatMap((group) => group.items.filter((i) => i.id === id && !i.focus && !i.href).map((item) => ({ group, item })));
  return all.find((p) => p.group.id === moduleInfo(id).group) ?? all[0];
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
  const { isGuest, currentUser, can, appSettings, news, todos, specialEvent, setActiveTab, systemHref } = usePortal();
  const offered = useModules();
  const inbox = useInbox();
  const count = inbox?.count ?? 0;
  const headsUnit = (inbox?.units.length ?? 0) > 0;
  const { hr } = useHrSection();
  const hrInbox = Boolean(hr && (hr.approver || hr.waiting > 0));
  const hrLists = Boolean(hr?.seesLists);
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
      const live = id === 'event' && event?.phase === 'live';
      return {
        key: id,
        id,
        label: id === 'event' && event ? event.title : (info.menuLabel ?? info.label),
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
    const pages = (group: MenuGroupId) => MODULES.filter((m) => m.group === group && offered(m.id)).map((m) => itemOf(m.id));
    /** What this person's desks hold and they may open, each link once. */
    const desks = desksOf(roles ?? []);
    const deskItems = () => {
      const seen = new Set<string>();
      return desks.flatMap((desk) =>
        deskLinks(appSettings?.desks, desk).flatMap((link): MenuItem[] => {
          const to = parseDeskLink(link);
          if (!to || seen.has(link)) return [];
          const at = desks.length > 1 ? { desk: `میز ${deskLabel(desk)}` } : {};
          let item: MenuItem | null = null;
          if (to.kind === 'system') {
            const system = appSettings?.systems.find((s) => s.id === to.id);
            const href = system && systemHref(system);
            if (system && href && href !== '#') item = { key: link, id: 'systems', label: system.name, hint: system.description, icon: systemIcon(system), href };
          } else if (offered(to.module)) {
            const open = to.focus === 'unit' ? headsUnit : to.focus === 'inbox' ? hrInbox : to.focus === 'list' ? hrLists : true;
            if (open && to.focus) item = { key: link, id: to.module, focus: to.focus, label: to.label, hint: to.label, icon: placeIcon(to) };
            else if (open) item = { ...itemOf(to.module), label: to.label, count: undefined };
          }
          if (!item) return [];
          seen.add(link);
          return [{ ...item, ...at }];
        }),
      );
    };
    return MENU_GROUPS.map((g): MenuGroup => {
      let items = pages(g.id);
      let label: string = g.label;
      if (g.id === 'desk') {
        const own = deskItems();
        // Someone who takes part in recruitment without a desk for it still finds it here, before their desks.
        items = [...items.filter((i) => !own.some((o) => o.key === i.key)), ...own];
        if (own.length > 0 && desks.length === 1) label = `میز ${deskLabel(desks[0])}`;
      }
      // A visitor has no work of their own and no «سامانه‌ها» in the header: both are found under «سازمان».
      if (isGuest && g.id === 'work') items = [];
      if (isGuest && g.id === 'org') items = [...items, ...pages('work'), itemOf('systems')];
      // Someone with one page at their desk sees that page's own name.
      const only = g.id === 'desk' && items.length === 1 ? items[0] : null;
      return { id: g.id, label: only?.label ?? label, icon: only?.icon ?? createElement(GROUP_ICONS[g.id], { className: 'w-4 h-4' }), items };
    }).filter((g) => g.items.length > 0);
  }, [appSettings, offered, isGuest, count, event, unreadNews, dueNotes, lateMeetings, sealed, suggestions, reports, roles, headsUnit, hrInbox, hrLists, systemHref]);
  const open = (item: MenuItem) => {
    if (item.href) window.open(item.href, '_blank', 'noopener,noreferrer');
    else setActiveTab(item.id, item.focus);
  };
  return { groups, count, open };
}

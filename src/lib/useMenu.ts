import { createElement, useMemo, type ReactNode } from 'react';
import { BookOpen, Building, FileSignature, House, ListChecks, ShieldCheck, Store } from 'lucide-react';
import { MENU_GROUPS, type MenuGroupId, moduleInfo, MODULES, type ModuleId } from '../../shared/modules';
import { useMeetingsSummary } from '../components/meetings/meetingsStore';
import { useOpenReports } from '../components/thanks/ownerStore';
import { useThanks } from '../components/thanks/thanksStore';
import { usePortal } from '../context/PortalContext';
import { ModuleIcon } from '../moduleIcons';
import { tabLabelBadge } from './features';
import { useInbox } from './inboxStore';
import { todayJalali } from './jalali';
import { unreadTotal, useSuggestionSummary } from './suggestionSummary';
import { useModules } from './useModules';

// The menu with fixed groups («منوی تازه»): the bar on a computer, the bottom bar and the «منو» page on a
// phone are all made from this one list, itself made from shared/modules.ts. Two rules keep it calm: only
// «کار من» has a number, and it means «so many things wait on you»; anything new elsewhere is just a dot.

export interface MenuItem {
  id: ModuleId;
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

/** Which group a page belongs to; none for the pages reached from the header. */
export const groupOfPage = (groups: MenuGroup[], id: ModuleId) => groups.find((g) => g.items.some((i) => i.id === id));

export function useMenu(): { groups: MenuGroup[]; count: number } {
  const { isGuest, currentUser, can, appSettings, news, todos, specialEvent } = usePortal();
  const offered = useModules();
  const count = useInbox()?.count ?? 0;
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
    return MENU_GROUPS.map((g): MenuGroup => {
      let items = pages(g.id);
      // A visitor has no work of their own and no «سامانه‌ها» in the header: both are found under «سازمان».
      if (isGuest && g.id === 'work') items = [];
      if (isGuest && g.id === 'org') items = [...items, ...pages('work'), itemOf('systems')];
      // Someone with one page at their desk sees that page's own name.
      const only = g.id === 'desk' && items.length === 1 ? items[0] : null;
      return { id: g.id, label: only?.label ?? g.label, icon: only?.icon ?? createElement(GROUP_ICONS[g.id], { className: 'w-4 h-4' }), items };
    }).filter((g) => g.items.length > 0);
  }, [appSettings, offered, isGuest, count, event, unreadNews, dueNotes, lateMeetings, sealed, suggestions, reports]);
  return { groups, count };
}

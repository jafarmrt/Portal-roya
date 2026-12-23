import { createElement, useMemo, type ReactNode } from 'react';
import { Banknote, FolderOpen, HeartPulse, Plane, UserPlus, UsersRound } from 'lucide-react';
import { type DeskId, type DeskLink, heldLinks, parseDeskLink } from '../../shared/desks';
import { moduleInfo, type ModuleId } from '../../shared/modules';
import { useHrSection } from '../components/hr/hrSection';
import { iconMap } from '../components/systems/SystemIcon';
import { usePortal } from '../context/PortalContext';
import { ModuleIcon } from '../moduleIcons';
import type { ExternalSystem } from '../types';
import { useInbox } from './inboxStore';
import { formatDate } from './jalali';
import { useModules } from './useModules';
import { useShelves } from './useShelves';

/** The faces of a desk's links: in the menu, on the home page and where the administrator arranges them. */
export const systemIcon = (system: ExternalSystem) => createElement(iconMap[system.iconName] ?? iconMap.ExternalLink, { className: 'w-4 h-4' });
const PLACE_ICONS: Record<string, typeof UsersRound> = { unit: UsersRound, 'new-mission': Plane, 'new-advance': Banknote, 'new-insurance': HeartPulse, new: UserPlus };
export const placeIcon = ({ module, focus }: { module: ModuleId; focus: string }) =>
  PLACE_ICONS[focus] ? createElement(PLACE_ICONS[focus], { className: 'w-4 h-4' }) : createElement(ModuleIcon, { id: module });
export const shelfIcon = () => createElement(FolderOpen, { className: 'w-4 h-4' });

export interface DeskItem {
  link: DeskLink;
  desk: DeskId;
  id: ModuleId;
  /** A place inside the page. */
  focus?: string;
  /** The address of one of «سامانه‌ها», opened beside the portal. */
  href?: string;
  label: string;
  hint: string;
  icon: ReactNode;
  /** A shelf without a document yet, for whoever may put one there. */
  empty?: boolean;
}

/** The links of the person's desks that they may open, the main desk's first, each once: for the menu and the home page. */
export function useDeskLinks(): DeskItem[] {
  const { currentUser, appSettings, systemHref } = usePortal();
  const offered = useModules();
  const headsUnit = (useInbox()?.units.length ?? 0) > 0;
  const shelves = useShelves();
  const { hr, recruitment } = useHrSection();
  const asksForStaff = Boolean(recruitment?.canCreate);
  const hrInbox = Boolean(hr && (hr.approver || hr.waiting > 0));
  const hrLists = Boolean(hr?.seesLists);
  const roles = currentUser?.orgRoles;
  return useMemo(() => {
    const itemOf = (link: DeskLink, desk: DeskId): DeskItem | null => {
      const to = parseDeskLink(link);
      if (!to) return null;
      if (to.kind === 'docs') {
        const shelf = shelves.find((s) => s.category === to.category);
        if (!shelf || !offered('desk')) return null;
        const newest = shelf.documents[0];
        return { link, desk, id: 'desk', focus: `${desk}/${to.category}`, label: to.label, hint: newest ? `به‌روز شده ${formatDate(newest.updatedAt)}` : 'هنوز سندی ندارد', icon: shelfIcon(), ...(newest ? {} : { empty: true }) };
      }
      if (to.kind === 'system') {
        const app = appSettings?.systems.find((s) => s.id === to.id);
        const href = app && systemHref(app);
        return app && href && href !== '#' ? { link, desk, id: 'systems', href, label: app.name, hint: app.description, icon: systemIcon(app) } : null;
      }
      const { module: id, focus, label } = to;
      const opens = focus === 'unit' ? headsUnit : focus === 'inbox' ? hrInbox : focus === 'list' ? hrLists : id === 'recruitment' && focus === 'new' ? asksForStaff : true;
      if (!opens || !offered(id)) return null;
      return { link, desk, id, ...(focus ? { focus } : {}), label, hint: focus ? label : moduleInfo(id).hint, icon: placeIcon(to) };
    };
    return heldLinks(appSettings?.desks, appSettings?.deskExtras, roles ?? []).flatMap(({ link, desk }) => itemOf(link, desk) ?? []);
  }, [appSettings, offered, shelves, headsUnit, hrInbox, hrLists, asksForStaff, roles, systemHref]);
}

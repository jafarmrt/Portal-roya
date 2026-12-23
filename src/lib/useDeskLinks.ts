import { createElement, useMemo, type ReactNode } from 'react';
import { UsersRound } from 'lucide-react';
import { type DeskId, type DeskLink, deskLinks, desksOf, parseDeskLink } from '../../shared/desks';
import { moduleInfo, type ModuleId } from '../../shared/modules';
import { useHrSection } from '../components/hr/hrSection';
import { iconMap } from '../components/systems/SystemIcon';
import { usePortal } from '../context/PortalContext';
import { ModuleIcon } from '../moduleIcons';
import type { ExternalSystem } from '../types';
import { useInbox } from './inboxStore';
import { useModules } from './useModules';

/** The faces of a desk's links: in the menu, on the home page and where the administrator arranges them. */
export const systemIcon = (system: ExternalSystem) => createElement(iconMap[system.iconName] ?? iconMap.ExternalLink, { className: 'w-4 h-4' });
export const placeIcon = ({ module, focus }: { module: ModuleId; focus: string }) =>
  focus === 'unit' ? createElement(UsersRound, { className: 'w-4 h-4' }) : createElement(ModuleIcon, { id: module });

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
}

/** The links of the person's desks that they may open, the main desk's first, each once: for the menu and the home page. */
export function useDeskLinks(): DeskItem[] {
  const { currentUser, appSettings, systemHref } = usePortal();
  const offered = useModules();
  const headsUnit = (useInbox()?.units.length ?? 0) > 0;
  const { hr } = useHrSection();
  const hrInbox = Boolean(hr && (hr.approver || hr.waiting > 0));
  const hrLists = Boolean(hr?.seesLists);
  const roles = currentUser?.orgRoles;
  return useMemo(() => {
    const itemOf = (link: DeskLink, desk: DeskId): DeskItem | null => {
      const to = parseDeskLink(link);
      if (!to) return null;
      if (to.kind === 'system') {
        const app = appSettings?.systems.find((s) => s.id === to.id);
        const href = app && systemHref(app);
        return app && href && href !== '#' ? { link, desk, id: 'systems', href, label: app.name, hint: app.description, icon: systemIcon(app) } : null;
      }
      const { module: id, focus, label } = to;
      const opens = focus === 'unit' ? headsUnit : focus === 'inbox' ? hrInbox : focus === 'list' ? hrLists : true;
      if (!opens || !offered(id)) return null;
      return { link, desk, id, ...(focus ? { focus } : {}), label, hint: focus ? label : moduleInfo(id).hint, icon: placeIcon(to) };
    };
    const items = new Map<DeskLink, DeskItem>();
    for (const desk of desksOf(roles ?? [])) {
      for (const link of deskLinks(appSettings?.desks, desk)) {
        const item = items.has(link) ? null : itemOf(link, desk);
        if (item) items.set(link, item);
      }
    }
    return [...items.values()];
  }, [appSettings, offered, headsUnit, hrInbox, hrLists, roles, systemHref]);
}

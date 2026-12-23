import { isModuleId, moduleInfo, type ModuleId } from './modules.js';
import { DESKS, type HeldRole } from './org.js';

// «میز نقش»: the group of the menu whose content goes with a person's roles (shared/org.ts gives each role its
// desk). A desk is a short list of links to pages of the portal and to «سامانه‌ها», set in the portal.

export type DeskId = (typeof DESKS)[number]['id'];
/** `page:recruitment`, `page:hr/list` (a place inside a page) or `system:<id>` (one of «سامانه‌ها»). */
export type DeskLink = string;
export type DeskSettings = Partial<Record<DeskId, DeskLink[]>>;

export const DESK_LINKS_MAX = 10;

/** Places inside a page that have a use of their own at a desk. Whoever may not open one is not offered it. */
export const DESK_PLACES: { id: string; label: string }[] = [
  { id: 'work/unit', label: 'واحد من' },
  { id: 'hr/inbox', label: 'کارتابل اداری' },
  { id: 'hr/list', label: 'فهرست مساعده' },
];

/** What a desk has until the administrator arranges it. */
export const DEFAULT_DESKS: Record<DeskId, DeskLink[]> = {
  management: ['page:work/unit', 'page:recruitment'],
  sales: [],
  branch: ['page:work/unit'],
  hr: ['page:recruitment', 'page:hr/inbox', 'page:hr/list'],
  finance: ['page:hr/inbox', 'page:hr/list'],
  warehouse: [],
};

export type ParsedLink = { kind: 'page'; module: ModuleId; focus: string; label: string } | { kind: 'system'; id: string };

/** Null for a link that names nothing the portal knows. */
export function parseDeskLink(link: DeskLink): ParsedLink | null {
  const at = link.indexOf(':');
  const [kind, id] = [link.slice(0, at), link.slice(at + 1)];
  if (kind === 'system') return id ? { kind, id } : null;
  if (kind !== 'page') return null;
  const place = DESK_PLACES.find((p) => p.id === id);
  if (place) {
    const [module, focus] = id.split('/');
    return { kind, module: module as ModuleId, focus, label: place.label };
  }
  return isModuleId(id) && moduleInfo(id).group && id !== 'dashboard' ? { kind, module: id, focus: '', label: moduleInfo(id).label } : null;
}

export const deskLinks = (stored: DeskSettings | null | undefined, desk: DeskId): DeskLink[] => stored?.[desk] ?? DEFAULT_DESKS[desk];

/** Every desk with its links, those the administrator never touched from the defaults. */
export const allDesks = (stored: DeskSettings | null | undefined) =>
  Object.fromEntries(DESKS.map((d) => [d.id, deskLinks(stored, d.id)])) as Record<DeskId, DeskLink[]>;

export const deskLabel = (id: DeskId) => DESKS.find((d) => d.id === id)!.label;

/** The desks of a person, the one of the main role first, each once. */
export const desksOf = (roles: Pick<HeldRole, 'desk' | 'isPrimary'>[]): DeskId[] =>
  [...new Set([...roles].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((r) => r.desk))].filter((d): d is DeskId => d !== '');

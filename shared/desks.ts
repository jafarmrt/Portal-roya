import { isModuleId, moduleInfo, type ModuleId } from './modules.js';
import { DESKS, type HeldRole } from './org.js';

// «میز نقش»: the group of the menu whose content goes with a person's roles (shared/org.ts gives each role its
// desk). A desk is a short list of links to pages of the portal, its forms, shelves of documents and «سامانه‌ها»,
// set in the portal. Roles of one desk share it; what only one of them needs is added to that role.

export type DeskId = (typeof DESKS)[number]['id'];
/** `page:recruitment`, `page:hr/list` (a place inside a page), `system:<id>` (one of «سامانه‌ها») or `docs:<category>` (a shelf: the documents of that category). */
export type DeskLink = string;
export type DeskSettings = Partial<Record<DeskId, DeskLink[]>>;
/** What single roles have besides their desk, by role id. */
export type DeskExtras = Record<string, DeskLink[]>;

export const DESK_LINKS_MAX = 12;
export const DESK_EXTRAS_MAX = 6;
export const SHELF_NAME_MAX = 60;

/** Forms that open from a desk with one tap. */
export const DESK_FORMS: { id: string; label: string }[] = [
  { id: 'hr/new-mission', label: 'درخواست مأموریت' },
  { id: 'hr/new-advance', label: 'درخواست مساعده' },
  { id: 'hr/new-insurance', label: 'بیمهٔ تکمیلی' },
  { id: 'recruitment/new', label: 'درخواست نیرو' },
];

/** Places inside a page that have a use of their own at a desk. Whoever may not open one is not offered it. */
export const DESK_PLACES: { id: string; label: string }[] = [
  { id: 'work/unit', label: 'واحد من' },
  { id: 'hr/inbox', label: 'کارتابل اداری' },
  { id: 'hr/list', label: 'فهرست مساعده' },
  ...DESK_FORMS,
];

/** What a desk has until the administrator arranges it. */
export const DEFAULT_DESKS: Record<DeskId, DeskLink[]> = {
  management: ['page:work/unit', 'page:recruitment'],
  sales: ['docs:لیست قیمت', 'docs:کاتالوگ', 'docs:شرایط فروش', 'page:hr/new-mission', 'system:crm'],
  branch: ['page:work/unit'],
  hr: ['page:recruitment', 'page:hr/inbox', 'page:hr/list'],
  finance: ['page:hr/inbox', 'page:hr/list'],
  warehouse: [],
};

/** What the four sales lines have of their own; a shelf shows once it has a document. */
export const DEFAULT_EXTRAS: DeskExtras = {
  'sales-project': ['docs:نمونه پروژه‌ها'],
  'sales-retail': ['docs:موجودی و حراج'],
  'sales-agency': ['docs:فهرست نمایندگان'],
};

export type ParsedLink = { kind: 'page'; module: ModuleId; focus: string; label: string } | { kind: 'system'; id: string } | { kind: 'docs'; category: string; label: string };

/** Null for a link that names nothing the portal knows. */
export function parseDeskLink(link: DeskLink): ParsedLink | null {
  const at = link.indexOf(':');
  const [kind, id] = [link.slice(0, at), link.slice(at + 1)];
  if (kind === 'system') return id ? { kind, id } : null;
  if (kind === 'docs') return id && id.trim() === id && id.length <= SHELF_NAME_MAX ? { kind, category: id, label: id } : null;
  if (kind !== 'page') return null;
  const place = DESK_PLACES.find((p) => p.id === id);
  if (place) {
    const [module, focus] = id.split('/');
    return { kind, module: module as ModuleId, focus, label: place.label };
  }
  return isModuleId(id) && moduleInfo(id).group && id !== 'dashboard' && id !== 'desk' ? { kind, module: id, focus: '', label: moduleInfo(id).label } : null;
}

export const deskLinks = (stored: DeskSettings | null | undefined, desk: DeskId): DeskLink[] => stored?.[desk] ?? DEFAULT_DESKS[desk];

/** Every desk with its links, those the administrator never touched from the defaults. */
export const allDesks = (stored: DeskSettings | null | undefined) =>
  Object.fromEntries(DESKS.map((d) => [d.id, deskLinks(stored, d.id)])) as Record<DeskId, DeskLink[]>;

export const deskLabel = (id: DeskId) => DESKS.find((d) => d.id === id)!.label;

/** The desks of a person, the one of the main role first, each once. */
export const desksOf = (roles: Pick<HeldRole, 'desk' | 'isPrimary'>[]): DeskId[] =>
  [...new Set([...roles].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((r) => r.desk))].filter((d): d is DeskId => d !== '');

export const roleExtras = (stored: DeskExtras | null | undefined, roleId: string): DeskLink[] => stored?.[roleId] ?? DEFAULT_EXTRAS[roleId] ?? [];

/** The extras of every role that has any. */
export const allExtras = (stored: DeskExtras | null | undefined): DeskExtras => Object.fromEntries(Object.entries({ ...DEFAULT_EXTRAS, ...stored }).filter(([, links]) => links.length > 0));

/** What of the extras differs from the start; an emptied role stays, as empty, so it does not come back. */
export const changedExtras = (extras: DeskExtras): DeskExtras =>
  Object.fromEntries(
    [...new Set([...Object.keys(DEFAULT_EXTRAS), ...Object.keys(extras)])]
      .map((id): [string, DeskLink[]] => [id, extras[id] ?? []])
      .filter(([id, links]) => JSON.stringify(links) !== JSON.stringify(DEFAULT_EXTRAS[id] ?? [])),
  );

/** Everything at a person's desks: the main desk's links first, after each desk what their roles there add to it, each once. */
export function heldLinks(desks: DeskSettings | null | undefined, extras: DeskExtras | null | undefined, roles: Pick<HeldRole, 'desk' | 'isPrimary' | 'roleId'>[]): { link: DeskLink; desk: DeskId }[] {
  const at = new Map<DeskLink, DeskId>();
  for (const desk of desksOf(roles)) {
    const own = roles.filter((r) => r.desk === desk).flatMap((r) => roleExtras(extras, r.roleId));
    for (const link of [...deskLinks(desks, desk), ...own]) if (!at.has(link)) at.set(link, desk);
  }
  return [...at].map(([link, desk]) => ({ link, desk }));
}

/** The names of all shelves, for whoever puts a document on one. */
export const shelfNames = (desks: DeskSettings | null | undefined, extras: DeskExtras | null | undefined): string[] =>
  [...new Set([...Object.values(allDesks(desks)), ...Object.values(allExtras(extras))].flat())].flatMap((link) => {
    const to = parseDeskLink(link);
    return to?.kind === 'docs' ? [to.category] : [];
  });

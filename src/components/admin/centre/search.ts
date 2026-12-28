import type { FeatureState } from '../../../../shared/features';
import { DESKS } from '../../../../shared/org';
import { PERMISSIONS } from '../../../../shared/permissions';
import { normalizeForSearch } from '../../../../shared/search';
import { HISTORY_PAGE, isOffered, SETTING_FIELDS, SETTINGS_GROUPS, type SettingsPageInfo } from '../../../../shared/settingsCentre';
import { toPersianDigits } from '../../../lib/jalali';
import type { OrgData } from '../../../types';
import type { SettingsForm } from './useSettingsForms';

/** Something the search box finds: a page, a setting on it, a permission, a form, or a name inside a list. */
export interface SearchEntry {
  id: string;
  /** What the chip says before the colon. */
  where: string;
  title: string;
  /** Everything it may be found by, besides its title. */
  text: string;
  page: string;
  /** The element «settings-<target>» the page scrolls to. */
  target?: string;
}

interface Source {
  pages: SettingsPageInfo[];
  has: (key: string) => boolean;
  value: (key: string) => unknown;
  nameOf: (id: string) => string;
  forms: SettingsForm[];
  isAdmin: boolean;
  org: OrgData;
}

/** The words inside a list or an object a setting keeps, e.g. the units of a deputyship. */
function words(value: unknown, nameOf: (id: string) => string, depth = 0): string[] {
  if (typeof value === 'string') {
    // A person's id is found by the person's name; other ids and addresses of files are no one's words.
    const name = nameOf(value);
    return name && name !== 'همکار' ? [name] : [value];
  }
  if (depth > 4 || value === null || typeof value !== 'object') return [];
  return (Array.isArray(value) ? value : Object.values(value)).flatMap((v) => words(v, nameOf, depth + 1));
}

export function settingsIndex({ pages, has, value, nameOf, forms, isAdmin, org }: Source): SearchEntry[] {
  const open = new Map(pages.map((p) => [p.id, p]));
  const group = (id: string) => SETTINGS_GROUPS.find((g) => g.id === open.get(id)?.group)?.label ?? '';
  const entries: SearchEntry[] = pages.map((p) => ({ id: `page:${p.id}`, where: group(p.id), title: p.label, text: `${p.hint} ${p.keywords ?? ''}`, page: p.id }));
  for (const f of SETTING_FIELDS) {
    if (!open.has(f.page) || !has(f.key) || !isOffered(f.key, value('feature.roleHome') as FeatureState)) continue;
    const inside = f.kind === 'people' || f.kind === 'custom' || f.kind === 'lines' || f.kind === 'text' ? words(value(f.key), nameOf) : [];
    const options = f.kind === 'select' && f.page !== 'features' && f.options.length < 10 ? f.options.map((o) => o.label) : [];
    entries.push({
      id: f.key,
      where: group(f.page),
      title: f.label,
      text: [f.section, f.hint, f.keywords, open.get(f.page)?.label, ...inside, ...options].filter(Boolean).join(' '),
      page: f.page,
      target: f.key,
    });
  }
  // The roles and the units, by their own names, what they were called before and who holds them.
  const holders = (test: (a: OrgData['assignments'][number]) => boolean) => org.assignments.filter((a) => a.current && test(a)).map((a) => nameOf(a.personId));
  if (open.has('roles')) {
    for (const r of org.roles) {
      const text = [r.description, DESKS.find((d) => d.id === r.desk)?.label, ...holders((a) => a.roleId === r.id)].filter(Boolean).join(' ');
      entries.push({ id: `role:${r.id}`, where: group('roles'), title: `نقش ${r.name}`, text, page: 'roles', target: `org-role.${r.id}` });
    }
  }
  if (open.has('units')) {
    for (const u of org.units) entries.push({ id: `unit:${u.id}`, where: group('units'), title: `واحد ${u.name}`, text: [...u.aliases, ...holders((a) => a.unitId === u.id)].join(' '), page: 'units', target: `org-unit.${u.id}` });
  }
  if (isAdmin) {
    for (const p of PERMISSIONS) entries.push({ id: `permission:${p.key}`, where: 'اجازه', title: p.label, text: p.hint, page: 'access', target: `permission.${p.key}` });
  }
  if (open.has('forms')) {
    for (const f of forms) entries.push({ id: `form:${f.id}`, where: 'فرم‌ها', title: f.label, text: f.code, page: 'forms', target: `form.${f.id}` });
  }
  if (pages.length > 0) entries.push({ id: 'page:history', where: 'مرکز تنظیمات', title: 'سابقهٔ تغییرها', text: 'تاریخچه برگرداندن چه کسی کی تغییر داد لاگ', page: HISTORY_PAGE });
  return entries;
}

const splitWords = (text: string) => normalizeForSearch(text).split(/\s+/).filter(Boolean);

/** The entries that hold every word of the query; those named by it come first. */
export function searchSettings(index: SearchEntry[], forms: SettingsForm[], query: string): SearchEntry[] {
  const asked = splitWords(query);
  if (asked.length === 0) return [];
  // «پشتیبانگیری» and «پشتیبان گیری» are the same word to whoever looks for it.
  const matches = (text: string) => {
    const normal = normalizeForSearch(text);
    const joined = normal.replace(/\s+/g, '');
    return asked.every((w) => normal.includes(w)) || joined.includes(asked.join(''));
  };
  const found = index
    .filter((e) => matches(`${e.where} ${e.title} ${e.text}`))
    .map((e) => ({ e, rank: matches(e.title) ? 0 : 1 }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ e }) => e);
  // The approval paths a role or a step stands in are told together: «فرم‌ها: ۴ مسیر تأیید».
  const paths = index.some((e) => e.id === 'page:forms') ? forms.filter((f) => f.steps.some((s) => matches(`${s.label} ${s.signer}`))) : [];
  if (paths.length > 0) {
    const chip: SearchEntry = { id: 'paths', where: 'فرم‌ها', title: `${toPersianDigits(paths.length)} مسیر تأیید`, text: '', page: 'forms', target: `form.${paths[0].id}` };
    found.splice(Math.min(1, found.length), 0, chip);
  }
  return found;
}

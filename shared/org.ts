// «سازمان و نقش‌ها»: the organisation's units, what people do in it (roles) and who holds which role, where and
// for how long. Approval paths, audiences, the menu and the home page read it. It is apart from the access
// level (shared/permissions.ts), which only says what someone manages in the portal; a role may add to it.

import type { Permission } from './permissions.js';
import { cleanDepartmentName, departmentKey } from './departments.js';

export type UnitKind = 'deputyship' | 'unit' | 'branch';
export const UNIT_KINDS: { id: UnitKind; label: string }[] = [
  { id: 'deputyship', label: 'معاونت' },
  { id: 'unit', label: 'واحد' },
  { id: 'branch', label: 'شعبه' },
];

/** «واحد فروش», but not «معاونت معاونت فروش» for a name that starts with its kind already. */
export function unitTitle({ name, kind }: { name: string; kind: UnitKind }): string {
  const label = UNIT_KINDS.find((k) => k.id === kind)!.label;
  return name.startsWith(`${label} `) ? name : `${label} ${name}`;
}

export interface OrgUnit {
  id: string;
  name: string;
  parentId: string | null;
  kind: UnitKind;
  /** Colleagues can be placed in it; a deputyship may only group other units. */
  listed: boolean;
  /** Names it had before. */
  aliases: string[];
  position: number;
}

/** A job is what someone is in the company; a duty is their part in one process (a committee, a clearance). */
export type OrgRoleKind = 'job' | 'duty';
/** Whether a role is held for one unit (its head) or for the whole company. */
export type OrgRoleScope = 'company' | 'unit';

/** The desk («میز») a role brings to the menu; '' for none. */
export const DESKS = [
  { id: 'management', label: 'مدیریت' },
  { id: 'sales', label: 'فروش' },
  { id: 'branch', label: 'شعبه' },
  { id: 'hr', label: 'منابع انسانی' },
  { id: 'finance', label: 'مالی' },
  { id: 'warehouse', label: 'انبار و بازرگانی' },
] as const;
export type Desk = (typeof DESKS)[number]['id'] | '';

export interface OrgRole {
  id: string;
  name: string;
  description: string;
  kind: OrgRoleKind;
  scope: OrgRoleScope;
  single: boolean;
  desk: Desk;
  permissions: Permission[];
  position: number;
  /** Made by the portal: its approval paths and settings know it by its id, so it is not deleted. */
  builtIn: boolean;
}

/** Someone's holding of a role. `current` is false for one that starts later. */
export interface OrgAssignment {
  id: number;
  personId: string;
  roleId: string;
  unitId: string | null;
  fromDate: string;
  toDate: string | null;
  isPrimary: boolean;
  current: boolean;
}

/** What the portal knows of a person's roles today; the first is the main one. */
export interface HeldRole {
  roleId: string;
  name: string;
  kind: OrgRoleKind;
  desk: Desk;
  unitId: string | null;
  unitName: string;
  isPrimary: boolean;
}

export interface OrgAdoption {
  at: string;
  /** Names in the old lists that belong to nobody in the portal any more: where, and the id it held. */
  missing: { roleId: string; unit: string; personId: string }[];
}

type BuiltInRole = Omit<OrgRole, 'permissions' | 'builtIn' | 'position'>;
const job = (id: string, name: string, description: string, desk: Desk = '', extra: Partial<BuiltInRole> = {}): BuiltInRole => ({
  id,
  name,
  description,
  kind: 'job',
  scope: 'company',
  single: false,
  desk,
  ...extra,
});
const duty = (id: string, name: string, description: string, single = false): BuiltInRole => ({ ...job(id, name, description, '', { single }), kind: 'duty' });

/**
 * The roles the portal starts with. Names, desks and permissions are changed in the portal, and roles are added
 * there; this is only what a missing one is made from (server/roles.ts `ensureRoles`).
 */
export const BUILT_IN_ORG_ROLES: BuiltInRole[] = [
  job('ceo', 'مدیرعامل / قائم‌مقام', 'تأیید نهایی درخواست نیرو و تصمیم‌های جذب.', 'management'),
  job('deputy', 'معاون', 'معاون یک معاونت؛ مرحلهٔ «معاونت» درخواست‌های واحدهای زیر آن با اوست.', 'management', { scope: 'unit', single: true }),
  job('unit-head', 'مدیر واحد', 'مسئول یک واحد؛ مرحلهٔ «مدیر واحد» درخواست‌های آن واحد با اوست.', 'management', { scope: 'unit', single: true }),
  job('branch-manager', 'مدیر شعبه', 'مسئول یک شعبه؛ همان کار مدیر واحد را برای شعبه می‌کند.', 'branch', { scope: 'unit', single: true }),
  job('sales-project', 'فروشندهٔ پروژه‌ای', 'فروش به پروژه‌ها و کارفرمایان.', 'sales'),
  job('sales-retail', 'فروشندهٔ مسکونی و اوت‌لت', 'فروش مسکونی و اوت‌لت.', 'sales'),
  job('sales-agency', 'کارشناس نمایندگی‌ها', 'فروش از راه نمایندگی‌ها.', 'sales'),
  job('sales-branch', 'فروشندهٔ شعبه', 'فروش در شعبه‌ها.', 'sales'),
  job('hr-manager', 'مدیر اداری و منابع انسانی', 'مساعده، مأموریت و درخواست نیرو را تأیید می‌کند. اگر چند نفر باشند، تأیید یکی کافی است.', 'hr'),
  job('hr-expert', 'کارشناس اداری و منابع انسانی', 'کارشناس جذب، آموزش و امور اداری.', 'hr'),
  job('finance-manager', 'مدیر مالی', 'فهرست مساعده و مساعدهٔ مأموریت را برای پرداخت تأیید می‌کند.', 'finance'),
  job('finance-expert', 'کارشناس مالی', 'کارشناس حسابداری و مالی.', 'finance'),
  job('warehouse-keeper', 'انبار و بازرگانی', 'انباردار، تدارکات و بازرگانی.', 'warehouse'),
  job('it-expert', 'کارشناس فناوری اطلاعات', 'پشتیبانی، شبکه و نرم‌افزار.'),
  job('marketing', 'کارشناس بازاریابی و طراحی', 'بازاریابی، محتوا و طراحی.'),
  job('after-sales', 'کارشناس خدمات پس از فروش', 'پیگیری شکایت و خدمات مشتری.'),
  job('staff', 'همکار ستادی', 'برای همکاری که هیچ‌یک از نقش‌های دیگر را ندارد.'),
  duty('meeting-secretary', 'دبیر جلسه', 'نوشتن و پیگیری صورت‌جلسه‌ها.'),
  duty('payment', 'ثبت پرداخت در مالی', 'معمولاً کارشناس حقوق و دستمزد: «پرداخت شد» و تسویهٔ مأموریت با اوست.'),
  duty('treasury', 'خزانه‌داری (تسویه‌حساب)', 'در تسویه‌حساب خروج امضا می‌کند.'),
  duty('clearance-warehouse', 'انبار (تسویه‌حساب)', 'در تسویه‌حساب خروج از طرف انبار امضا می‌کند.'),
  duty('clearance-it', 'انفورماتیک (تسویه‌حساب)', 'در تسویه‌حساب خروج از طرف انفورماتیک امضا می‌کند.'),
  duty('assets', 'جمع‌دار اموال', 'در تسویه‌حساب خروج امضا می‌کند.'),
  duty('psychologist', 'مشاور روان‌شناسی صنعتی و سازمانی', 'در جابه‌جایی نظر می‌دهد.'),
  duty('hr-committee', 'عضو کمیتهٔ منابع انسانی', 'نظر کمیته در جابه‌جایی و تغییر حقوق.'),
  duty('technical-chair', 'رئیس کمیتهٔ فنی منابع انسانی', 'طرح‌ریزی مسیر جذب و صورتجلسهٔ کمیته را تأیید می‌کند.', true),
  duty('technical-secretary', 'دبیر کمیتهٔ فنی منابع انسانی', 'صورتجلسهٔ کمیته را می‌نویسد.', true),
  duty('technical-member', 'عضو کمیتهٔ فنی منابع انسانی', ''),
  duty('high-chair', 'رئیس کمیتهٔ عالی منابع انسانی', 'صورتجلسهٔ کمیته و تصمیم نهایی جذب، هرجا طرح گفته باشد.', true),
  duty('high-secretary', 'دبیر کمیتهٔ عالی منابع انسانی', 'صورتجلسهٔ کمیته را می‌نویسد.', true),
  duty('high-member', 'عضو کمیتهٔ عالی منابع انسانی', ''),
  duty('onboarding-it', 'مسئول انفورماتیک جامعه‌پذیری', 'رایانه، تلفن و حساب‌های همکار تازه را آماده می‌کند.', true),
];
const BUILT_IN_IDS = new Set(BUILT_IN_ORG_ROLES.map((r) => r.id));
export const isBuiltInOrgRole = (id: string) => BUILT_IN_IDS.has(id);

/** The head of a unit is its «مدیر واحد», of a branch its «مدیر شعبه»; both sign as the unit's head. */
export const HEAD_ROLES = ['unit-head', 'branch-manager'];
export const headRoleOf = (unit: Pick<OrgUnit, 'kind'>) => (unit.kind === 'branch' ? 'branch-manager' : 'unit-head');

/** Roles whose holders decide or sign in the portal, so they must be able to sign in. */
const DECIDES = ['ceo', 'deputy', 'unit-head', 'branch-manager', 'hr-manager', 'finance-manager'];
export const needsAccount = (role: Pick<OrgRole, 'id' | 'kind' | 'permissions'>) => role.kind === 'duty' || role.permissions.length > 0 || DECIDES.includes(role.id);

const GUESSES: [RegExp, string][] = [
  [/پس از فروش|شکایت|گارانتی/, 'after-sales'],
  [/نمایندگی|نمایندگان/, 'sales-agency'],
  [/فروش.*(پروژه)|پروژه.*فروش/, 'sales-project'],
  [/فروش.*(مسکونی|اوت)|(مسکونی|اوت).*فروش/, 'sales-retail'],
  [/فروش.*شعبه|شعبه.*فروش/, 'sales-branch'],
  [/فروش/, ''],
  [/مالی|حسابدار|خزانه|حقوق و دستمزد/, 'finance-expert'],
  [/منابع انسانی|جذب و استخدام|امور اداری|کارگزینی/, 'hr-expert'],
  [/انبار|تدارکات|بازرگانی|لجستیک|ترخیص/, 'warehouse-keeper'],
  [/فناوری اطلاعات|شبکه|نرم.?افزار|انفورماتیک|(^|[^a-z])it([^a-z]|$)/i, 'it-expert'],
  [/بازاریابی|مارکتینگ|گرافی|محتوا|برند|طراح/, 'marketing'],
];
/**
 * The job someone probably has, from their title and then their unit, for a person to confirm. Never one that
 * signs or decides: those are given knowingly.
 */
export function suggestJob(position: string, department: string, roles: Pick<OrgRole, 'id' | 'kind' | 'permissions'>[]): string | null {
  const title = cleanDepartmentName(position);
  if (/^(مدیر|معاون|رئیس|سرپرست|قائم)/.test(title)) return null;
  const guess = (text: string) => GUESSES.find(([words]) => words.test(text))?.[1];
  const id = guess(title) || guess(`${title} ${cleanDepartmentName(department)}`) || null;
  const role = roles.find((r) => r.id === id);
  return role && role.kind === 'job' && !needsAccount(role) ? role.id : null;
}

export const isBranchName = (name: string) => departmentKey(name).startsWith('شعبه');

/** Whether an assignment is in force on `today` (Jalali). */
export const inForce = (a: { fromDate: string; toDate: string | null; endedAt?: Date | null }, today: string) =>
  !a.endedAt && a.fromDate <= today && (a.toDate === null || a.toDate >= today);

/** A person's roles, the main one first: the one marked, or else their first job in the list's order. */
export function sortHeld(held: (HeldRole & { position: number })[]): HeldRole[] {
  const main = held.find((h) => h.isPrimary && h.kind === 'job') ?? [...held].filter((h) => h.kind === 'job').sort((a, b) => a.position - b.position)[0];
  return [...held]
    .sort((a, b) => Number(b === main) - Number(a === main) || a.position - b.position)
    .map(({ position: _position, ...h }) => ({ ...h, isPrimary: h.roleId === main?.roleId && h.unitId === main.unitId }));
}

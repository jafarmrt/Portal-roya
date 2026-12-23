import type { CaseFormDef, CaseRoleKey, CaseWho } from './hrCases.js';
import type { OrgRoleKey } from './hrServices.js';
import type { OrgRole } from './org.js';

// How the approval paths' words for people (shared/hrCases.ts `CaseWho`) and the older settings' lists name the
// organisation's roles (shared/org.ts).

export const STRUCTURE_ROLES: Record<OrgRoleKey, string> = { hrManagerIds: 'hr-manager', financeManagerIds: 'finance-manager', paymentIds: 'payment', ceoIds: 'ceo' };
export const CASE_ROLE_IDS: Record<CaseRoleKey, string> = {
  treasuryIds: 'treasury',
  warehouseIds: 'clearance-warehouse',
  itIds: 'clearance-it',
  assetsIds: 'assets',
  psychologistIds: 'psychologist',
  committeeIds: 'hr-committee',
};

/** The roles a path calls by a word of their own above; the rest are `role:<id>` there. */
const NAMED = new Set<string>([...Object.values(STRUCTURE_ROLES), ...Object.values(CASE_ROLE_IDS)]);
/** The roles of the company a step can go to besides those: every job, and the duties made in the portal or by it. */
export const pathRoles = <T extends Pick<OrgRole, 'id' | 'name' | 'scope'>>(roles: Iterable<T>): { id: string; label: string }[] =>
  [...roles].filter((r) => r.scope === 'company' && !NAMED.has(r.id)).map((r) => ({ id: r.id, label: r.name }));

/** The role a step's word names; none for those of the request itself (its unit's head, its sender, a person in it). */
export function roleOfWho(who: CaseWho): string | null {
  if (who.startsWith('role:')) return who.slice(5);
  const fixed: Record<string, string> = { hr: 'hr-manager', finance: 'finance-manager', payment: 'payment', ceo: 'ceo', ...CASE_ROLE_IDS };
  return fixed[who] ?? null;
}

/** Who each approval of a form's path is with; `needed` leaves out the steps passed over when nobody holds their role. */
export const formApprovals = (def: CaseFormDef, needed = false): CaseWho[][] =>
  def.steps.filter((s) => !needed || !s.optional).flatMap((s) => (s.parts?.length ? s.parts.map((p) => p.who) : [s.who]));

/** The roles a form's path goes to. */
export const formRoleIds = (def: CaseFormDef): string[] => [
  ...new Set(
    formApprovals(def)
      .flat()
      .map(roleOfWho)
      .filter((id): id is string => id !== null),
  ),
];

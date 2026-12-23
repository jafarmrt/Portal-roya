import type { CaseFormDef, CaseRoleKey, CaseWho } from './hrCases.js';
import type { OrgRoleKey } from './hrServices.js';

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

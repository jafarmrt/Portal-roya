import type { OrgStructure, StoredOrgStructure } from '../shared/hrServices.js';
import type { CaseRoles } from '../shared/hrCases.js';
import { db } from './db/index.js';
import { CASE_ROLE_IDS, STRUCTURE_ROLES } from '../shared/orgPaths.js';
import { loadOrg, lockOrg, type Org, type OrgActor, saveDeputyships, setHolders } from './org.js';

// «ساختار سازمانی» and the managers' forms' roles, in the shape their settings pages and the process engine read:
// lists of people by role. Both are views of the organisation's roles (server/org.ts), where they are kept.

export const structureOf = (org: Org): OrgStructure => ({
  deputies: org.deputyships(),
  hrManagerIds: org.holders(STRUCTURE_ROLES.hrManagerIds),
  ceoIds: org.holders(STRUCTURE_ROLES.ceoIds),
  financeManagerIds: org.holders(STRUCTURE_ROLES.financeManagerIds),
  paymentIds: org.holders(STRUCTURE_ROLES.paymentIds),
});

export const caseRolesOf = (org: Org) =>
  Object.fromEntries(Object.entries(CASE_ROLE_IDS).map(([key, roleId]) => [key, org.holders(roleId)])) as unknown as CaseRoles;

export const loadOrgStructure = async (): Promise<OrgStructure> => structureOf(await loadOrg());

/** Saves the roles given and keeps the rest as they are. */
export async function saveOrgStructure(actor: OrgActor, { deputies, ...roles }: StoredOrgStructure): Promise<OrgStructure> {
  await db.transaction(async (tx) => {
    await lockOrg(tx);
    if (deputies) await saveDeputyships(tx, actor, deputies);
    const org = await loadOrg(new Date(), tx);
    for (const [key, ids] of Object.entries(roles)) if (ids) await setHolders(tx, actor, org, STRUCTURE_ROLES[key as keyof typeof STRUCTURE_ROLES], ids);
  });
  return loadOrgStructure();
}

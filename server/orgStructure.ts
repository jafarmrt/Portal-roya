import { eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { settings } from './db/schema.js';
import { type OrgStructure, orgStructure, type StoredOrgStructure } from '../shared/hrServices.js';

// «ساختار سازمانی»: who holds the roles the portal's approval chains go through. Shared by «جذب و استخدام»
// (deputyships, the HR manager and the CEO) and «اداری و منابع انسانی» (also finance and payment).

export async function loadOrgStructure(): Promise<OrgStructure> {
  const [row] = await db.select({ org: settings.orgStructure, recruitment: settings.recruitment }).from(settings).where(eq(settings.id, 'global'));
  return orgStructure(row?.org, row?.recruitment);
}

/** Saves the roles given and keeps the rest as they are. */
export async function saveOrgStructure(changes: StoredOrgStructure): Promise<OrgStructure> {
  const next = { ...(await loadOrgStructure()), ...changes };
  await db.update(settings).set({ orgStructure: next }).where(eq(settings.id, 'global'));
  return next;
}

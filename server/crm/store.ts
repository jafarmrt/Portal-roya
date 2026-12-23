import { desc, eq } from 'drizzle-orm';
import { CRM_MODULES, type CrmSettings, crmSettings, sourceReady } from '../../shared/crm.js';
import type { SessionUser } from '../auth.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { crmSyncs, settings } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { ensureSettings } from '../settings.js';
import { recordScope } from '../settingsHistory.js';

/** Whether .env has the CRM's address and sign-in; whether they work is another matter. */
export const isCrmSetUp = () => config.crm !== null;

/** The kinds of record whose fields were chosen; none = nothing can be read yet. */
export const readyModules = (rules: CrmSettings) => CRM_MODULES.filter((m) => sourceReady(rules.sources[m]));

export async function loadCrmSettings(): Promise<CrmSettings> {
  return crmSettings((await ensureSettings()).crm);
}

export async function saveCrmSettings(actor: SessionUser, next: CrmSettings) {
  const before = await loadCrmSettings();
  await db.update(settings).set({ crm: next }).where(eq(settings.id, 'global'));
  await recordScope(actor, 'crm', before, next);
  broadcastChange('crm');
}

/** The last reading that worked: what the list is, and how old. */
export async function lastGoodCrm() {
  const [row] = await db.select({ id: crmSyncs.id, startedAt: crmSyncs.startedAt }).from(crmSyncs).where(eq(crmSyncs.ok, true)).orderBy(desc(crmSyncs.id)).limit(1);
  return row;
}

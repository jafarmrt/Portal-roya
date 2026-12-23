import { desc, eq } from 'drizzle-orm';
import { type SalesSettings, salesSettings } from '../../shared/sales.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { salesSyncs, settings } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { ensureSettings } from '../settings.js';
import { recordScope } from '../settingsHistory.js';
import { salesViewNames } from './views.js';

/** Whether .env names the views; whether they answer is another matter. */
export const isSalesSetUp = () => salesViewNames().length > 0;

export async function loadSalesSettings(): Promise<SalesSettings> {
  return salesSettings((await ensureSettings()).sales);
}

export async function saveSalesSettings(actor: SessionUser, next: SalesSettings) {
  const before = await loadSalesSettings();
  await db.update(settings).set({ sales: next }).where(eq(settings.id, 'global'));
  await recordScope(actor, 'sales', before, next);
  broadcastChange('sales');
}

/** The last reading that worked: what the figures are, and how old. */
export async function lastGood() {
  const [row] = await db.select({ id: salesSyncs.id, startedAt: salesSyncs.startedAt }).from(salesSyncs).where(eq(salesSyncs.ok, true)).orderBy(desc(salesSyncs.id)).limit(1);
  return row;
}

export const isStale = (at: Date, now: Date, rules: SalesSettings) => now.getTime() - at.getTime() > rules.staleHours * 60 * 60 * 1000;

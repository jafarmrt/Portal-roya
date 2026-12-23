import { and, count, desc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import moment from 'moment-jalaali';
import type { SalesSettings } from '../../shared/sales.js';
import type { SessionUser } from '../auth.js';
import { config } from '../config.js';
import { connectionFailed, connectionWorked } from '../connections.js';
import { db } from '../db/index.js';
import { salesDaily, salesSyncs, salesTargets, salesUnitMembers, salesUnits } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { HttpError } from '../http.js';
import { createNotifications } from '../notify.js';
import { RahkaranUnavailableError } from '../rahkaran.js';
import { idsWithPermission } from '../roles.js';
import { forgetFigures } from './figures.js';
import { celebrate, claimMoment } from './moments.js';
import { isSalesSetUp, isStale, lastGood, loadSalesSettings } from './store.js';
import { readSalesViews, type SalesViews } from './views.js';

// Copies Rahkaran's sales views into the portal: once a night in full, and through the working day the last
// two months again. The pages only read the copy, so a view that is down leaves the last good figures.

const KEEP_SYNCS = 100;
/** A failed night run is tried again after this long. */
const RETRY_MS = 60 * 60 * 1000;

/** The first day of the previous Jalali month: what the daytime runs read again. */
function recentFrom(now: Date) {
  const start = moment(now).subtract(1, 'jMonth').startOf('jMonth');
  return { day: start.format('jYYYY/jMM/jDD'), sql: start.format('YYYYMMDD') };
}

let running: Promise<Record<string, number>> | null = null;

/** Reads the views now. `actor` is who asked for it, null for the scheduled runs. One at a time. */
export function syncSales(actor: SessionUser | null, { full = true, now = new Date(), read = readSalesViews }: { full?: boolean; now?: Date; read?: typeof readSalesViews } = {}) {
  if (running) throw new HttpError(409, 'خواندن تارگت و فروش همین حالا در جریان است؛ چند لحظه بعد نتیجه را ببینید.');
  running = run(actor, full, now, read).finally(() => {
    running = null;
  });
  return running;
}

/** Figures do not vanish: empty where there were some is a fault of the view, and the last copy stays. */
async function refuseEmpty(views: SalesViews, from: string | null) {
  const rows = async (query: Promise<{ n: number }[]>) => (await query)[0].n;
  if (views.targets.length === 0 && (await rows(db.select({ n: count() }).from(salesTargets))) > 0) throw new RahkaranUnavailableError('ویوی تارگت هیچ ردیفی برنگرداند.');
  if (views.daily.length === 0 && (await rows(db.select({ n: count() }).from(salesDaily).where(from ? gte(salesDaily.day, from) : undefined))) > 0) {
    throw new RahkaranUnavailableError('ویوی فروش روزانه هیچ ردیفی برنگرداند.');
  }
  if (views.targets.length === 0 && views.daily.length === 0) throw new RahkaranUnavailableError('ویوهای تارگت و فروش خالی‌اند.');
}

async function run(actor: SessionUser | null, full: boolean, now: Date, read: typeof readSalesViews) {
  const recent = recentFrom(now);
  let views: SalesViews;
  try {
    views = await read(full ? null : recent.sql);
    await refuseEmpty(views, full ? null : recent.day);
  } catch (err) {
    connectionFailed('sales', err);
    await record(actor, now, full, err instanceof Error ? err.message : String(err), {});
    throw err;
  }
  const { units, targets, daily, members, skipped } = views;
  // The view may give older days than asked for; those stay as the night run left them.
  const days = full ? daily : daily.filter((r) => r.day >= recent.day);
  const [{ n: before }] = await db.select({ n: count() }).from(salesSyncs).where(eq(salesSyncs.ok, true));
  await db.transaction(async (tx) => {
    await tx.delete(salesUnits);
    await tx.delete(salesTargets);
    await tx.delete(salesUnitMembers);
    await tx.delete(salesDaily).where(full ? undefined : gte(salesDaily.day, recent.day));
    if (units.length) await tx.insert(salesUnits).values(units);
    for (let i = 0; i < targets.length; i += 1000) await tx.insert(salesTargets).values(targets.slice(i, i + 1000));
    for (let i = 0; i < members.length; i += 1000) await tx.insert(salesUnitMembers).values(members.slice(i, i + 1000));
    for (let i = 0; i < days.length; i += 1000) await tx.insert(salesDaily).values(days.slice(i, i + 1000));
  });
  const counts = { units: units.length, targets: targets.length, days: days.length, members: members.length, skipped };
  connectionWorked('sales');
  await record(actor, now, full, '', counts);
  forgetFigures();
  // What was reached before the very first reading is not news.
  await celebrate(now, before === 0);
  broadcastChange('sales');
  return counts;
}

async function record(actor: SessionUser | null, startedAt: Date, full: boolean, error: string, counts: Record<string, number>) {
  await db.insert(salesSyncs).values({ startedAt, actorId: actor?.id ?? null, full, ok: !error, error: error.slice(0, 1000), counts });
  // The last good run stays however many failed after it: the pages tell their age by it.
  const old = await db.select({ id: salesSyncs.id }).from(salesSyncs).orderBy(desc(salesSyncs.id)).offset(KEEP_SYNCS);
  const good = await lastGood();
  const gone = old.map((r) => r.id).filter((id) => id !== good?.id);
  if (gone.length) await db.delete(salesSyncs).where(inArray(salesSyncs.id, gone));
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** Which reading is due now, if any: the night's full one from RAHKARAN_SYNC_HOUR on, else the daytime's. */
export async function dueSync(now: Date, rules: SalesSettings): Promise<'full' | 'recent' | null> {
  const hour = now.getHours();
  const age = (d: Date) => now.getTime() - d.getTime();
  const latest = async (full?: boolean) =>
    (
      await db
        .select()
        .from(salesSyncs)
        .where(and(isNull(salesSyncs.actorId), full === undefined ? undefined : eq(salesSyncs.full, full), lt(salesSyncs.startedAt, new Date(now.getTime() + 1))))
        .orderBy(desc(salesSyncs.id))
        .limit(1)
    )[0];
  const night = await latest(true);
  if (hour >= (config.rahkaran?.syncHour ?? 4) && !(night && sameDay(night.startedAt, now) && (night.ok || age(night.startedAt) < RETRY_MS))) return 'full';
  if (hour < rules.fromHour || hour >= rules.toHour) return null;
  const last = await latest();
  // Half a minute of grace, so an hourly run does not slip by a minute every time.
  return !last || age(last.startedAt) >= rules.everyMinutes * 60_000 - 30_000 ? 'recent' : null;
}

/** Called every minute by the scheduler; returns whether it read the views. */
export async function processSalesSync(now = new Date()) {
  if (!isSalesSetUp() || running) return false;
  const rules = await loadSalesSettings();
  await warnStale(now, rules);
  const due = await dueSync(now, rules);
  if (!due) return false;
  try {
    await syncSales(null, { full: due === 'full', now });
  } catch (err) {
    console.error('Sales sync failed:', err instanceof Error ? err.message : err);
  }
  return true;
}

/** The cards went out of sight because the figures are too old: the admins are told once each time. */
async function warnStale(now: Date, rules: SalesSettings) {
  const good = await lastGood();
  if (!good || !isStale(good.startedAt, now, rules)) return;
  const day = moment(now);
  if (!(await claimMoment(`stale:${good.id}`, day.jYear(), day.jMonth() + 1, 0, ''))) return;
  await createNotifications(await idsWithPermission('settings.manage'), {
    title: 'تارگت و فروش از راهکاران خوانده نمی‌شود',
    message: 'عددهای تارگت و فروش کهنه شده‌اند و از داشبورد همکاران پنهان شدند. جزئیات در «مرکز تنظیمات»، صفحهٔ «تارگت فروش» است.',
    type: 'system',
    linkTab: 'admin',
    linkId: 'sales',
  });
}

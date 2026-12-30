import { and, desc, isNull, lt, ne } from 'drizzle-orm';
import moment from 'moment-jalaali';
import type { CrmModule, CrmSettings, CrmSource } from '../../shared/crm.js';
import type { SessionUser } from '../auth.js';
import { connectionFailed, connectionWorked } from '../connections.js';
import { db } from '../db/index.js';
import { crmItems, crmSyncs } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { HttpError } from '../http.js';
import { cleanText } from '../rahkaran.js';
import { crmRecords } from './sarv.js';
import { isCrmSetUp, lastGoodCrm, loadCrmSettings, readyModules } from './store.js';

// Copies what is to be followed up from the CRM: only open records of the chosen kinds, around today, and of each
// only the chosen fields. The pages read the copy, so a CRM that is down leaves the last list.

const KEEP_SYNCS = 100;

export type CrmItemRow = typeof crmItems.$inferInsert;

/** A date of the CRM as a Jalali day and a clock time here; null for none. A time with its offset is moved to ours. */
export function crmDay(value: unknown): { day: string; time: string } | null {
  const text = String(value ?? '').trim();
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
  if (!m || m[1] === '0000-00-00') return null;
  const at = m[3] ? moment(new Date(text.replace(' ', 'T'))) : moment(`${m[1]}T${m[2] ?? '12:00'}`, 'YYYY-MM-DDTHH:mm', true);
  if (!at.isValid()) return null;
  const time = m[2] ? at.format('HH:mm') : '';
  return { day: at.format('jYYYY/jMM/jDD'), time: time === '00:00' ? '' : time };
}

const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#039;': "'", '&#39;': "'", '&nbsp;': ' ', '&amp;': '&' };
/** The CRM gives some fields as a piece of its page, such as a number inside a link; only the words are kept. */
export const plainText = (value: unknown) => cleanText(String(value ?? '').replace(/<\/?[a-z][^<>]*>/gi, ' ').replace(/&(?:lt|gt|quot|#0?39|nbsp|amp);/g, (e) => ENTITIES[e]));

/** One record as the portal keeps it; null for one that is done, has no date or belongs to nobody. */
export function toItem(module: CrmModule, source: CrmSource, record: Record<string, unknown>): CrmItemRow | null {
  const text = (field: string) => (field ? plainText(record[field]) : '');
  const when = crmDay(record[source.date]);
  const ownerId = text(source.owner);
  if (!when || !ownerId || (source.status && source.closed.includes(String(record[source.status] ?? '')))) return null;
  return {
    module,
    recordId: String(record.id),
    subject: (text(source.subject) || 'بدون موضوع').slice(0, 300),
    customer: text(source.customer).slice(0, 200),
    ownerId: ownerId.slice(0, 100),
    ownerName: text(source.ownerName).slice(0, 200),
    day: when.day,
    time: when.time,
  };
}

/** The first and last day read of a kind of record. */
export function windowOf(module: CrmModule, rules: CrmSettings, now: Date) {
  const day = (n: number) => moment(now).add(n, 'day');
  const ahead = module === 'Leads' ? 0 : rules.aheadDays;
  return { from: day(-rules.pastDays), to: day(ahead) };
}

let running: Promise<Partial<Record<CrmModule, number>>> | null = null;

/** Reads the CRM now. `actor` is who asked for it, null for the scheduled runs. One at a time. */
export function syncCrm(actor: SessionUser | null, { now = new Date(), read = crmRecords }: { now?: Date; read?: typeof crmRecords } = {}) {
  if (running) throw new HttpError(409, 'خواندن از CRM همین حالا در جریان است؛ چند لحظه بعد نتیجه را ببینید.');
  running = run(actor, now, read).finally(() => {
    running = null;
  });
  return running;
}

async function run(actor: SessionUser | null, now: Date, read: typeof crmRecords) {
  const rules = await loadCrmSettings();
  const counts: Partial<Record<CrmModule, number>> = {};
  const items: CrmItemRow[] = [];
  try {
    for (const module of readyModules(rules)) {
      const source = rules.sources[module];
      const { from, to } = windowOf(module, rules, now);
      const fields = [...new Set([source.subject, source.date, source.owner, source.ownerName, source.customer, source.status].filter(Boolean))];
      // A day more on both sides: the CRM may keep its times in another time zone.
      const sqlDay = (d: moment.Moment, n: number) => d.clone().add(n, 'day').format('YYYY-MM-DD');
      const records = await read(module, { fields, date: source.date, from: sqlDay(from, -1), to: sqlDay(to, 1) });
      const [first, last] = [from.format('jYYYY/jMM/jDD'), to.format('jYYYY/jMM/jDD')];
      const kept = records.map((r) => toItem(module, source, r)).filter((i): i is CrmItemRow => i !== null && i.day >= first && i.day <= last);
      // Records without the chosen owner or date mean the wrong field was chosen, not that there is nothing to do.
      if (records.length > 0 && records.every((r) => crmDay(r[source.date]) === null || !r[source.owner])) {
        throw new Error(`${module}: none of ${records.length} records has a value in «${source.date}» and «${source.owner}».`);
      }
      counts[module] = kept.length;
      items.push(...kept);
    }
  } catch (err) {
    connectionFailed('crm', err);
    await record(actor, now, err instanceof Error ? err.message : String(err), {});
    broadcastChange('crm');
    throw err;
  }
  await db.transaction(async (tx) => {
    await tx.delete(crmItems);
    for (let i = 0; i < items.length; i += 500) await tx.insert(crmItems).values(items.slice(i, i + 500));
  });
  connectionWorked('crm');
  await record(actor, now, '', counts);
  broadcastChange('crm');
  return counts;
}

async function record(actor: SessionUser | null, startedAt: Date, error: string, counts: Partial<Record<CrmModule, number>>) {
  await db.insert(crmSyncs).values({ startedAt, actorId: actor?.id ?? null, ok: !error, error: error.slice(0, 1000), counts });
  const [oldest] = await db.select({ id: crmSyncs.id }).from(crmSyncs).orderBy(desc(crmSyncs.id)).offset(KEEP_SYNCS - 1).limit(1);
  const good = await lastGoodCrm();
  // The last good run stays however many failed after it: the pages tell their age by it.
  if (oldest) await db.delete(crmSyncs).where(and(lt(crmSyncs.id, oldest.id), good ? ne(crmSyncs.id, good.id) : undefined));
}

/** Whether the next scheduled reading is due. */
export async function crmSyncDue(now: Date, rules: CrmSettings) {
  const hour = now.getHours();
  if (hour < rules.fromHour || hour >= rules.toHour) return false;
  const [last] = await db.select({ at: crmSyncs.startedAt }).from(crmSyncs).where(isNull(crmSyncs.actorId)).orderBy(desc(crmSyncs.id)).limit(1);
  // Half a minute of grace, so a run does not slip by a minute every time.
  return !last || now.getTime() - last.at.getTime() >= rules.everyMinutes * 60_000 - 30_000;
}

/** Called every minute by the scheduler; returns whether it read the CRM. */
export async function processCrmSync(now = new Date()) {
  if (!isCrmSetUp() || running) return false;
  const rules = await loadCrmSettings();
  if (readyModules(rules).length === 0 || !(await crmSyncDue(now, rules))) return false;
  try {
    await syncCrm(null, { now });
  } catch (err) {
    console.error('CRM sync failed:', err instanceof Error ? err.message : err);
  }
  return true;
}

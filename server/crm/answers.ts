import { and, desc, eq, inArray } from 'drizzle-orm';
import { type CrmModule, type CrmSettings, type CrmStatus, type FollowUp, type FollowUpAnswer, type FollowUpCounts, FOLLOW_UP_GROUPS, groupOf, NO_COUNTS, type TeamLine } from '../../shared/crm.js';
import { featureState } from '../../shared/features.js';
import { toJalali } from '../../shared/jalali.js';
import { ADMIN_ROLE_ID } from '../../shared/permissions.js';
import { can, type SessionUser } from '../auth.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { crmItems, crmSyncs, employees } from '../db/schema.js';
import { withoutSecrets } from '../errorLog.js';
import { featureConfig } from '../features.js';
import { loadManagers } from '../managers.js';
import { cleanText } from '../rahkaran.js';
import { managedInSales } from '../sales/answers.js';
import { fullName } from '../serializers.js';
import { sampleFollowUps } from './sample.js';
import { isCrmSetUp, lastGoodCrm, loadCrmSettings } from './store.js';

// Who sees what of «پیگیری مشتریان»: the records themselves are for the person they belong to in the CRM; whoever
// manages them sees how many there are, not what they are.

type Item = Pick<typeof crmItems.$inferSelect, 'module' | 'recordId' | 'subject' | 'customer' | 'day' | 'time'>;

const urlOf = (rules: CrmSettings, item: Item) =>
  rules.recordUrl ? rules.recordUrl.replaceAll('{module}', encodeURIComponent(item.module)).replaceAll('{id}', encodeURIComponent(item.recordId)) : '';

/** Group by group as they are shown; in each the soonest first, but the newest lead first. */
export function followUps(items: Item[], today: string, rules: CrmSettings): FollowUp[] {
  return items
    .map((i): FollowUp => ({ id: `${i.module}:${i.recordId}`, module: i.module, group: groupOf(i, today), subject: i.subject, customer: i.customer, day: i.day, time: i.time, url: urlOf(rules, i) }))
    .sort((a, b) => FOLLOW_UP_GROUPS.indexOf(a.group) - FOLLOW_UP_GROUPS.indexOf(b.group) || (a.group === 'lead' ? -1 : 1) * `${a.day} ${a.time || '99'}`.localeCompare(`${b.day} ${b.time || '99'}`));
}

const countOf = (items: { module: CrmModule; day: string }[], today: string): FollowUpCounts => {
  const counts = { ...NO_COUNTS };
  for (const i of items) counts[groupOf(i, today)]++;
  return counts;
};

/** Made-up records are shown to an admin, only in preview and only while the CRM is not set up. */
async function sampleShown(viewer: SessionUser, rules: CrmSettings) {
  return rules.sample && viewer.role === ADMIN_ROLE_ID && !isCrmSetUp() && featureState(await featureConfig(), 'crmFollowUps') === 'preview';
}

export async function followUpSummary(viewer: SessionUser, now = new Date()): Promise<FollowUpAnswer> {
  const rules = await loadCrmSettings();
  const today = toJalali(now);
  if (await sampleShown(viewer, rules)) return sampleFollowUps(now);
  const good = isCrmSetUp() ? await lastGoodCrm() : undefined;
  if (!good) return { hidden: true, reason: 'none' };
  if (now.getTime() - good.startedAt.getTime() > rules.staleHours * 3600_000) return { hidden: true, reason: 'stale' };

  const ownersOf = (employeeId: string) => Object.keys(rules.links).filter((o) => rules.links[o] === employeeId);
  const mine = ownersOf(viewer.id);
  const managed = await managedPeople(viewer, rules);
  const owners = [...mine, ...managed.flatMap((p) => ownersOf(p.id))];
  const rows = owners.length ? await db.select().from(crmItems).where(inArray(crmItems.ownerId, owners)) : [];
  const own = rows.filter((r) => mine.includes(r.ownerId));
  return {
    hidden: false,
    source: 'crm',
    updatedAt: good.startedAt.toISOString(),
    today,
    linked: mine.length > 0,
    items: followUps(own, today, rules),
    counts: countOf(own, today),
    team: managed.map((p): TeamLine => {
      const theirs = ownersOf(p.id);
      return { employeeId: p.id, name: fullName(p), counts: countOf(rows.filter((r) => theirs.includes(r.ownerId)), today) };
    }),
  };
}

/** People with a user in the CRM whom this viewer manages: those who report to them, and those of the sales units they run. */
async function managedPeople(viewer: SessionUser, rules: CrmSettings) {
  const linked = [...new Set(Object.values(rules.links))].filter((id) => id !== viewer.id);
  if (linked.length === 0) return [];
  const people = await db
    .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName })
    .from(employees)
    .where(and(inArray(employees.id, linked), eq(employees.isActive, true)));
  const all = can(viewer, 'sales.view');
  const sales = all ? new Set<string>() : new Set(await managedInSales(viewer));
  const reports = new Set(all ? [] : (await loadManagers()).reportsOf(viewer.id).map((p) => p.id));
  return people.filter((p) => all || reports.has(p.id) || sales.has(p.id)).sort((a, b) => fullName(a).localeCompare(fullName(b), 'fa'));
}

const plain = (name: string) => cleanText(name).replace(/[\s\u200c]+/g, '');

/** For the settings: the last readings, and the CRM's users with the colleague each is or could be. */
export async function crmStatus(viewer: SessionUser): Promise<CrmStatus> {
  const [rules, good, runs, rows, staff] = await Promise.all([
    loadCrmSettings(),
    lastGoodCrm(),
    db
      .select({ at: crmSyncs.startedAt, ok: crmSyncs.ok, error: crmSyncs.error, counts: crmSyncs.counts, firstName: employees.firstName, lastName: employees.lastName })
      .from(crmSyncs)
      .leftJoin(employees, eq(employees.id, crmSyncs.actorId))
      .orderBy(desc(crmSyncs.id))
      .limit(5),
    db.select({ ownerId: crmItems.ownerId, ownerName: crmItems.ownerName }).from(crmItems),
    db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName }).from(employees).where(eq(employees.isActive, true)),
  ]);
  const owners = new Map<string, { id: string; name: string; items: number }>(Object.keys(rules.links).map((id) => [id, { id, name: '', items: 0 }]));
  for (const r of rows) {
    const o = owners.get(r.ownerId) ?? { id: r.ownerId, name: '', items: 0 };
    owners.set(r.ownerId, { ...o, name: o.name || r.ownerName, items: o.items + 1 });
  }
  const taken = new Set(Object.values(rules.links));
  // Two colleagues of one name are no proposal.
  const propose = (name: string) => {
    const same = name ? staff.filter((e) => plain(fullName(e)) === plain(name)) : [];
    return same.length === 1 && !taken.has(same[0].id) ? same[0].id : null;
  };
  return {
    target: config.crm ? new URL(config.crm.url).host : '',
    runs: runs.map(({ firstName, lastName, at, error, ...r }) => ({ ...r, at: at.toISOString(), error: withoutSecrets(error), by: firstName === null ? null : fullName({ firstName, lastName: lastName ?? '' }) })),
    lastOkAt: good?.startedAt.toISOString() ?? null,
    owners: [...owners.values()].map((o) => ({ ...o, proposal: rules.links[o.id] ? null : propose(o.name) })).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id, 'fa')),
    sampleShown: await sampleShown(viewer, rules),
  };
}

import { and, eq, isNull, ne, or } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { featureVisible } from '../../shared/features.js';
import { workSettings } from '../../shared/inbox.js';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import { audit } from '../audit.js';
import { requirePermission, withPermissions } from '../auth.js';
import { isDayOff } from '../dayWeek.js';
import { db } from '../db/index.js';
import { employees, inboxState, settings } from '../db/schema.js';
import { featureConfig } from '../features.js';
import { currentUser, HttpError, parse, route } from '../http.js';
import { contextOf, digestOf, dropOldDigests, inboxOf, settleNotifications } from '../inbox/index.js';
import { unitsLedBy, unitWork } from '../inbox/unit.js';
import { createNotifications } from '../notify.js';

// «کار من»: one list of everything that waits on the person who asks (server/inbox/). Nobody reads another's.

export const inboxRouter = Router();

async function loadWorkSettings() {
  const [row] = await db.select({ myWork: settings.myWork }).from(settings).where(eq(settings.id, 'global'));
  return workSettings(row?.myWork);
}

inboxRouter.get(
  '/inbox',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const [inbox, { unitView }] = await Promise.all([inboxOf(viewer), loadWorkSettings()]);
    const units = unitView ? await unitsLedBy(viewer) : [];
    // What was done since the last look takes its unread notifications with it.
    await settleNotifications(viewer.id, inbox);
    res.json({ ...inbox, units });
  }),
);

// «واحد من»: only for the head of the unit, or its deputy.
inboxRouter.get(
  '/inbox/unit',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const settings = await loadWorkSettings();
    const units = settings.unitView ? await unitsLedBy(viewer) : [];
    const { unit = units[0] } = parse(z.object({ unit: z.string().optional() }), req.query);
    if (!unit || !units.includes(unit)) throw new HttpError(403, 'این نما فقط برای مدیر همان واحد است.');
    res.json(await unitWork(await contextOf(viewer), unit, settings));
  }),
);

inboxRouter.get(
  '/inbox/settings',
  requirePermission('settings.manage'),
  route(async (_req, res) => {
    res.json(await loadWorkSettings());
  }),
);

inboxRouter.put(
  '/inbox/settings',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const input = parse(z.object({ digest: z.boolean(), digestHour: z.number().int().min(0).max(23), unitView: z.boolean(), unitTasks: z.boolean() }), req.body);
    const before = await loadWorkSettings();
    await db.update(settings).set({ myWork: input }).where(eq(settings.id, 'global'));
    const unitText = (s: { unitView: boolean; unitTasks: boolean }) => (!s.unitView ? 'خاموش' : s.unitTasks ? 'روشن' : 'روشن، بدون کارهای ارجاعی');
    const changes = [
      (before.digest !== input.digest || before.digestHour !== input.digestHour) && `خلاصهٔ صبح: ${input.digest ? `روشن، از ساعت ${toPersianDigits(input.digestHour)}` : 'خاموش'}`,
      unitText(before) !== unitText(input) && `واحد من: ${unitText(input)}`,
    ].filter(Boolean);
    if (changes.length) {
      await audit(currentUser(req), {
        action: 'update',
        entity: 'settings',
        id: 'global',
        title: 'تنظیم «کار من»',
        detail: changes.join('، '),
      });
    }
    res.json(await loadWorkSettings());
  }),
);

/** People looked at in one tick of the scheduler: the lists are read one person at a time, so a small server is not held up. */
const DIGEST_AT_ONCE = 25;

/**
 * The morning summary: one notification with how much waits, on working days, to those with something due,
 * late or new since yesterday. Its number is the list's own. Returns how many were sent.
 */
export async function processInboxDigest(now = new Date()) {
  const { digest, digestHour } = await loadWorkSettings();
  if (!digest || now.getHours() < digestHour || (await isDayOff(now))) return 0;
  const today = toJalali(now);
  const config = await featureConfig();
  const people = await db
    .select({ employee: employees })
    .from(employees)
    .leftJoin(inboxState, eq(inboxState.userId, employees.id))
    .where(and(eq(employees.isActive, true), eq(employees.hasAccount, true), or(isNull(inboxState.digestDay), ne(inboxState.digestDay, today))))
    .orderBy(employees.id);
  let sent = 0;
  for (const { employee } of people.filter((p) => featureVisible(config, 'myWork', p.employee)).slice(0, DIGEST_AT_ONCE)) {
    // Claimed first, so a restart or a second tick never sends it twice.
    const [claimed] = await db
      .insert(inboxState)
      .values({ userId: employee.id, digestDay: today })
      .onConflictDoUpdate({ target: inboxState.userId, set: { digestDay: today }, setWhere: or(isNull(inboxState.digestDay), ne(inboxState.digestDay, today)) })
      .returning({ userId: inboxState.userId });
    if (!claimed) continue;
    const { waiting } = await inboxOf(await withPermissions(employee), now, ['waiting']);
    await dropOldDigests([employee.id]);
    const d = digestOf(waiting, now);
    if (!d) continue;
    const parts = [d.late && `${toPersianDigits(d.late)} مورد عقب‌افتاده`, d.dueToday && `${toPersianDigits(d.dueToday)} مورد برای امروز`].filter(Boolean).join('، ');
    await createNotifications([employee.id], {
      title: `امروز ${toPersianDigits(d.count)} مورد منتظر شماست`,
      message: `${parts ? `${parts}. ` : ''}${d.first.map((t) => (t.length > 60 ? `${t.slice(0, 59)}…` : t)).join('، ')}${d.count > d.first.length ? ' و …' : ''}`,
      type: 'work',
      linkTab: 'work',
    });
    sent++;
  }
  return sent;
}

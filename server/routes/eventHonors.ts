import { and, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { type Honor, type HonorStatus, type MedalKind, eventNameWithYear, honorsOf, isOverallHonor, medalOf } from '../../shared/eventHonors.js';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import { type EventTheme, eventPhase } from '../../shared/specialEvents.js';
import { requireAdmin, requirePermission } from '../auth.js';
import { db } from '../db/index.js';
import { employees, eventHonors, specialEvents } from '../db/schema.js';
import { HttpError, currentUser, parse, route, viewerOf } from '../http.js';
import { createNotifications } from '../notify.js';
import { guestSettings } from '../settings.js';
import { type EventRow, claimReminder, eventOf, eventView, logAction, peopleById } from './specialEvents.js';

// «نشان‌های رویداد»: the places and titles won at a special event become badges in the winners' profiles
// (and beside their names in the phone book), each only after the portal's administrator approves it.
// An approved badge is a row of its own, so it stays when the event's data changes or goes.

export const eventHonorsRouter = Router();

const NOT_YET = 'نتیجهٔ این رویداد بعد از روز برنامه قطعی می‌شود؛ نشان‌ها را از فردای برنامه تأیید کنید.';

/** The day after the program the results are final. */
const settled = (ev: EventRow, now = new Date()) => ev.status === 'active' && ['memories', 'ended'].includes(eventPhase(ev, now));

const eventStamp = (ev: EventRow) => ({ eventName: eventNameWithYear(ev.title, ev.programDate), eventDate: ev.programDate });

interface HonorItem extends Honor {
  status: HonorStatus;
  /** Approved, but the results no longer say so (corrected since). */
  outdated: boolean;
}

/**
 * What an event's results say now, with what was decided about each. The overall winners are read from
 * what was kept once the childhood photos (part of their points) are gone.
 */
async function honorItems(ev: EventRow): Promise<HonorItem[]> {
  const rows = await db.select().from(eventHonors).where(eq(eventHonors.eventId, ev.id));
  const live = honorsOf(await eventView(ev, null)).filter((h) => !ev.honorsKeptAt || !isOverallHonor(h.key));
  const kept = ev.honorsKeptAt ? rows.filter((r) => isOverallHonor(r.key)) : [];
  const current: Honor[] = [...live, ...kept.map(({ key, employeeId, icon, label }) => ({ key, employeeId, icon, label }))];
  const id = (h: Pick<Honor, 'key' | 'employeeId'>) => `${h.key}|${h.employeeId}`;
  const decided = new Map(rows.map((r) => [id(r), r]));
  const won = new Set(current.map(id));
  return [
    ...current.map((h) => ({ ...h, status: decided.get(id(h))?.status ?? ('waiting' as const), outdated: false })),
    ...rows
      .filter((r) => r.status === 'approved' && !won.has(id(r)))
      .map(({ key, employeeId, icon, label, status }) => ({ key, employeeId, icon, label, status, outdated: true })),
  ];
}

/** Every event whose results are final, the newest first, with its badges and what was decided about them. */
async function honorsPage() {
  const events = (await db.select().from(specialEvents).orderBy(desc(specialEvents.programDate))).filter((ev) => settled(ev));
  const list = [];
  for (const ev of events) list.push({ id: ev.id, title: eventNameWithYear(ev.title, ev.programDate), theme: ev.theme, items: await honorItems(ev) });
  const shown = list.filter((e) => e.items.length > 0);
  return { events: shown, people: await peopleById(shown.flatMap((e) => e.items.map((i) => i.employeeId))) };
}

eventHonorsRouter.get(
  '/event_honors',
  requireAdmin,
  route(async (_req, res) => {
    res.json(await honorsPage());
  }),
);

const decideSchema = z.object({
  status: z.enum(['approved', 'declined']),
  items: z.array(z.object({ key: z.string().max(200), employeeId: z.string().max(100) })).min(1).max(500),
});

/** The administrator approves badges (they appear in the profiles at once) or declines them (or takes them off again). */
eventHonorsRouter.post(
  '/event_honors/:id/decide',
  requireAdmin,
  route(async (req, res) => {
    const viewer = currentUser(req);
    const ev = await eventOf(req.params.id);
    if (!settled(ev)) throw new HttpError(400, NOT_YET);
    const { status, items } = parse(decideSchema, req.body);
    const known = await honorItems(ev);
    const chosen = known.filter((h) => items.some((i) => i.key === h.key && i.employeeId === h.employeeId));
    if (chosen.length === 0) throw new HttpError(409, 'نتیجه‌ها عوض شده‌اند؛ صفحه را تازه کنید.');
    const now = new Date();
    await db.transaction(async (tx) => {
      for (const { key, employeeId, icon, label } of chosen) {
        const decision = { status, icon, label, ...eventStamp(ev), decidedById: viewer.id, decidedAt: now };
        await tx
          .insert(eventHonors)
          .values({ eventId: ev.id, key, employeeId, ...decision })
          .onConflictDoUpdate({ target: [eventHonors.eventId, eventHonors.key, eventHonors.employeeId], set: decision });
      }
    });
    if (status === 'approved') await tellWinners(ev);
    const people = await peopleById(chosen.map((h) => h.employeeId));
    const detail = chosen.map((h) => `${h.label}: ${people[h.employeeId]?.name ?? 'همکار'}`).join('، ');
    const action = status === 'approved' ? 'نشان پروفایل تأیید شد' : 'نشان پروفایل رد شد';
    await logAction(ev, viewer.id, action, detail);
    res.json(await honorsPage());
  }),
);

/** Each winner hears of their new badges once, all in one notification; approving again after a second thought stays quiet. */
async function tellWinners(ev: EventRow) {
  const fresh = await db
    .update(eventHonors)
    .set({ notifiedAt: new Date() })
    .where(and(eq(eventHonors.eventId, ev.id), eq(eventHonors.status, 'approved'), isNull(eventHonors.notifiedAt)))
    .returning({ employeeId: eventHonors.employeeId, label: eventHonors.label });
  for (const employeeId of new Set(fresh.map((f) => f.employeeId))) {
    const labels = fresh.filter((f) => f.employeeId === employeeId).map((f) => `«${f.label}»`);
    await createNotifications([employeeId], {
      type: 'event',
      title: `نشان ${labels.join(' و ')} به پروفایل شما اضافه شد`,
      message: `تبریک! یادگار ${eventNameWithYear(ev.title, ev.programDate)} از این پس در پروفایل شما دیده می‌شود.`,
      linkTab: 'colleagues',
      linkId: employeeId,
    });
  }
}

/**
 * Once the results are final: the administrators are asked to approve the badges, and before the event's
 * childhood photos are deleted the winners they helped decide are kept.
 */
export async function processEventHonors(ev: EventRow, now = new Date()) {
  if (!settled(ev, now)) return;
  const closing = eventPhase(ev, now) === 'ended' && !ev.honorsKeptAt;
  const asking = now.getHours() >= 8 && !ev.sentReminders.includes('honors');
  if (!closing && !asking) return;
  const honors = honorsOf(await eventView(ev, null));
  if (closing) {
    const overall = honors.filter((h) => isOverallHonor(h.key));
    if (overall.length > 0) {
      await db.insert(eventHonors).values(overall.map((h) => ({ eventId: ev.id, ...h, ...eventStamp(ev) }))).onConflictDoNothing();
    }
    await db.update(specialEvents).set({ honorsKeptAt: now }).where(eq(specialEvents.id, ev.id));
  }
  if (asking && (await claimReminder(ev, 'honors')) && honors.length > 0) {
    const admins = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.role, 'admin'), eq(employees.isActive, true)));
    await createNotifications(
      admins.map((a) => a.id),
      {
        type: 'event',
        title: `نشان‌های «${ev.title}» منتظر تأیید شماست`,
        message: `${toPersianDigits(honors.length)} نشان برای برنده‌ها آماده است؛ بعد از تأیید شما در پروفایلشان دیده می‌شود.`,
        linkTab: 'event',
        linkId: 'honors',
      },
    );
  }
}

// ─── The archive of past events ──────────────────────────────────────────────

/** A past event as everyone saw it, to look at only, with who won what (for those who manage events). */
eventHonorsRouter.get(
  '/special_events/:id/archive',
  requirePermission('events.manage'),
  route(async (req, res) => {
    const ev = await eventOf(req.params.id);
    if (eventPhase(ev) !== 'ended') throw new HttpError(400, 'این رویداد هنوز تمام نشده است.');
    const honors = await honorItems(ev);
    const view = await eventView(ev, null);
    res.json({ view: { ...view, people: { ...view.people, ...(await peopleById(honors.map((h) => h.employeeId))) } }, honors });
  }),
);

// ─── Badges in the profile and the phone book ────────────────────────────────

export interface EventBadge {
  kind: MedalKind;
  place: number;
  label: string;
  /** «شب یلدا ۱۴۰۵» */
  event: string;
  theme: EventTheme;
  /** Won within the past year: these also show on the photo in the phone book. */
  recent: boolean;
}

const KIND_ORDER: MedalKind[] = ['game', 'overall', 'title'];

/** The approved badges by colleague: the newest event first, and the best place of an event first. */
export async function eventBadges(now = new Date()) {
  const since = toJalali(new Date(now.getTime() - 365 * 86_400_000));
  const rows = await db
    .select({ honor: eventHonors, theme: specialEvents.theme })
    .from(eventHonors)
    .innerJoin(specialEvents, eq(specialEvents.id, eventHonors.eventId))
    .where(eq(eventHonors.status, 'approved'))
    .orderBy(desc(eventHonors.eventDate), eventHonors.key);
  const medals = rows.map(({ honor, theme }) => ({ ...honor, theme, ...medalOf(honor.key) }));
  medals.sort((a, b) => b.eventDate.localeCompare(a.eventDate) || a.place - b.place || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const badges: Record<string, EventBadge[]> = {};
  for (const r of medals) {
    (badges[r.employeeId] ??= []).push({ kind: r.kind, place: r.place, label: r.label, event: r.eventName, theme: r.theme, recent: r.eventDate >= since });
  }
  return badges;
}

eventHonorsRouter.get(
  '/event_badges',
  route(async (req, res) => {
    // Guests see them only when the phone book is open to them.
    if (!viewerOf(req) && !(await guestSettings()).guestDirectory) {
      res.json({});
      return;
    }
    res.json(await eventBadges());
  }),
);

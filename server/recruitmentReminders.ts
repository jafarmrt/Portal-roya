import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { jalaliToDate, toJalali, toPersianDigits } from '../shared/jalali.js';
import { REMIND_HOUR } from '../shared/recruitment.js';
import { isDayOff } from './dayWeek.js';
import { db } from './db/index.js';
import { recruitmentEvents, recruitmentReminders } from './db/schema.js';
import { createNotifications } from './notify.js';
import { workdaysBetween } from './people.js';
import { loadEngine } from './processEngine.js';
import { interviewsDue, type Waiting, waitingItems, type WaitingKind, waitsOn } from './recruitmentWaiting.js';
import { loadRecruitmentSettings, shorten, titleOf } from './routes/recruitment.js';

// The reminders of the stages after the staffing request: on a working morning, whoever something has waited
// on for as many working days as the settings say is reminded, and again every as many days after.

export const ABOUT: Record<WaitingKind, { title: string; what: (w: Waiting, count: number) => string }> = {
  plan: { title: 'طرح‌ریزی مسیر جذب منتظر تأیید شما است', what: (w) => `طرح‌ریزی ${titleOf(w.request!)}` },
  minutes: { title: 'صورتجلسهٔ کمیته منتظر تأیید شما است', what: (w) => `صورتجلسهٔ جلسهٔ ${toPersianDigits(w.name)}` },
  review: { title: 'رزومه‌ها منتظر نظر شما است', what: (w, count) => `${toPersianDigits(count)} رزومه برای ${titleOf(w.request!)}` },
  decision: {
    title: 'متقاضی منتظر تصمیم نهایی شما است',
    what: (w, count) => (count > 1 ? `${toPersianDigits(count)} متقاضی برای ${titleOf(w.request!)}` : `نتیجهٔ مصاحبه‌های ${shorten(w.name, 40)} برای ${titleOf(w.request!)}`),
  },
  onboarding: { title: 'برنامهٔ جامعه‌پذیری منتظر تأیید شما است', what: (w) => `برنامهٔ جامعه‌پذیری ${shorten(w.name, 40)}` },
  probation: { title: 'ارزیابی پایان دورهٔ آزمایشی منتظر شما است', what: (w) => `ارزیابی ${shorten(w.name, 40)} (F-HR-005)` },
  probationDecision: { title: 'پایان دورهٔ آزمایشی منتظر تصمیم شما است', what: (w) => `نتیجهٔ ارزیابی ${shorten(w.name, 40)}` },
  interview: { title: 'نتیجهٔ مصاحبه منتظر شما است', what: (w) => `نتیجهٔ مصاحبهٔ ${shorten(w.name, 40)} برای ${titleOf(w.request!)}` },
};

/** Where a waiting item opens in «جذب و استخدام». */
export const linkOf = (w: Waiting) =>
  w.kind === 'interview' ? 'interviews' : w.kind === 'minutes' ? 'committees' : w.request ? w.request.id : `onboarding-${w.id}`;

/** A record that is edited while it waits still counts from the day it was sent, as its history says. */
const SENT_BY = { review: ['application', 'sent'], decision: ['application', 'to_decision'], probationDecision: ['onboarding', 'review_sent'] } as const;

export async function sentAt(items: Waiting[]) {
  const map = new Map<string, Date>();
  for (const [kind, [recordType, action]] of Object.entries(SENT_BY)) {
    const ids = items.filter((w) => w.kind === kind).map((w) => w.id);
    if (ids.length === 0) continue;
    const rows = await db
      .select({ id: recruitmentEvents.recordId, at: sql<string>`max(${recruitmentEvents.createdAt})` })
      .from(recruitmentEvents)
      .where(and(eq(recruitmentEvents.recordType, recordType), eq(recruitmentEvents.action, action), inArray(recruitmentEvents.recordId, ids)))
      .groupBy(recruitmentEvents.recordId);
    for (const r of rows) map.set(`${kind}:${r.id}`, new Date(r.at));
  }
  return map;
}

/** Returns how many reminders went out. */
export async function processWaitingReminders(now = new Date()) {
  if (now.getHours() < REMIND_HOUR || (await isDayOff(now))) return 0;
  const settings = await loadRecruitmentSettings();
  if (settings.remindAfterDays === 0) return 0;
  const items = [...(await waitingItems(settings)), ...(await interviewsDue(toJalali(now), (date) => jalaliToDate(date) ?? now))];
  const sent = await sentAt(items);

  // The resumes (or the candidates) of one post are one reminder, not one each.
  const groups = new Map<string, { first: Waiting; since: Date; count: number }>();
  for (const w of items) {
    const key = w.kind === 'review' || w.kind === 'decision' ? `${w.kind}:${w.request!.id}` : w.key;
    const since = sent.get(`${w.kind}:${w.id}`) ?? w.since;
    const group = groups.get(key);
    if (!group) groups.set(key, { first: w, since, count: 1 });
    else {
      group.count++;
      if (since < group.since) group.since = since;
    }
  }
  const keys = [...groups.keys()];
  await db.delete(recruitmentReminders).where(keys.length > 0 ? notInArray(recruitmentReminders.key, keys) : undefined);
  if (keys.length === 0) return 0;

  const last = new Map((await db.select().from(recruitmentReminders)).map((r) => [r.key, r.remindedAt]));
  const engine = await loadEngine(now);
  const cache = new Map<string, boolean>();
  let reminded = 0;
  for (const [key, { first, since, count }] of groups) {
    const before = last.get(key);
    // Sent back and sent again, it is counted anew.
    if ((await workdaysBetween(before && before > since ? before : since, now, cache)) < settings.remindAfterDays) continue;
    const to = waitsOn(engine, first);
    if (to.length === 0) continue;
    // Claimed first, so two servers (or two ticks) never remind twice.
    const [claimed] = before
      ? await db
          .update(recruitmentReminders)
          .set({ remindedAt: now })
          .where(and(eq(recruitmentReminders.key, key), eq(recruitmentReminders.remindedAt, before)))
          .returning()
      : await db.insert(recruitmentReminders).values({ key, remindedAt: now }).onConflictDoNothing().returning();
    if (!claimed) continue;
    const about = ABOUT[first.kind];
    const days = await workdaysBetween(since, now, cache);
    await createNotifications(
      to,
      {
        title: `یادآوری: ${about.title}`,
        message: `${about.what(first, count)} ${toPersianDigits(days)} روز کاری است منتظر شما است.`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: linkOf(first),
      },
      { email: true },
    );
    reminded++;
  }
  return reminded;
}

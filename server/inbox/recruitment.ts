import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { InboxItem, RequestItem } from '../../shared/inbox.js';
import { jalaliToDate, toPersianDigits } from '../../shared/jalali.js';
import { OPEN_STATUSES } from '../../shared/recruitment.js';
import { db } from '../db/index.js';
import { onboardingItems, onboardingPlans, staffingRequests } from '../db/schema.js';
import { person } from '../people.js';
import { currentDef, signsFor, standsFor } from '../processEngine.js';
import { ABOUT, linkOf, sentAt } from '../recruitmentReminders.js';
import { interviewsDue, type Waiting, waitingItems, type WaitingKind, waitsOn } from '../recruitmentWaiting.js';
import { accessOf, draftsWaiting, serialize, shapeOf, titleOf, waitingOn } from '../routes/recruitment.js';
import { namesInShort } from './names.js';
import type { InboxSource } from './types.js';

const KINDS: Record<WaitingKind, { kind: string; open: string }> = {
  plan: { kind: 'تأیید مسیر جذب', open: 'بررسی' },
  minutes: { kind: 'تأیید صورتجلسهٔ کمیته', open: 'بررسی' },
  review: { kind: 'نظر دربارهٔ رزومه', open: 'دیدن رزومه‌ها' },
  decision: { kind: 'تصمیم نهایی جذب', open: 'بررسی' },
  onboarding: { kind: 'تأیید برنامهٔ جامعه‌پذیری', open: 'بررسی' },
  probation: { kind: 'ارزیابی دورهٔ آزمایشی', open: 'پر کردن فرم' },
  probationDecision: { kind: 'تصمیم پایان دورهٔ آزمایشی', open: 'بررسی' },
  interview: { kind: 'نتیجهٔ مصاحبه', open: 'نوشتن نتیجه' },
};

export const recruitmentInbox: InboxSource = {
  module: 'recruitment',

  async waiting({ viewer, today, now }) {
    const me = viewer.id;
    const access = await accessOf(viewer);
    const { engine } = access;
    const [open, stages, interviews, tasks, toConfirm, drafts] = await Promise.all([
      db.select().from(staffingRequests).where(inArray(staffingRequests.status, OPEN_STATUSES)),
      waitingItems(access.settings),
      interviewsDue(today, (date) => jalaliToDate(date) ?? now),
      db
        .select({ item: onboardingItems, name: onboardingPlans.personName })
        .from(onboardingItems)
        .innerJoin(onboardingPlans, eq(onboardingPlans.id, onboardingItems.planId))
        .where(and(eq(onboardingItems.assigneeId, me), isNull(onboardingItems.doneAt), eq(onboardingPlans.status, 'active')))
        .orderBy(asc(onboardingItems.dueDate)),
      db
        .select({ planId: onboardingPlans.id, doneAt: onboardingItems.doneAt })
        .from(onboardingItems)
        .innerJoin(onboardingPlans, eq(onboardingPlans.id, onboardingItems.planId))
        .where(and(eq(onboardingPlans.employeeId, me), eq(onboardingPlans.status, 'active'), isNotNull(onboardingItems.doneAt), isNull(onboardingItems.confirmedAt)))
        .orderBy(asc(onboardingItems.doneAt)),
      draftsWaiting(access),
    ]);
    const names = (ids: string[]) => ids.map((id) => person(engine.people, id)?.name ?? '').join('، ');
    const items: InboxItem[] = [];

    for (const r of open) {
      if (!waitingOn(access, r).includes(me)) continue;
      const shape = shapeOf(r);
      const step = currentDef(engine, shape);
      const returned = r.status === 'returned';
      items.push({
        key: `staffing:${r.id}`,
        module: 'recruitment',
        kind: returned ? 'درخواست نیروی برگشت‌خورده' : 'تأیید درخواست نیرو',
        title: titleOf(r),
        detail: returned ? undefined : step?.label,
        from: r.requesterId === me ? undefined : r.requesterName,
        due: null,
        since: r.stepSince.toISOString(),
        link: { tab: 'recruitment', id: r.id },
        open: returned ? 'اصلاح' : 'بررسی',
        actions: [],
        standingFor: step ? names(standsFor(engine, me, shape, step.parts ? step.parts.flatMap((p) => p.who) : step.who)) || undefined : undefined,
      });
    }

    // The resumes (or the candidates) of one post are one row, as in the reminders.
    const mine = [...stages, ...interviews].filter((w) => waitsOn(engine, w).includes(me));
    const sent = await sentAt(mine);
    const groups = new Map<string, { first: Waiting; since: Date; count: number }>();
    for (const w of mine) {
      const key = w.kind === 'review' || w.kind === 'decision' ? `${w.kind}:${w.request!.id}` : w.key;
      const since = sent.get(`${w.kind}:${w.id}`) ?? w.since;
      const group = groups.get(key);
      if (!group) groups.set(key, { first: w, since, count: 1 });
      else {
        group.count++;
        if (since < group.since) group.since = since;
      }
    }
    for (const [key, { first, since, count }] of groups) {
      const away = first.personal ? [] : signsFor(engine, me, first.holders);
      items.push({
        key: `recruitment:${key}`,
        module: 'recruitment',
        kind: KINDS[first.kind].kind,
        title: ABOUT[first.kind].what(first, count),
        due: null,
        since: since.toISOString(),
        link: { tab: 'recruitment', id: linkOf(first) },
        open: KINDS[first.kind].open,
        actions: [],
        standingFor: away.length && !away.includes(me) ? names(away) : undefined,
      });
    }

    for (const { item, name } of tasks) {
      const done = { path: `/recruitment/onboarding/${item.planId}/items/${item.id}/done` };
      items.push({
        key: `onboarding-item:${item.id}`,
        module: 'recruitment',
        kind: 'برنامهٔ همکار تازه',
        title: item.title,
        detail: `برای ${name}`,
        due: item.dueDate || null,
        since: (jalaliToDate(item.dueDate) ?? now).toISOString(),
        link: { tab: 'recruitment', id: `onboarding-${item.planId}` },
        open: 'جزئیات',
        actions: [{ id: 'done', label: 'انجام شد', primary: true, call: done, done: 'انجام‌شده ثبت شد.', undo: { ...done, body: { undo: true } } }],
      });
    }
    if (toConfirm.length > 0) {
      items.push({
        key: `onboarding-confirm:${toConfirm[0].planId}`,
        module: 'recruitment',
        kind: 'برنامهٔ جامعه‌پذیری من',
        title: `${toPersianDigits(toConfirm.length)} مورد انجام شده و منتظر تأیید شماست`,
        due: null,
        since: toConfirm[0].doneAt!.toISOString(),
        link: { tab: 'recruitment', id: `onboarding-${toConfirm[0].planId}` },
        open: 'تأیید',
        actions: [],
      });
    }
    if (drafts > 0) {
      const [first] = await db.select({ at: onboardingPlans.updatedAt }).from(onboardingPlans).where(inArray(onboardingPlans.status, ['draft', 'returned'])).orderBy(asc(onboardingPlans.updatedAt)).limit(1);
      items.push({
        key: 'onboarding-drafts',
        module: 'recruitment',
        kind: 'برنامهٔ جامعه‌پذیری',
        title: `${toPersianDigits(drafts)} برنامهٔ همکار تازه هنوز فرستاده نشده`,
        due: null,
        since: (first?.at ?? now).toISOString(),
        link: { tab: 'recruitment', id: 'onboarding' },
        open: 'تکمیل',
        actions: [],
      });
    }
    return items;
  },

  async requests({ viewer }) {
    const rows = await db.select().from(staffingRequests).where(and(eq(staffingRequests.requesterId, viewer.id), inArray(staffingRequests.status, OPEN_STATUSES)));
    if (rows.length === 0) return [];
    const access = await accessOf(viewer);
    return rows.map((row): RequestItem => {
      const r = serialize(row, access, access.engine.people);
      const returned = r.status === 'returned';
      return {
        key: `staffing:${r.id}`,
        module: 'recruitment',
        kind: 'درخواست نیرو',
        title: titleOf(row),
        with: r.waitingOnMe ? 'خودتان' : namesInShort(r.waitingOn.map((p) => p?.name ?? '')),
        step: returned ? 'برگشت برای اصلاح' : (r.steps.find((s) => s.step === r.currentStep)?.label ?? ''),
        returned,
        stuck: r.stuck,
        due: null,
        since: r.stepSince,
        link: { tab: 'recruitment', id: r.id },
      };
    });
  },
};

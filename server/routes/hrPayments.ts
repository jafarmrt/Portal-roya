import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { isValidJalaliDate, toJalali, toPersianDigits } from '../../shared/jalali.js';
import { batchLabel, formatRial, HR_FORMS, REFERENCE_MAX } from '../../shared/hrServices.js';
import { normalizeForSearch } from '../../shared/search.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { hrBatches, hrRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { HttpError, currentUser, parse, route } from '../http.js';
import { person, shorten } from '../people.js';
import { fullName } from '../serializers.js';
import {
  type Access,
  accessOf,
  addEvent,
  atFinance,
  balanceOf,
  batchDetail,
  batchWaitingOn,
  conflict,
  currentStep,
  daysSince,
  fixesPayment,
  listWatchers,
  lockBatch,
  onBehalf,
  paymentMarksOf,
  type PaymentPart,
  paymentStepAt,
  reasonSchema,
  type RequestRow,
  serialize,
  settlementOf,
  syncBatch,
  tell,
  tellUnpaid,
  titleOf,
  undoable,
  visibleBatch,
  visibleRequest,
  waitingOn,
  withBehalf,
  withSubstitutes,
} from './hr.js';

// Correcting a recorded payment: a row the bank sent back, a wrong date or document number, a payment recorded
// by mistake. Always with a reason, by whoever recorded it or the finance manager; what stood before stays in
// the history. Recording the payments themselves is in routes/hr.ts.

export const hrPaymentsRouter = Router();

const NOT_YOURS = 'ثبت پرداخت را فقط کسی که آن را ثبت کرده یا مدیر مالی اصلاح می‌کند.';

const why = reasonSchema.shape.comment;
const partField = z.enum(['payment', 'settlement']).optional().default('payment');
const rowIds = z.array(z.string().min(1).max(100)).min(1).max(500);
const corrected = {
  date: z.string().refine(isValidJalaliDate, 'تاریخ واریز را درست وارد کنید.'),
  reference: z.string().trim().max(REFERENCE_MAX).optional().default(''),
  comment: why,
};

/** «به جانشینی از …», when the finance manager's substitute corrects someone else's record. */
const behalfOf = (access: Access, own: boolean) => (own ? '' : onBehalf(access, access.org.financeManagerIds));

/** What a correction changed, in words; '' when nothing did. */
function changesOf(before: { date: string; reference: string }, after: { date: string; reference: string }) {
  const parts: string[] = [];
  if (before.date !== after.date) parts.push(`تاریخ از ${before.date || '—'} به ${after.date}`);
  if (before.reference !== after.reference) parts.push(`شمارهٔ سند از «${before.reference || '—'}» به «${after.reference || '—'}»`);
  return parts.join(' · ');
}

/** The finance managers hear of every correction they did not make themselves. */
const tellFinance = (access: Access, linkId: string, title: string, changes: string, reason: string, viewer: SessionUser) =>
  tell(withSubstitutes(access, access.org.financeManagerIds), linkId, title, `${fullName(viewer)}${changes ? `: ${toPersianDigits(changes)}` : ''}. علت: «${shorten(reason, 200)}»`, viewer.id);

// ——— «پرداخت‌ها»: everything finance approves, pays and settles, in one list ———

/** Rows of the paid ones sent at a time; the page asks for more. */
const PAID_PAGE = 50;

hrPaymentsRouter.get(
  '/hr/payments',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    if (!access.financeManager && !access.payer) throw new HttpError(404, 'مسیر یافت نشد.');
    const q = normalizeForSearch(typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '');
    const limit = Math.min(Math.max(Number(req.query.limit) || PAID_PAGE, 1), 5000);
    const [batches, missions, totals] = await Promise.all([
      db.select().from(hrBatches),
      db.select().from(hrRequests).where(and(eq(hrRequests.form, 'mission'), or(eq(hrRequests.status, 'pending'), isNotNull(hrRequests.paidAt), eq(hrRequests.status, 'done')))),
      db
        .select({ batchId: hrRequests.batchId, status: hrRequests.status, count: sql<number>`count(*)::int`, total: sql<number>`sum(${hrRequests.amount})::float8` })
        .from(hrRequests)
        .where(and(isNotNull(hrRequests.batchId), inArray(hrRequests.status, ['approved', 'done'])))
        .groupBy(hrRequests.batchId, hrRequests.status),
    ]);
    const rowsOf = (batchId: string, status: 'approved' | 'done') => totals.find((t) => t.batchId === batchId && t.status === status) ?? { count: 0, total: 0 };
    const people = (ids: string[]) => ids.map((id) => person(access.people, id)).filter((p) => p !== null && p !== undefined);
    const me = access.viewer.id;
    const now = new Date();

    const open = [
      ...batches
        .filter((b) => b.status === 'finance' || b.status === 'payment')
        .map((b) => {
          const rows = rowsOf(b.id, 'approved');
          const waiting = batchWaitingOn(access, b);
          return {
            kind: 'list' as const,
            id: b.id,
            title: `${batchLabel(b.number)} مساعده`,
            detail: `${toPersianDigits(rows.count)} درخواست`,
            amount: rows.total,
            task: b.status === 'finance' ? ('approve' as const) : ('pay' as const),
            waitingOn: people(waiting),
            waitingOnMe: waiting.includes(me),
            daysWaiting: daysSince(b.stepSince, now),
          };
        }),
      ...missions.flatMap((r) => {
        const step = r.status === 'pending' ? currentStep(access, r) : null;
        if (!step || !atFinance(step)) return [];
        const waiting = waitingOn(access, r);
        return [
          {
            kind: 'mission' as const,
            id: r.id,
            title: `${step.task === 'settle' ? 'تسویهٔ مأموریت' : 'مساعدهٔ مأموریت'} ${r.subjectName}`,
            detail: `${(r.data as { destination?: string }).destination ?? ''} · ${r.department}`,
            // Negative when the colleague gives money back.
            amount: step.task === 'settle' ? (balanceOf(r) ?? 0) : r.amount,
            task: step.task === 'settle' ? ('settle' as const) : step.task === 'pay' ? ('pay' as const) : ('approve' as const),
            waitingOn: people(waiting),
            waitingOnMe: waiting.includes(me),
            daysWaiting: daysSince(r.stepSince, now),
          },
        ];
      }),
    ].sort((a, b) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.daysWaiting - a.daysWaiting);

    const paid = [
      ...batches
        .filter((b) => b.paidDate)
        .map((b) => {
          const rows = rowsOf(b.id, 'done');
          return { kind: 'list' as const, id: b.id, key: b.id, title: `${batchLabel(b.number)} مساعده`, detail: `${toPersianDigits(rows.count)} درخواست`, amount: rows.total, date: b.paidDate, reference: b.paymentRef };
        }),
      ...missions.flatMap((r) => {
        const settlement = settlementOf(r);
        const base = { kind: 'mission' as const, id: r.id, detail: `${(r.data as { destination?: string }).destination ?? ''} · ${toPersianDigits(r.number)}` };
        return [
          ...(r.paidAt ? [{ ...base, key: `${r.id}:payment`, title: `مساعدهٔ مأموریت ${r.subjectName}`, amount: r.amount, date: r.paidDate || toJalali(r.paidAt), reference: r.paymentRef }] : []),
          ...(settlement?.settledAt
            ? [{ ...base, key: `${r.id}:settlement`, title: `تسویهٔ مأموریت ${r.subjectName}`, amount: balanceOf(r) ?? 0, date: settlement.settledDate ?? toJalali(new Date(settlement.settledAt)), reference: settlement.reference ?? '' }]
            : []),
        ];
      }),
    ]
      .filter((p) => !q || normalizeForSearch(`${p.title} ${p.detail} ${p.date} ${p.reference}`).includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
    res.json({ open, paid: paid.slice(0, limit), paidCount: paid.length });
  }),
);

// ——— Advances, by the rows of their list ———

/** The paid rows of a list to correct, once every one of them may be corrected by this person. */
async function paidRows(on: Parameters<typeof lockBatch>[0], access: Access, batchId: string, ids: string[]) {
  const rows = await on.select().from(hrRequests).where(and(eq(hrRequests.batchId, batchId), eq(hrRequests.status, 'done'), inArray(hrRequests.id, ids)));
  if (rows.length !== new Set(ids).size) throw conflict();
  const marks = await paymentMarksOf(ids, 'payment', on);
  if (!rows.every((r) => fixesPayment(access, marks.get(r.id)))) throw new HttpError(403, NOT_YOURS);
  return { rows, own: rows.every((r) => marks.get(r.id)?.actorId === access.viewer.id) };
}

/** A wrong date or document number of rows that were paid. */
hrPaymentsRouter.put(
  '/hr/batches/:id/payment',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(z.object({ ids: rowIds, ...corrected }), req.body);
    const access = await accessOf(viewer);
    const b = await visibleBatch(access, req.params.id);
    const { moved, summary } = await db.transaction(async (tx) => {
      await lockBatch(tx, b.id);
      const { rows, own } = await paidRows(tx, access, b.id, input.ids);
      const changed = rows.map((r) => ({ r, changes: changesOf({ date: r.paidDate, reference: r.paymentRef }, input) })).filter((x) => x.changes);
      if (changed.length === 0) throw new HttpError(400, 'تاریخ و شمارهٔ سند همان قبلی است.');
      await tx.update(hrRequests).set({ paidDate: input.date, paymentRef: input.reference }).where(inArray(hrRequests.id, changed.map((x) => x.r.id)));
      const behalf = behalfOf(access, own);
      for (const { r, changes } of changed) await addEvent('request', r.id, viewer, 'payment_corrected', { step: 'payment', comment: withBehalf(behalf, `${changes} · ${input.comment}`) }, tx);
      const summary = [`${toPersianDigits(changed.length)} ردیف`, ...new Set(changed.map((x) => x.changes))].join(' · ');
      await addEvent('batch', b.id, viewer, 'payment_corrected', { step: 'payment', comment: withBehalf(behalf, `${summary} · ${input.comment}`) }, tx);
      return { moved: await syncBatch(tx, b.id, new Date()), summary };
    });
    await tellFinance(access, `list-${b.id}`, `ثبت پرداخت ${batchLabel(b.number)} اصلاح شد`, summary, input.comment, viewer);
    broadcastChange('hr');
    res.json(await batchDetail(access, moved));
  }),
);

/** Rows recorded as paid that were not: the bank sent them back (`failed`), or they were recorded by mistake. */
hrPaymentsRouter.post(
  '/hr/batches/:id/unpaid',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(z.object({ ids: rowIds, comment: why, failed: z.boolean().optional().default(false) }), req.body);
    const access = await accessOf(viewer);
    const b = await visibleBatch(access, req.params.id);
    const now = new Date();
    const action = input.failed ? 'pay_failed' : 'payment_undone';
    const { moved, rows } = await db.transaction(async (tx) => {
      await lockBatch(tx, b.id);
      const { rows, own } = await paidRows(tx, access, b.id, input.ids);
      await tx.update(hrRequests).set({ status: 'approved', paymentRef: '', paidDate: '', paidAt: null, updatedAt: now }).where(inArray(hrRequests.id, input.ids));
      const comment = withBehalf(behalfOf(access, own), input.comment);
      for (const r of rows) await addEvent('request', r.id, viewer, action, { step: 'payment', comment }, tx);
      const who = rows.length <= 3 ? rows.map((r) => r.subjectName).join('، ') : `${toPersianDigits(rows.length)} ردیف`;
      await addEvent('batch', b.id, viewer, action, { step: 'payment', comment: `${who}: ${comment}`, amount: rows.reduce((sum, r) => sum + r.amount, 0) }, tx);
      return { moved: await syncBatch(tx, b.id, now, true), rows };
    });
    for (const r of rows) await tellUnpaid(r, input.comment, viewer.id);
    const total = formatRial(rows.reduce((sum, r) => sum + r.amount, 0));
    await tell(
      [...listWatchers(access, b), ...withSubstitutes(access, access.org.paymentIds)],
      `list-${b.id}`,
      `${batchLabel(b.number)}: ${toPersianDigits(rows.length)} ردیف دوباره منتظر واریز است`,
      `${fullName(viewer)} واریز ${total} ریال را برگرداند. علت: «${shorten(input.comment, 200)}»`,
      viewer.id,
    );
    broadcastChange('hr');
    res.json(await batchDetail(access, moved));
  }),
);

/** The finance manager takes a row that cannot be paid out of a list already approved, as when approving it. */
hrPaymentsRouter.post(
  '/hr/batches/:id/remove',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(z.object({ id: z.string().min(1).max(100), comment: why }), req.body);
    const access = await accessOf(viewer);
    const b = await visibleBatch(access, req.params.id);
    if (!access.financeManager) throw new HttpError(403, 'ردیف فهرست را فقط مدیر مالی حذف می‌کند.');
    const comment = withBehalf(onBehalf(access, access.org.financeManagerIds), input.comment);
    const now = new Date();
    const { moved, row } = await db.transaction(async (tx) => {
      await lockBatch(tx, b.id, 'payment');
      const [row] = await tx
        .update(hrRequests)
        .set({ status: 'rejected', updatedAt: now })
        .where(and(eq(hrRequests.id, input.id), eq(hrRequests.batchId, b.id), eq(hrRequests.status, 'approved')))
        .returning();
      if (!row) throw conflict();
      await addEvent('request', row.id, viewer, 'list_removed', { step: 'finance', comment }, tx);
      await addEvent('batch', b.id, viewer, 'list_removed', { step: 'finance', comment: `${row.subjectName}: ${comment}`, amount: row.amount }, tx);
      return { moved: await syncBatch(tx, b.id, now), row };
    });
    await tell([row.subjectId], row.id, 'مساعدهٔ شما در مالی تأیید نشد', `${fullName(viewer)} (مدیر مالی): «${shorten(input.comment, 200)}»`, viewer.id);
    await tell([b.preparedById, ...withSubstitutes(access, access.org.paymentIds)], `list-${b.id}`, `${batchLabel(b.number)}: ${row.subjectName} از فهرست حذف شد`, `علت: «${shorten(input.comment, 200)}»`, viewer.id);
    broadcastChange('hr');
    res.json(await batchDetail(access, moved));
  }),
);

// ——— A mission's advance, and its settlement ———

/** The mission whose payment (or settlement) this person may correct, and whether they recorded it themselves. */
async function recorded(access: Access, id: string, part: PaymentPart) {
  const r = await visibleRequest(access, id);
  const settlement = settlementOf(r);
  if (r.form !== 'mission' || !(part === 'payment' ? r.paidAt : settlement?.settledAt)) throw new HttpError(400, 'پرداختی برای اصلاح ثبت نشده است.');
  const mark = (await paymentMarksOf([r.id], part)).get(r.id);
  if (!fixesPayment(access, mark)) throw new HttpError(403, NOT_YOURS);
  return { r, settlement, own: mark?.actorId === access.viewer.id };
}

/** The request as it was read: a change made meanwhile is not written over. */
const still = (r: RequestRow) => and(eq(hrRequests.id, r.id), eq(hrRequests.status, r.status), eq(hrRequests.stepIndex, r.stepIndex), eq(hrRequests.updatedAt, r.updatedAt));

hrPaymentsRouter.put(
  '/hr/requests/:id/payment',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(z.object({ of: partField, ...corrected }), req.body);
    const access = await accessOf(viewer);
    const { r, settlement, own } = await recorded(access, req.params.id, input.of);
    const before =
      input.of === 'payment'
        ? { date: r.paidDate || toJalali(r.paidAt!), reference: r.paymentRef }
        : { date: settlement!.settledDate ?? toJalali(new Date(settlement!.settledAt!)), reference: settlement!.reference ?? '' };
    const changes = changesOf(before, input);
    if (!changes) throw new HttpError(400, 'تاریخ و شمارهٔ سند همان قبلی است.');
    const row = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(hrRequests)
        .set(input.of === 'payment' ? { paidDate: input.date, paymentRef: input.reference } : { data: { ...r.data, settlement: { ...settlement!, settledDate: input.date, reference: input.reference } } })
        .where(still(r))
        .returning();
      if (!row) throw conflict();
      await addEvent('request', r.id, viewer, 'payment_corrected', { step: input.of === 'payment' ? 'payment' : 'settle', comment: withBehalf(behalfOf(access, own), `${changes} · ${input.comment}`) }, tx);
      return row;
    });
    await tellFinance(access, r.id, `ثبت ${input.of === 'payment' ? 'پرداخت' : 'تسویهٔ'} ${HR_FORMS[r.form].label} ${r.subjectName} اصلاح شد`, changes, input.comment, viewer);
    broadcastChange('hr');
    res.json(serialize(row, access, new Map()));
  }),
);

/** The advance (or the settlement) was recorded but the money did not move: it waits on finance again. */
hrPaymentsRouter.post(
  '/hr/requests/:id/unpaid',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(z.object({ of: partField, comment: why }), req.body);
    const access = await accessOf(viewer);
    const { r, settlement, own } = await recorded(access, req.params.id, input.of);
    if (!undoable(access, r, input.of)) throw new HttpError(400, 'همکار دریافت این مبلغ را تأیید کرده است؛ فقط تاریخ و شمارهٔ سند اصلاح می‌شود.');
    const now = new Date();
    const row = await db.transaction(async (tx) => {
      const { settledAt: _at, settledDate: _date, reference: _ref, ...open } = settlement ?? {};
      const [row] = await tx
        .update(hrRequests)
        .set({
          ...(input.of === 'payment' ? { paymentRef: '', paidDate: '', paidAt: null } : { data: { ...r.data, settlement: open } }),
          status: 'pending',
          stepIndex: paymentStepAt(access, r, input.of),
          signatures: {},
          stepSince: now,
          remindedAt: null,
          updatedAt: now,
        })
        .where(still(r))
        .returning();
      if (!row) throw conflict();
      await addEvent('request', r.id, viewer, 'payment_undone', { step: input.of === 'payment' ? 'payment' : 'settle', comment: withBehalf(behalfOf(access, own), input.comment) }, tx);
      return row;
    });
    const what = input.of === 'payment' ? 'پرداخت مساعدهٔ' : 'تسویهٔ';
    await tell([r.requesterId, r.subjectId], r.id, `ثبت ${what} مأموریت برگشت`, `${what} ${titleOf(r)} ثبت شده بود ولی انجام نشده است: «${shorten(input.comment, 200)}». دوباره در نوبت مالی است.`, viewer.id);
    await tell(
      [...withSubstitutes(access, access.org.paymentIds), ...withSubstitutes(access, access.org.financeManagerIds)],
      r.id,
      `دوباره منتظر ${input.of === 'payment' ? 'پرداخت' : 'تسویه'}: ${HR_FORMS[r.form].label} ${r.subjectName}`,
      `${fullName(viewer)} ثبت قبلی را برگرداند. علت: «${shorten(input.comment, 200)}»`,
      viewer.id,
    );
    broadcastChange('hr');
    res.json(serialize(row, access, new Map()));
  }),
);

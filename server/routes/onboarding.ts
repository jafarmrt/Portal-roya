import { and, asc, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { isValidJalaliDate, todayJalali, toJalali, toPersianDigits } from '../../shared/jalali.js';
import {
  addDaysJalali,
  ATTENDEES_MAX,
  CONCERN_MAX,
  DOCUMENTS,
  dueDateOf,
  isPhase,
  ITEM_DETAILS_MAX,
  ITEM_TITLE_MAX,
  ITEMS_MAX,
  NOTE_MAX,
  ONBOARDING_FORM,
  type OnboardingAction,
  type Phase,
  type PlanStatus,
  probationEndOf,
  type Responsible,
  RESPONSIBLES,
  type TemplateItem,
} from '../../shared/onboarding.js';
import { PROBATION_MAX, PROBATION_MIN } from '../../shared/candidates.js';
import { REVIEWABLE } from '../../shared/probation.js';
import { type Grade, REMIND_HOUR } from '../../shared/recruitment.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { departmentPages, employees, onboardingConcerns, onboardingItems, onboardingPlans, recruitmentEvents } from '../db/schema.js';
import { isDayOff } from '../dayWeek.js';
import { broadcastChange } from '../events.js';
import { approvedPlan } from '../hiringPlan.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { loadEngine, standingNote, withStanding } from '../processEngine.js';
import { openReview, reviewersOf, reviewPlansOf, rolesOf } from '../probationOpen.js';
import { waitsOn } from '../recruitmentWaiting.js';
import { fullName } from '../serializers.js';
import { handles, requireHandler } from './candidates.js';
import { type Access, accessOf, activePeople, loadRecruitmentSettings, type People, person, placeOf, shorten, signedAs, signs, workdaysBetween } from './recruitment.js';

// «جذب و استخدام», phase 3: the onboarding plan (W-HR-007, F-HR-033) of each new colleague, and of an
// existing colleague who needs it again. HR drafts it (from the template, when the hire is recorded), the
// CEO approves it, each item is done by its person and confirmed by the colleague, and the colleague can
// raise a concern at any time. Overdue items and the end of the probation are reminded.

export const onboardingRouter = Router();

const RECORD = 'onboarding';
type PlanRow = typeof onboardingPlans.$inferSelect;
type ItemRow = typeof onboardingItems.$inferSelect;

export async function addOnboardingEvent(planId: string, actor: SessionUser, action: OnboardingAction, comment = '') {
  await db.insert(recruitmentEvents).values({
    recordType: RECORD,
    recordId: planId,
    action,
    actorId: actor.id,
    actorName: fullName(actor),
    actorPosition: actor.position,
    comment,
  });
}

const isCeo = (access: Access) => access.settings.finalApproverIds.includes(access.viewer.id);
/** The CEO's approval of a plan is theirs, or their substitute's; never the colleague's own as a substitute. */
const approves = (access: Access, p: PlanRow) => isCeo(access) || (p.employeeId !== access.viewer.id && signs(access, access.settings.finalApproverIds));

/** Everyone a plan concerns: HR and the CEO, the unit's head and deputy, its people, and the colleague. */
export function readsPlan(access: Access, p: PlanRow) {
  const me = access.viewer.id;
  return (
    access.seesAll ||
    access.headed.includes(p.department) ||
    access.deputyOf.includes(p.department) ||
    [p.ownerId, p.buddyId, p.followUpId, p.employeeId].includes(me) ||
    (p.status === 'pending' && access.covering.onboarding.has(p.id))
  );
}

/** HR, and the plan's follow-up person, run the plan. */
const runsPlan = (access: Access, p: PlanRow) => handles(access.viewer) || p.followUpId === access.viewer.id;

async function visiblePlan(access: Access, id: string) {
  const [p] = await db.select().from(onboardingPlans).where(eq(onboardingPlans.id, id));
  if (!p) throw new HttpError(404, 'این برنامه پیدا نشد.');
  if (readsPlan(access, p)) return p;
  // Someone with an item in it sees the plan too, to do their part.
  const [mine] = await db
    .select({ id: onboardingItems.id })
    .from(onboardingItems)
    .where(and(eq(onboardingItems.planId, p.id), eq(onboardingItems.assigneeId, access.viewer.id)))
    .limit(1);
  if (mine && p.status === 'active') return p;
  // A reviewer of the probation (phase 4) sees the plan while the review runs.
  if (!p.renewal && (p.reviewStatus === 'open' || p.reviewStatus === 'ceo') && (rolesOf(access.engine, p, await reviewersOf(p, access.settings), access.viewer.id).length > 0 || access.covering.onboarding.has(p.id))) return p;
  throw new HttpError(404, 'این برنامه پیدا نشد.');
}

/** Who an item of the template falls to in this plan. */
function assigneeFor(responsible: Responsible, ids: { hr: string | null; owner: string | null; it: string | null; buddy: string | null; evaluators: string | null }) {
  return ids[responsible] ?? ids.hr;
}

export function templateItems(template: TemplateItem[], grade: Grade, start: string, ids: Parameters<typeof assigneeFor>[1]) {
  return template
    .filter((t) => !(t.gradeOneOnly && grade !== 1))
    .map((t, i) => ({
      id: newId('obitem'),
      position: i,
      title: t.title,
      details: t.details,
      phase: t.phase,
      responsible: t.responsible,
      assigneeId: assigneeFor(t.responsible, ids),
      dueDate: dueDateOf(start, t.phase),
    }));
}

async function unitHead(department: string) {
  const [page] = await db.select({ headId: departmentPages.headId }).from(departmentPages).where(eq(departmentPages.department, department));
  return page?.headId ?? null;
}

/**
 * The draft plan of a hire, made when HR records it: dates from the hire, people from the hiring plan
 * (F-HR-011: the onboarding owner and the evaluators) or else the unit's head, and the template's items.
 */
export async function createPlanForHire(
  actor: SessionUser,
  input: { applicationId: string; requestId: string; personName: string; department: string; jobTitle: string; grade: Grade; startDate: string; probationMonths: number },
) {
  const access = await accessOf(actor);
  const hiring = await approvedPlan(input.requestId);
  const ownerId = hiring?.data.onboardingOwnerId ?? (await unitHead(input.department));
  const ids = {
    hr: actor.id,
    owner: ownerId,
    it: access.settings.itPersonId,
    buddy: null,
    evaluators: hiring?.data.technicalEvaluatorId ?? ownerId,
  };
  const id = newId('onboard');
  await db.transaction(async (tx) => {
    await tx.insert(onboardingPlans).values({
      id,
      applicationId: input.applicationId,
      personName: input.personName,
      department: input.department,
      jobTitle: input.jobTitle,
      grade: input.grade,
      startDate: input.startDate,
      probationMonths: input.probationMonths,
      probationEnd: probationEndOf(input.startDate, input.probationMonths),
      ownerId,
      followUpId: actor.id,
      formCode: ONBOARDING_FORM.code,
      formRevision: ONBOARDING_FORM.revision,
      createdById: actor.id,
    });
    const items = templateItems(access.settings.onboardingTemplate, input.grade, input.startDate, ids);
    if (items.length > 0) await tx.insert(onboardingItems).values(items.map((it) => ({ ...it, planId: id })));
  });
  await addOnboardingEvent(id, actor, 'created', 'از ثبت استخدام');
  return id;
}

// ---- Reading ----

const itemDone = (i: ItemRow) => Boolean(i.doneAt && i.confirmedAt);

function progressOf(items: ItemRow[], today = todayJalali()) {
  return {
    total: items.length,
    done: items.filter(itemDone).length,
    overdue: items.filter((i) => !i.doneAt && i.dueDate < today).length,
  };
}

function waitingOnMe(access: Access, p: PlanRow, items: ItemRow[]) {
  const me = access.viewer.id;
  if (p.status === 'pending') return approves(access, p);
  if ((p.status === 'draft' || p.status === 'returned') && handles(access.viewer)) return true;
  if (p.status !== 'active') return false;
  return items.some((i) => (i.assigneeId === me && !i.doneAt) || (p.employeeId === me && i.doneAt && !i.confirmedAt));
}

function summarize(access: Access, p: PlanRow, items: ItemRow[], people: People) {
  return {
    id: p.id,
    personName: p.personName,
    employee: person(people, p.employeeId),
    department: p.department,
    jobTitle: p.jobTitle,
    grade: p.grade,
    startDate: p.startDate,
    probationMonths: p.probationMonths,
    probationEnd: p.probationEnd,
    status: p.status,
    progress: progressOf(items),
    waitingOnMe: waitingOnMe(access, p, items),
    reviewStatus: p.renewal ? null : p.reviewStatus,
    updatedAt: p.updatedAt.toISOString(),
  };
}

async function itemsOf(planIds: string[]) {
  if (planIds.length === 0) return new Map<string, ItemRow[]>();
  const rows = await db.select().from(onboardingItems).where(inArray(onboardingItems.planId, planIds)).orderBy(asc(onboardingItems.dueDate), asc(onboardingItems.position));
  const map = new Map<string, ItemRow[]>();
  for (const r of rows) map.set(r.planId, [...(map.get(r.planId) ?? []), r]);
  return map;
}

/** The plans this person may read, newest first. */
onboardingRouter.get(
  '/recruitment/onboarding',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const all = await db.select().from(onboardingPlans).orderBy(desc(onboardingPlans.createdAt));
    const reviewing = new Set(await reviewPlansOf(access.viewer.id, access.settings, access.engine));
    const plans = all.filter((p) => readsPlan(access, p) || reviewing.has(p.id));
    const items = await itemsOf(plans.map((p) => p.id));
    const people = await activePeople();
    res.json({ plans: plans.map((p) => summarize(access, p, items.get(p.id) ?? [], people)), canCreate: handles(access.viewer) });
  }),
);

/** A colleague's own plan (while it runs) and the items others' plans ask of them; for the dashboard. */
onboardingRouter.get(
  '/recruitment/onboarding/mine',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const [own] = await db
      .select()
      .from(onboardingPlans)
      .where(and(eq(onboardingPlans.employeeId, viewer.id), eq(onboardingPlans.status, 'active')))
      .orderBy(desc(onboardingPlans.createdAt))
      .limit(1);
    const ownItems = own ? ((await itemsOf([own.id])).get(own.id) ?? []) : [];
    const tasks = await db
      .select({ item: onboardingItems, plan: onboardingPlans })
      .from(onboardingItems)
      .innerJoin(onboardingPlans, eq(onboardingPlans.id, onboardingItems.planId))
      .where(and(eq(onboardingItems.assigneeId, viewer.id), isNull(onboardingItems.doneAt), eq(onboardingPlans.status, 'active')))
      .orderBy(asc(onboardingItems.dueDate));
    const today = todayJalali();
    res.json({
      plan: own
        ? {
            id: own.id,
            startDate: own.startDate,
            probationEnd: own.probationEnd,
            progress: progressOf(ownItems, today),
            toConfirm: ownItems.filter((i) => i.doneAt && !i.confirmedAt).length,
            next: ownItems.filter((i) => !i.doneAt).slice(0, 3).map((i) => ({ id: i.id, title: i.title, dueDate: i.dueDate })),
          }
        : null,
      tasks: tasks.map(({ item, plan }) => ({ id: item.id, planId: plan.id, title: item.title, personName: plan.personName, dueDate: item.dueDate, overdue: item.dueDate < today })),
    });
  }),
);

onboardingRouter.get(
  '/recruitment/onboarding/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const p = await visiblePlan(access, req.params.id);
    const items = (await itemsOf([p.id])).get(p.id) ?? [];
    const people = await activePeople();
    const full = readsPlan(access, p);
    const seesConcerns = full && (runsPlan(access, p) || p.employeeId === viewer.id || isCeo(access) || access.settings.hrApproverIds.includes(viewer.id));
    const concerns = seesConcerns ? await db.select().from(onboardingConcerns).where(eq(onboardingConcerns.planId, p.id)).orderBy(asc(onboardingConcerns.createdAt)) : [];
    const events = full
      ? await db
          .select()
          .from(recruitmentEvents)
          .where(and(eq(recruitmentEvents.recordType, RECORD), eq(recruitmentEvents.recordId, p.id)))
          .orderBy(asc(recruitmentEvents.createdAt), asc(recruitmentEvents.id))
      : [];
    const editable = handles(viewer) && (p.status === 'draft' || p.status === 'returned' || p.status === 'active');
    const me = viewer.id;
    const running = p.status === 'active';
    const nameOf = (id: string | null) => person(people, id);
    res.json({
      ...summarize(access, p, items, people),
      owner: nameOf(p.ownerId),
      buddy: nameOf(p.buddyId),
      followUp: nameOf(p.followUpId),
      meetingDate: p.meetingDate,
      attendees: p.attendeeIds.map((id) => nameOf(id)).filter(Boolean),
      attendeeIds: p.attendeeIds,
      guests: p.guests,
      documents: full ? p.documents : {},
      documentsDue: p.documentsDue,
      returnNote: p.returnNote,
      approvedBy: p.approvedByName ? { name: p.approvedByName, at: p.approvedAt?.toISOString() ?? null } : null,
      formCode: p.formCode,
      formRevision: p.formRevision,
      // Phase 4: where the probation review stands; none for a renewal.
      review: p.renewal ? null : { status: p.reviewStatus, round: p.reviewRound },
      ids: { employeeId: p.employeeId, ownerId: p.ownerId, buddyId: p.buddyId, followUpId: p.followUpId },
      items: items
        .filter((i) => full || i.assigneeId === me)
        .map((i) => ({
          id: i.id,
          title: i.title,
          details: i.details,
          phase: i.phase,
          responsible: i.responsible,
          assignee: nameOf(i.assigneeId),
          assigneeId: i.assigneeId,
          dueDate: i.dueDate,
          note: i.note,
          done: i.doneAt ? { by: i.doneByName, at: i.doneAt.toISOString() } : null,
          confirmed: i.confirmedAt ? { by: i.confirmedByName, at: i.confirmedAt.toISOString() } : null,
          can: {
            done: running && !i.confirmedAt && (i.assigneeId === me || runsPlan(access, p)),
            confirm: running && Boolean(i.doneAt) && !i.confirmedAt && (p.employeeId === me || runsPlan(access, p)),
          },
        })),
      concerns: concerns.map((c) => ({
        id: c.id,
        text: c.text,
        byName: c.createdByName,
        at: c.createdAt.toISOString(),
        answer: c.answer,
        answeredBy: c.answeredByName,
        answeredAt: c.answeredAt?.toISOString() ?? null,
      })),
      events: events.map((e) => ({ id: e.id, action: e.action, actorName: e.actorName, comment: e.comment, at: e.createdAt.toISOString() })),
      approvesInPlaceOf: placeOf(access, people, access.settings.finalApproverIds),
      can: {
        edit: editable,
        submit: handles(viewer) && (p.status === 'draft' || p.status === 'returned'),
        decide: p.status === 'pending' && approves(access, p),
        finish: handles(viewer) && p.status === 'active',
        cancel: handles(viewer) && p.status !== 'done' && p.status !== 'cancelled',
        reopen: handles(viewer) && (p.status === 'done' || p.status === 'cancelled'),
        concern: running && (p.employeeId === me || runsPlan(access, p)),
        answer: running && (runsPlan(access, p) || access.settings.hrApproverIds.includes(me)),
        full,
      },
    });
  }),
);

// ---- HR's work on the plan ----

const personId = z.string().min(1).max(60).nullable();
const jalali = z.string().refine(isValidJalaliDate, 'تاریخ را به شکل ۱۴۰۵/۱۰/۰۱ وارد کنید.');
const itemSchema = z.object({
  id: z.string().max(60).optional(),
  title: z.string().trim().min(1, 'عنوان هر آیتم را بنویسید.').max(ITEM_TITLE_MAX),
  details: z.string().trim().max(ITEM_DETAILS_MAX).optional().default(''),
  phase: z.string().refine(isPhase, 'زمان آیتم درست نیست.'),
  responsible: z.enum(RESPONSIBLES.map((r) => r.id) as [Responsible, ...Responsible[]]).optional().default('hr'),
  assigneeId: personId.optional().default(null),
  dueDate: jalali.optional(),
});
const planSchema = z.object({
  employeeId: personId.optional().default(null),
  startDate: jalali,
  probationMonths: z.number().int().min(PROBATION_MIN).max(PROBATION_MAX),
  ownerId: personId.optional().default(null),
  buddyId: personId.optional().default(null),
  followUpId: personId.optional().default(null),
  meetingDate: z.union([z.literal(''), jalali]).optional().default(''),
  attendeeIds: z.array(z.string().max(60)).max(ATTENDEES_MAX).optional().default([]),
  guests: z.string().trim().max(300).optional().default(''),
  documents: z.record(z.string(), z.boolean()).optional().default({}),
  documentsDue: z.union([z.literal(''), jalali]).optional().default(''),
  items: z.array(itemSchema).max(ITEMS_MAX),
});

async function requireColleagues(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return;
  const found = await db.select({ id: employees.id }).from(employees).where(and(inArray(employees.id, wanted), eq(employees.isActive, true)));
  if (found.length !== wanted.length) throw new HttpError(400, 'یکی از همکاران انتخاب‌شده پیدا نشد یا غیرفعال است.');
}

/** HR makes a plan for a colleague already at work (W-HR-007: renewed onboarding), from the template. */
onboardingRouter.post(
  '/recruitment/onboarding',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const input = parse(
      z.object({ employeeId: z.string().min(1).max(60), startDate: jalali, probationMonths: z.number().int().min(PROBATION_MIN).max(PROBATION_MAX).optional().default(1) }),
      req.body,
    );
    const [e] = await db.select().from(employees).where(and(eq(employees.id, input.employeeId), eq(employees.isActive, true)));
    if (!e) throw new HttpError(400, 'این همکار پیدا نشد.');
    const ownerId = await unitHead(e.department);
    const id = newId('onboard');
    await db.transaction(async (tx) => {
      await tx.insert(onboardingPlans).values({
        id,
        employeeId: e.id,
        personName: fullName(e),
        department: e.department,
        jobTitle: e.position,
        grade: 2,
        startDate: input.startDate,
        probationMonths: input.probationMonths,
        probationEnd: probationEndOf(input.startDate, input.probationMonths),
        renewal: true,
        ownerId,
        followUpId: viewer.id,
        formCode: ONBOARDING_FORM.code,
        formRevision: ONBOARDING_FORM.revision,
        createdById: viewer.id,
      });
      const items = templateItems(
        access.settings.onboardingTemplate.filter((t) => t.phase !== 'before'),
        2,
        input.startDate,
        { hr: viewer.id, owner: ownerId, it: access.settings.itPersonId, buddy: null, evaluators: ownerId },
      );
      if (items.length > 0) await tx.insert(onboardingItems).values(items.map((it) => ({ ...it, planId: id })));
    });
    await addOnboardingEvent(id, viewer, 'created', 'تجدید جامعه‌پذیری');
    broadcastChange('recruitment');
    res.status(201).json({ id });
  }),
);

/** HR edits the plan: dates, people, the documents received, and the items (kept done where they were). */
onboardingRouter.put(
  '/recruitment/onboarding/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const p = await visiblePlan(access, req.params.id);
    if (p.status !== 'draft' && p.status !== 'returned' && p.status !== 'active') throw new HttpError(409, 'این برنامه بسته شده است؛ برای اصلاح، آن را بازگشایی کنید.');
    const input = parse(planSchema, req.body);
    await requireColleagues([input.employeeId, input.ownerId, input.buddyId, input.followUpId, ...input.attendeeIds, ...input.items.map((i) => i.assigneeId)]);
    const known = new Set(DOCUMENTS.map((d) => d.id));
    const documents = Object.fromEntries(Object.entries(input.documents).filter(([k]) => known.has(k)));
    const existing = (await itemsOf([p.id])).get(p.id) ?? [];
    const byId = new Map(existing.map((i) => [i.id, i]));
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(onboardingPlans)
        .set({
          employeeId: input.employeeId,
          startDate: input.startDate,
          probationMonths: input.probationMonths,
          probationEnd: p.extendedMonths > 0 ? probationEndOf(input.startDate, input.probationMonths + p.extendedMonths) : probationEndOf(input.startDate, input.probationMonths),
          ownerId: input.ownerId,
          buddyId: input.buddyId,
          followUpId: input.followUpId,
          meetingDate: input.meetingDate,
          attendeeIds: [...new Set(input.attendeeIds)],
          guests: input.guests,
          documents,
          documentsDue: input.documentsDue,
          updatedAt: now,
        })
        .where(eq(onboardingPlans.id, p.id));
      const keep = new Set<string>();
      for (const [position, item] of input.items.entries()) {
        const old = item.id ? byId.get(item.id) : undefined;
        const dueDate = item.dueDate ?? dueDateOf(input.startDate, item.phase as Phase);
        const fields = { position, title: item.title, details: item.details, phase: item.phase as Phase, responsible: item.responsible, assigneeId: item.assigneeId, dueDate };
        if (old) {
          keep.add(old.id);
          // A new due date, or a new person, asks for a new reminder.
          const remind = old.dueDate !== dueDate || old.assigneeId !== item.assigneeId ? { remindedAt: null } : {};
          await tx.update(onboardingItems).set({ ...fields, ...remind }).where(eq(onboardingItems.id, old.id));
        } else {
          await tx.insert(onboardingItems).values({ id: newId('obitem'), planId: p.id, ...fields });
        }
      }
      const gone = existing.filter((i) => !keep.has(i.id)).map((i) => i.id);
      if (gone.length > 0) await tx.delete(onboardingItems).where(inArray(onboardingItems.id, gone));
    });
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

/** HR sends the plan to the CEO; a CEO who sends it approves it at once. */
onboardingRouter.post(
  '/recruitment/onboarding/:id/submit',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const p = await visiblePlan(access, req.params.id);
    if (p.status !== 'draft' && p.status !== 'returned') throw new HttpError(409, 'این برنامه پیش‌نویس نیست.');
    const items = (await itemsOf([p.id])).get(p.id) ?? [];
    if (items.length === 0) throw new HttpError(400, 'برنامه آیتمی ندارد.');
    if (items.some((i) => !i.assigneeId)) throw new HttpError(400, 'برای همهٔ آیتم‌ها مسئول تعیین کنید.');
    if (access.settings.finalApproverIds.length === 0) throw new HttpError(409, 'مدیرعامل یا قائم‌مقام در «تنظیمات جذب» تعیین نشده است.');
    const now = new Date();
    if (isCeo(access)) {
      await approve(p, viewer, now, '');
    } else {
      const [moved] = await db
        .update(onboardingPlans)
        .set({ status: 'pending', submittedAt: now, returnNote: '', updatedAt: now })
        .where(and(eq(onboardingPlans.id, p.id), inArray(onboardingPlans.status, ['draft', 'returned'])))
        .returning();
      if (!moved) throw new HttpError(409, 'وضعیت برنامه همین حالا عوض شد.');
      await addOnboardingEvent(p.id, viewer, 'submitted');
      await createNotifications(waitsOn(access.engine, { holders: access.settings.finalApproverIds, personal: false, about: p.employeeId }).filter((id) => id !== viewer.id), {
        title: `برنامهٔ جامعه‌پذیری منتظر تأیید شما`,
        message: `${p.personName}، ${p.jobTitle} (${p.department})، شروع ${toPersianDigits(p.startDate)}`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: `onboarding-${p.id}`,
      });
    }
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

/** The plan starts: everyone with an item hears what is theirs, and the colleague hears of their plan. */
async function approve(p: PlanRow, actor: SessionUser, now: Date, comment: string, note = '') {
  const [moved] = await db
    .update(onboardingPlans)
    .set({ status: 'active', approvedById: actor.id, approvedByName: signedAs(actor, note), approvedAt: now, returnNote: '', updatedAt: now })
    .where(and(eq(onboardingPlans.id, p.id), inArray(onboardingPlans.status, ['draft', 'returned', 'pending'])))
    .returning();
  if (!moved) throw new HttpError(409, 'وضعیت برنامه همین حالا عوض شد.');
  await addOnboardingEvent(p.id, actor, 'approved', withStanding(note, comment));
  const items = (await itemsOf([p.id])).get(p.id) ?? [];
  const byPerson = new Map<string, ItemRow[]>();
  for (const i of items) if (i.assigneeId && i.assigneeId !== actor.id) byPerson.set(i.assigneeId, [...(byPerson.get(i.assigneeId) ?? []), i]);
  for (const [id, list] of byPerson) {
    await createNotifications(
      [id],
      {
        title: `جامعه‌پذیری ${shorten(p.personName, 40)}: ${list.length.toLocaleString('fa-IR')} کار با شما`,
        message: list
          .slice(0, 5)
          .map((i) => `${i.title} (تا ${toPersianDigits(i.dueDate)})`)
          .join('، '),
        type: 'recruitment',
        linkTab: 'dashboard',
      },
      { email: true },
    );
  }
  const others = [p.employeeId, p.buddyId, p.ownerId].filter((id): id is string => Boolean(id) && id !== actor.id && !byPerson.has(id!));
  if (others.length > 0) {
    await createNotifications(others, {
      title: `برنامهٔ جامعه‌پذیری ${shorten(p.personName, 40)} تأیید شد`,
      message: `شروع ${toPersianDigits(p.startDate)}، پایان دورهٔ آزمایشی ${toPersianDigits(p.probationEnd)}`,
      type: 'recruitment',
      linkTab: 'dashboard',
    });
  }
}

onboardingRouter.post(
  '/recruitment/onboarding/:id/decision',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const p = await visiblePlan(access, req.params.id);
    if (!approves(access, p)) throw new HttpError(403, 'برنامهٔ جامعه‌پذیری را مدیرعامل یا قائم‌مقام تأیید می‌کند.');
    if (p.status !== 'pending') throw new HttpError(409, 'این برنامه منتظر تأیید نیست.');
    const input = parse(z.object({ decision: z.enum(['approve', 'return']), comment: z.string().trim().max(NOTE_MAX).optional().default('') }), req.body);
    const now = new Date();
    const note = standingNote(access.engine, viewer.id, access.settings.finalApproverIds);
    if (input.decision === 'approve') {
      await approve(p, viewer, now, input.comment, note);
    } else {
      if (!input.comment) throw new HttpError(400, 'علت برگشت را بنویسید.');
      const [moved] = await db
        .update(onboardingPlans)
        .set({ status: 'returned', returnNote: input.comment, updatedAt: now })
        .where(and(eq(onboardingPlans.id, p.id), eq(onboardingPlans.status, 'pending')))
        .returning();
      if (!moved) throw new HttpError(409, 'وضعیت برنامه همین حالا عوض شد.');
      await addOnboardingEvent(p.id, viewer, 'returned', withStanding(note, input.comment));
      if (p.followUpId && p.followUpId !== viewer.id) {
        await createNotifications([p.followUpId], {
          title: `برنامهٔ جامعه‌پذیری ${shorten(p.personName, 40)} برای اصلاح برگشت`,
          message: shorten(input.comment, 200),
          type: 'recruitment',
          linkTab: 'recruitment',
          linkId: `onboarding-${p.id}`,
        });
      }
    }
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

const closeSchema = z.object({ comment: z.string().trim().max(NOTE_MAX).optional().default('') });

/** HR closes a plan at its end, cancels it (the colleague did not come), or opens it again. */
for (const [path, from, to, action] of [
  ['finish', ['active'], 'done', 'finished'],
  ['cancel', ['draft', 'returned', 'pending', 'active'], 'cancelled', 'cancelled'],
  ['reopen', ['done', 'cancelled'], 'draft', 'reopened'],
] as [string, PlanStatus[], PlanStatus, OnboardingAction][]) {
  onboardingRouter.post(
    `/recruitment/onboarding/:id/${path}`,
    route(async (req, res) => {
      const viewer = currentUser(req);
      requireHandler(viewer);
      const access = await accessOf(viewer);
      const p = await visiblePlan(access, req.params.id);
      const input = parse(closeSchema, req.body ?? {});
      const [moved] = await db
        .update(onboardingPlans)
        .set({ status: to, updatedAt: new Date() })
        .where(and(eq(onboardingPlans.id, p.id), inArray(onboardingPlans.status, from)))
        .returning();
      if (!moved) throw new HttpError(409, 'این کار در وضعیت فعلی برنامه ممکن نیست.');
      await addOnboardingEvent(p.id, viewer, action, input.comment);
      broadcastChange('recruitment');
      res.json({ ok: true });
    }),
  );
}

// ---- The items ----

async function itemOf(access: Access, planId: string, itemId: string) {
  const p = await visiblePlan(access, planId);
  if (p.status !== 'active') throw new HttpError(409, 'این برنامه در جریان نیست.');
  const [item] = await db.select().from(onboardingItems).where(and(eq(onboardingItems.id, itemId), eq(onboardingItems.planId, p.id)));
  if (!item) throw new HttpError(404, 'این آیتم پیدا نشد.');
  return { p, item };
}

/** The person of an item (or HR) marks it done, or takes that back before the colleague confirmed it. */
onboardingRouter.post(
  '/recruitment/onboarding/:id/items/:itemId/done',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { p, item } = await itemOf(access, req.params.id, req.params.itemId);
    if (item.assigneeId !== viewer.id && !runsPlan(access, p)) throw new HttpError(403, 'این آیتم با شما نیست.');
    if (item.confirmedAt) throw new HttpError(409, 'همکار انجام این آیتم را تأیید کرده است.');
    const input = parse(z.object({ undo: z.boolean().optional().default(false), note: z.string().trim().max(NOTE_MAX).optional() }), req.body ?? {});
    const now = new Date();
    await db
      .update(onboardingItems)
      .set(
        input.undo
          ? { doneAt: null, doneById: null, doneByName: '' }
          : { doneAt: now, doneById: viewer.id, doneByName: fullName(viewer), ...(input.note !== undefined ? { note: input.note } : {}) },
      )
      .where(eq(onboardingItems.id, item.id));
    if (!input.undo) {
      await addOnboardingEvent(p.id, viewer, 'item_done', item.title);
      if (p.employeeId && p.employeeId !== viewer.id) {
        await createNotifications([p.employeeId], {
          title: 'جامعه‌پذیری: تأیید شما لازم است',
          message: `«${shorten(item.title, 80)}» انجام شد. اگر درست است، در کارت «جامعه‌پذیری من» تأیید کنید.`,
          type: 'recruitment',
          linkTab: 'dashboard',
        });
      }
    }
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

/** The colleague confirms an item was done for them; HR may record it for someone with no account yet. */
onboardingRouter.post(
  '/recruitment/onboarding/:id/items/:itemId/confirm',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { p, item } = await itemOf(access, req.params.id, req.params.itemId);
    const self = p.employeeId === viewer.id;
    if (!self && !runsPlan(access, p)) throw new HttpError(403, 'انجام آیتم را خود همکار تأیید می‌کند.');
    if (!item.doneAt) throw new HttpError(409, 'این آیتم هنوز انجام نشده است.');
    const [moved] = await db
      .update(onboardingItems)
      .set({ confirmedAt: new Date(), confirmedById: viewer.id, confirmedByName: self ? fullName(viewer) : `${fullName(viewer)} از طرف ${p.personName}` })
      .where(and(eq(onboardingItems.id, item.id), isNull(onboardingItems.confirmedAt)))
      .returning();
    if (!moved) throw new HttpError(409, 'این آیتم قبلاً تأیید شده است.');
    await addOnboardingEvent(p.id, viewer, 'item_confirmed', item.title);
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

// ---- Concerns (W-HR-007 5-3) ----

onboardingRouter.post(
  '/recruitment/onboarding/:id/concerns',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const p = await visiblePlan(access, req.params.id);
    if (p.status !== 'active') throw new HttpError(409, 'این برنامه در جریان نیست.');
    if (p.employeeId !== viewer.id && !runsPlan(access, p)) throw new HttpError(403, 'دغدغه را خود همکار ثبت می‌کند.');
    const input = parse(z.object({ text: z.string().trim().min(1, 'دغدغه را بنویسید.').max(CONCERN_MAX) }), req.body);
    await db.insert(onboardingConcerns).values({ id: newId('obconcern'), planId: p.id, text: input.text, createdById: viewer.id, createdByName: fullName(viewer) });
    await addOnboardingEvent(p.id, viewer, 'concern');
    const to = [...new Set([...access.settings.hrApproverIds, p.followUpId].filter((id): id is string => Boolean(id) && id !== viewer.id))];
    await createNotifications(
      to,
      {
        title: `دغدغهٔ ${shorten(p.personName, 40)} در جامعه‌پذیری`,
        message: shorten(input.text, 200),
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: `onboarding-${p.id}`,
      },
      { email: true },
    );
    broadcastChange('recruitment');
    res.status(201).json({ ok: true });
  }),
);

onboardingRouter.post(
  '/recruitment/onboarding/:id/concerns/:concernId/answer',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const p = await visiblePlan(access, req.params.id);
    if (!runsPlan(access, p) && !access.settings.hrApproverIds.includes(viewer.id)) throw new HttpError(403, 'به دغدغه منابع انسانی پاسخ می‌دهد.');
    const input = parse(z.object({ answer: z.string().trim().min(1, 'پاسخ را بنویسید.').max(CONCERN_MAX) }), req.body);
    const [c] = await db
      .update(onboardingConcerns)
      .set({ answer: input.answer, answeredById: viewer.id, answeredByName: fullName(viewer), answeredAt: new Date() })
      .where(and(eq(onboardingConcerns.id, req.params.concernId), eq(onboardingConcerns.planId, p.id)))
      .returning();
    if (!c) throw new HttpError(404, 'این دغدغه پیدا نشد.');
    await addOnboardingEvent(p.id, viewer, 'concern_answered');
    if (c.createdById && c.createdById !== viewer.id) {
      await createNotifications([c.createdById], { title: 'پاسخ به دغدغهٔ شما', message: shorten(input.answer, 200), type: 'recruitment', linkTab: 'dashboard' });
    }
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

// ---- Reminders ----

/**
 * Daily: an item past its date and not done reminds its person and the follow-up person, on a working day,
 * and again every as many working days as the recruitment settings say (once, where they say none); a week
 * before the probation ends, HR and the unit's head are told to check the onboarding before the review.
 */
export async function processOnboardingReminders(now = new Date()) {
  if (now.getHours() < REMIND_HOUR) return 0;
  const today = toJalali(now);
  const settings = await loadRecruitmentSettings();
  const cache = new Map<string, boolean>();
  const late = (await isDayOff(now)) ? [] : await db
    .select({ item: onboardingItems, plan: onboardingPlans })
    .from(onboardingItems)
    .innerJoin(onboardingPlans, eq(onboardingPlans.id, onboardingItems.planId))
    .where(and(eq(onboardingPlans.status, 'active'), isNull(onboardingItems.doneAt), lt(onboardingItems.dueDate, today)));
  let reminded = 0;
  for (const { item, plan } of late) {
    if (item.remindedAt && (settings.remindAfterDays === 0 || (await workdaysBetween(item.remindedAt, now, cache)) < settings.remindAfterDays)) continue;
    // Claimed first, so two servers (or two ticks) never remind twice.
    const [claimed] = await db
      .update(onboardingItems)
      .set({ remindedAt: now })
      .where(and(eq(onboardingItems.id, item.id), item.remindedAt ? eq(onboardingItems.remindedAt, item.remindedAt) : isNull(onboardingItems.remindedAt)))
      .returning({ id: onboardingItems.id });
    if (!claimed) continue;
    reminded++;
    const to = [...new Set([item.assigneeId, plan.followUpId].filter((id): id is string => Boolean(id)))];
    await createNotifications(
      to,
      {
        title: `جامعه‌پذیری ${shorten(plan.personName, 40)}: کار عقب افتاده`,
        message: `«${shorten(item.title, 80)}» تا ${toPersianDigits(item.dueDate)} باید انجام می‌شد.`,
        type: 'recruitment',
        linkTab: 'dashboard',
      },
      { email: true },
    );
  }
  const { hrApproverIds } = settings;
  const ending = await db
    .select()
    .from(onboardingPlans)
    .where(and(eq(onboardingPlans.status, 'active'), isNull(onboardingPlans.endReminderAt)));
  for (const p of ending) {
    if (addDaysJalali(p.probationEnd, -7) > today) continue;
    const [claimed] = await db
      .update(onboardingPlans)
      .set({ endReminderAt: now })
      .where(and(eq(onboardingPlans.id, p.id), isNull(onboardingPlans.endReminderAt)))
      .returning({ id: onboardingPlans.id });
    if (!claimed) continue;
    const items = (await itemsOf([p.id])).get(p.id) ?? [];
    const progress = progressOf(items, today);
    await createNotifications(
      [...new Set([...hrApproverIds, p.followUpId, p.ownerId].filter((id): id is string => Boolean(id)))],
      {
        title: `یک هفته تا پایان دورهٔ آزمایشی ${shorten(p.personName, 40)}`,
        message: `پایان ${toPersianDigits(p.probationEnd)}. جامعه‌پذیری: ${progress.done.toLocaleString('fa-IR')} از ${progress.total.toLocaleString('fa-IR')} آیتم کامل${progress.overdue > 0 ? `، ${progress.overdue.toLocaleString('fa-IR')} عقب افتاده` : ''}. پیش از ارزیابی آن را بررسی کنید.`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: `onboarding-${p.id}`,
      },
      { email: true },
    );
  }
  // Phase 4: a week before the probation ends, its review (F-HR-005) opens to the reviewers.
  const reviewing = await db
    .select()
    .from(onboardingPlans)
    .where(and(inArray(onboardingPlans.status, REVIEWABLE), eq(onboardingPlans.renewal, false), eq(onboardingPlans.reviewStatus, 'none')));
  const engine = reviewing.length > 0 ? await loadEngine(now) : null;
  for (const p of reviewing) {
    if (addDaysJalali(p.probationEnd, -7) > today) continue;
    await openReview(p, settings, engine!, now);
  }
  return reminded;
}

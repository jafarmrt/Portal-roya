import { and, arrayContains, eq, gte, inArray, isNull, ne, or } from 'drizzle-orm';
import { CASE_ROLES } from '../shared/hrCases.js';
import { ORG_ROLES } from '../shared/hrServices.js';
import { COMMITTEES } from '../shared/hiring.js';
import { toPersianDigits, todayJalali } from '../shared/jalali.js';
import { type OpenWork, type OpenWorkItem, openWorkText } from '../shared/openWork.js';
import type { PlanStatus } from '../shared/onboarding.js';
import type { RecruitmentSettings } from '../shared/recruitment.js';
import type { TaskStatus } from '../shared/tasks.js';
import { audit } from './audit.js';
import { isAdmin, type SessionUser } from './auth.js';
import { db } from './db/index.js';
import {
  documents, employees, guides, hrBatches, hrCases, hrRequests, interviewResults, interviews, assignedTasks, meetingActionEvents, meetingActionOwners,
  meetings, meetingSeries, onboardingItems, onboardingPlans, processRoles, settings, staffingRequests, trainings,
} from './db/schema.js';
import { broadcastChange, signalUser } from './events.js';
import { HttpError, newId } from './http.js';
import { meetingPeopleIds } from './meetings.js';
import { createNotifications } from './notify.js';
import { loadOrgStructure, saveOrgStructure } from './orgStructure.js';
import { loadCaseRoles, loadEngine, saveCaseRoles, waitingOn, withSubstitutes } from './processEngine.js';
import { unitHeads, waitingItems, type WaitingKind, waitsOn } from './recruitmentWaiting.js';
import { shapeOf as hrShape } from './routes/hr.js';
import { loadRecruitmentSettings, shapeOf as staffingShape, staffingEngine } from './routes/recruitment.js';
import { fullName } from './serializers.js';
import { setUnitHead } from './unitHeads.js';
import type { UnitTx } from './unitPlaces.js';

// What someone still holds when they are about to leave (deactivated, or without an account), and handing it
// to a successor. The roles and the unit's headship go first: a waiting request reads them live, so it follows
// by itself. Then the open work kept in their own name.

type Employee = typeof employees.$inferSelect;

const EXAMPLES = 4;
const OPEN_TASKS: TaskStatus[] = ['new', 'accepted', 'in_progress'];
const OPEN_PLANS: PlanStatus[] = ['draft', 'pending', 'active', 'returned'];

const STAGE_LABELS: Record<WaitingKind, string> = {
  plan: 'طرح جذب',
  minutes: 'صورت‌جلسهٔ کمیته',
  review: 'بررسی رزومه',
  decision: 'تصمیم نهایی جذب',
  onboarding: 'برنامهٔ جامعه‌پذیری',
  probation: 'ارزیابی دورهٔ آزمایشی',
  probationDecision: 'تصمیم دورهٔ آزمایشی',
  interview: 'مصاحبه',
};

/** The process engine with this person able to sign in, or not; whom they stand in for is not their own work. */
async function engines(person: Employee, recruitment: RecruitmentSettings, present: boolean) {
  const [engine, staffing, heads] = await Promise.all([loadEngine(), staffingEngine(recruitment), unitHeads()]);
  const people = new Map(engine.people);
  if (present) people.set(person.id, person);
  else people.delete(person.id);
  const standing = {
    people,
    heads: new Map([...heads].filter(([, id]) => people.has(id))),
    substitutes: new Map([...engine.substitutes].filter(([away, substitute]) => people.has(away) && substitute !== person.id)),
  };
  return { engine: { ...engine, ...standing }, staffing: { ...staffing, ...standing } };
}
type Engines = Awaited<ReturnType<typeof engines>>;

interface WaitingRecord {
  key: string;
  label: string;
  /** Sent back to whoever asked for it: only they correct and send it again. */
  own: boolean;
  holders: (on: Engines) => string[];
}

/** Every request, list and recruitment stage that waits on someone now. */
async function waitingRecords(recruitment: RecruitmentSettings, forms: Engines): Promise<WaitingRecord[]> {
  const [requests, cases, staffing, batches, stages] = await Promise.all([
    db.select().from(hrRequests).where(inArray(hrRequests.status, ['pending', 'returned'])),
    db.select().from(hrCases).where(inArray(hrCases.status, ['pending', 'returned'])),
    db.select().from(staffingRequests).where(inArray(staffingRequests.status, ['pending', 'returned'])),
    db.select().from(hrBatches).where(inArray(hrBatches.status, ['finance', 'payment'])),
    waitingItems(recruitment),
  ]);
  return [
    ...requests.map((r): WaitingRecord => {
      const shape = hrShape(r);
      return { key: `hr:${r.id}`, label: `${forms.engine.forms.of(shape).label} ${toPersianDigits(r.number)}`, own: r.status === 'returned', holders: (on) => waitingOn(on.engine, shape) };
    }),
    ...cases.map((c): WaitingRecord => ({ key: `case:${c.id}`, label: `${forms.engine.forms.of(c).label} ${toPersianDigits(c.number)}`, own: c.status === 'returned', holders: (on) => waitingOn(on.engine, c) })),
    ...staffing.map((r): WaitingRecord => ({ key: `staffing:${r.id}`, label: 'درخواست نیرو', own: r.status === 'returned', holders: (on) => waitingOn(on.staffing, staffingShape(r)) })),
    ...batches.map((b): WaitingRecord => ({
      key: `batch:${b.id}`,
      label: `فهرست مساعده ${toPersianDigits(b.number)}`,
      own: false,
      holders: (on) => withSubstitutes(on.engine, b.status === 'finance' ? on.engine.org.financeManagerIds : on.engine.org.paymentIds),
    })),
    ...stages.map((w): WaitingRecord => ({ key: w.key, label: STAGE_LABELS[w.kind], own: false, holders: (on) => waitsOn(on.engine, w) })),
  ];
}

const openTasks = (column: typeof assignedTasks.assigneeId | typeof assignedTasks.assignerId, id: string) => and(eq(column, id), inArray(assignedTasks.status, OPEN_TASKS));
const openActions = (id: string) => and(eq(meetingActionOwners.responderId, id), inArray(meetingActionOwners.status, ['open', 'extension']), ne(meetings.status, 'cancelled'));
const openMeetings = (id: string) => and(or(eq(meetings.secretaryId, id), eq(meetings.chairId, id)), inArray(meetings.status, ['draft', 'review']));
const liveSeries = (id: string) => and(or(eq(meetingSeries.secretaryId, id), eq(meetingSeries.chairId, id)), eq(meetingSeries.active, true));
const openPlans = (id: string) => and(or(eq(onboardingPlans.ownerId, id), eq(onboardingPlans.buddyId, id), eq(onboardingPlans.followUpId, id)), inArray(onboardingPlans.status, OPEN_PLANS));

/** Interviews still to be held or written up by this person. */
async function openInterviews(id: string) {
  const rows = await db
    .select({ id: interviews.id })
    .from(interviews)
    .where(and(arrayContains(interviews.interviewerIds, [id]), ne(interviews.status, 'cancelled'), ne(interviews.status, 'done')));
  if (rows.length === 0) return [];
  const written = await db
    .select({ id: interviewResults.interviewId })
    .from(interviewResults)
    .where(and(eq(interviewResults.interviewerId, id), inArray(interviewResults.interviewId, rows.map((r) => r.id))));
  return rows.map((r) => r.id).filter((x) => !written.some((w) => w.id === x));
}

const openItems = async (id: string) =>
  (
    await db
      .select({ id: onboardingItems.id })
      .from(onboardingItems)
      .innerJoin(onboardingPlans, eq(onboardingPlans.id, onboardingItems.planId))
      .where(and(eq(onboardingItems.assigneeId, id), isNull(onboardingItems.doneAt), inArray(onboardingPlans.status, OPEN_PLANS)))
  ).map((r) => r.id);

/** Still with the company, only without an account: they stay the manager of their people. */
export const staysOn = (person: Pick<Employee, 'isActive' | 'hasAccount'>) => person.isActive && !person.hasAccount;

/** What this person holds and has open now, active or not. */
export async function openWorkOf(person: Employee, stays = staysOn(person)): Promise<OpenWork> {
  const id = person.id;
  const recruitment = await loadRecruitmentSettings();
  const [here, gone] = await Promise.all([engines(person, recruitment, true), engines(person, recruitment, false)]);
  const { org, roles, heads } = here.engine;
  const items: OpenWorkItem[] = [];
  const add = (key: string, label: string, kind: OpenWorkItem['kind'], found: number | string[], { stalls = false, moves = true } = {}) => {
    const count = typeof found === 'number' ? found : found.length;
    if (count > 0) items.push({ key, label, kind, count, examples: typeof found === 'number' ? [] : [...new Set(found)].slice(0, EXAMPLES), stalls, moves });
  };
  const nobodyElse = (ids: string[]) => !ids.some((x) => gone.engine.people.has(x));
  const deputyOf = (department: string) => org.deputies.find((d) => d.departments.includes(department) && d.personId && gone.engine.people.has(d.personId));

  const headed = [...heads].filter(([, head]) => head === id).map(([department]) => department);
  add('unitHead', 'مسئول واحد', 'role', headed, { stalls: headed.some((d) => !deputyOf(d)) });
  const deputies = org.deputies.filter((d) => d.personId === id);
  add('deputy', 'معاون', 'role', deputies.map((d) => d.title), { stalls: deputies.some((d) => d.departments.some((u) => !gone.engine.heads.has(u))) });
  for (const r of ORG_ROLES) if (org[r.key].includes(id)) add(r.key, r.label, 'role', 1, { stalls: nobodyElse(org[r.key]) });
  // The advisor's step is skipped when nobody holds the role.
  for (const r of CASE_ROLES) if (roles[r.key].includes(id)) add(r.key, r.label, 'role', 1, { stalls: r.key !== 'psychologistIds' && nobodyElse(roles[r.key]) });
  const formRoles = [...here.engine.forms.roles.values()].filter((r) => r.personIds.includes(id));
  add('formRoles', 'نقش در فرم‌ساز', 'role', formRoles.map((r) => r.label), { stalls: formRoles.some((r) => nobodyElse(r.personIds)) });
  for (const c of COMMITTEES) {
    const k = recruitment.committees[c.id];
    if (k.chairId === id) add(`${c.id}Chair`, `رئیس ${c.label}`, 'role', 1, { stalls: true });
    else if (k.secretaryId === id || k.memberIds.includes(id)) add(`${c.id}Member`, `${k.secretaryId === id ? 'دبیر' : 'عضو'} ${c.label}`, 'role', 1);
  }
  if (recruitment.itPersonId === id) add('itPerson', 'انفورماتیک در جامعه‌پذیری', 'role', 1);

  const [records, reports, received, given, actions, draftMeetings, series, owned, written, courses, plans, planItems, interviewIds, manager] = await Promise.all([
    waitingRecords(recruitment, here),
    db.$count(employees, and(eq(employees.directManagerId, id), eq(employees.isActive, true))),
    db.$count(assignedTasks, openTasks(assignedTasks.assigneeId, id)),
    db.$count(assignedTasks, openTasks(assignedTasks.assignerId, id)),
    db.select({ confidential: meetings.confidential }).from(meetingActionOwners).innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId)).where(openActions(id)),
    db.select({ confidential: meetings.confidential }).from(meetings).where(openMeetings(id)),
    db.select({ confidential: meetingSeries.confidential }).from(meetingSeries).where(liveSeries(id)),
    db.$count(documents, eq(documents.ownerId, id)),
    db.$count(guides, eq(guides.ownerId, id)),
    db.$count(trainings, and(eq(trainings.instructorId, id), gte(trainings.date, todayJalali()))),
    db.$count(onboardingPlans, openPlans(id)),
    openItems(id),
    openInterviews(id),
    person.directManagerId ? db.select().from(employees).where(eq(employees.id, person.directManagerId)) : [],
  ]);

  if (!stays) add('reports', 'مدیر مستقیم همکاران', 'role', reports);
  const mine = records.filter((r) => r.holders(here).includes(id));
  const waiting = mine.filter((r) => !r.own);
  add('requests', 'درخواست منتظر امضا یا اقدام او', 'work', waiting.map((r) => r.label), { stalls: waiting.some((r) => r.holders(gone).length === 0) });
  add('returned', 'درخواست خودش که برای اصلاح برگشته', 'work', mine.filter((r) => r.own).map((r) => r.label), { moves: false });
  add('tasks', 'کار سپرده‌شده به او', 'work', received);
  add('tasksGiven', 'کاری که به دیگران سپرده و باز است', 'work', given);
  const open = <T extends { confidential: boolean }>(list: T[]) => list.filter((m) => !m.confidential).length;
  add('meetingActions', 'اقدام باز صورت‌جلسه', 'work', open(actions));
  add('meetings', 'صورت‌جلسهٔ نهایی‌نشده که دبیر یا رئیسش اوست', 'work', open(draftMeetings));
  add('series', 'جلسهٔ دوره‌ای که دبیر یا رئیسش اوست', 'work', open(series));
  // Only its own people see a confidential meeting, so handing someone's work over never opens one to the successor.
  add('confidential', 'کار باز در جلسه‌های محرمانه', 'work', [...actions, ...draftMeetings, ...series].filter((m) => m.confidential).length, { moves: false });
  add('interviews', 'مصاحبهٔ پیش رو یا بدون نتیجه', 'work', interviewIds.length);
  add('onboarding', 'برنامهٔ جامعه‌پذیری همکار جدید', 'work', plans);
  add('onboardingItems', 'کار جامعه‌پذیری همکار جدید', 'work', planItems.length);
  add('documents', 'سندی که مسئول به‌روز نگه داشتنش اوست', 'work', owned);
  add('guides', 'راهنمایی که مسئول به‌روز نگه داشتنش اوست', 'work', written);
  add('trainings', 'آموزش پیش رو که مدرسش اوست', 'work', courses, { moves: false });

  const [suggested] = manager;
  return { items, suggestedId: suggested?.isActive && suggested.hasAccount ? suggested.id : null };
}

/** The successor, if this viewer may name them for this person. */
export async function loadSuccessor(viewer: SessionUser, person: Employee, successorId: string): Promise<Employee> {
  if (successorId === person.id) throw new HttpError(400, 'جانشین باید کس دیگری باشد.');
  // Roles such as finance approval come with it; nobody but an admin gives those to themselves.
  if (successorId === viewer.id && !isAdmin(viewer)) throw new HttpError(403, 'کارها و نقش‌های همکار را نمی‌توانید به خودتان بسپارید؛ همکار دیگری را انتخاب کنید یا از ادمین پرتال بخواهید.');
  const [to] = await db.select().from(employees).where(eq(employees.id, successorId));
  if (!to?.isActive || !to.hasAccount) throw new HttpError(400, 'جانشین باید همکار فعال با حساب پرتال باشد.');
  return to;
}

const swap = (ids: string[], from: string, to: string) => [...new Set(ids.map((x) => (x === from ? to : x)))];
const swapOne = <T extends string | null>(id: T, from: string, to: string) => (id === from ? to : id);

async function moveRoles(tx: UnitTx, from: string, to: string) {
  // One change of the roles at a time: they are lists read, changed and written back.
  const [row] = await tx.select({ recruitment: settings.recruitment }).from(settings).where(eq(settings.id, 'global')).for('update');
  const org = await loadOrgStructure(tx);
  await saveOrgStructure(
    {
      ...Object.fromEntries(ORG_ROLES.map((r) => [r.key, swap(org[r.key], from, to)])),
      deputies: org.deputies.map((d) => ({ ...d, personId: swapOne(d.personId, from, to) })),
    },
    tx,
  );
  const roles = await loadCaseRoles(tx);
  for (const r of CASE_ROLES) roles[r.key] = swap(roles[r.key], from, to);
  await saveCaseRoles(roles, tx);
  for (const r of await tx.select().from(processRoles).for('update')) {
    if (r.personIds.includes(from)) await tx.update(processRoles).set({ personIds: swap(r.personIds, from, to) }).where(eq(processRoles.id, r.id));
  }
  const stored = row?.recruitment;
  if (stored) {
    const committees = stored.committees && { ...stored.committees };
    for (const { id } of COMMITTEES) {
      const k = committees?.[id];
      if (k) committees[id] = { chairId: swapOne(k.chairId, from, to), secretaryId: swapOne(k.secretaryId, from, to), memberIds: swap(k.memberIds ?? [], from, to) };
    }
    await tx
      .update(settings)
      .set({ recruitment: { ...stored, ...(committees ? { committees } : {}), ...(stored.itPersonId === from ? { itPersonId: to } : {}) } })
      .where(eq(settings.id, 'global'));
  }
}

async function moveTasks(tx: UnitTx, from: Employee, to: Employee) {
  const now = new Date();
  const rows = await tx.select().from(assignedTasks).where(openTasks(assignedTasks.assigneeId, from.id));
  for (const t of rows) {
    const [copy] = await tx.select({ id: assignedTasks.id }).from(assignedTasks).where(and(eq(assignedTasks.groupId, t.groupId), eq(assignedTasks.assigneeId, to.id)));
    // The successor gave the task, or already has their own copy: it goes back to its giver, who hands it to someone else.
    const back = t.assignerId === to.id || Boolean(copy);
    await tx
      .update(assignedTasks)
      .set(back ? { status: 'declined', reply: `${fullName(from)} دیگر در پرتال نیست.`, statusAt: now, updatedAt: now } : { assigneeId: to.id, status: 'new', statusAt: null, updatedAt: now })
      .where(eq(assignedTasks.id, t.id));
  }
  // What they gave the successor stays the successor's to do; nobody else needs its answer.
  const given = await tx
    .update(assignedTasks)
    .set({ assignerId: to.id, updatedAt: now })
    .where(and(openTasks(assignedTasks.assignerId, from.id), ne(assignedTasks.assigneeId, to.id)))
    .returning({ other: assignedTasks.assigneeId });
  return [...rows.map((t) => t.assignerId), ...given.map((t) => t.other)];
}

async function moveMeetings(tx: UnitTx, viewer: SessionUser, from: Employee, to: Employee) {
  const now = new Date();
  const actions = await tx
    .select({ owner: meetingActionOwners })
    .from(meetingActionOwners)
    .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
    .where(and(openActions(from.id), eq(meetings.confidential, false)));
  for (const { owner } of actions) {
    await tx
      .update(meetingActionOwners)
      .set({ responderId: to.id, responderAuto: false, ...(owner.kind === 'person' ? { employeeId: to.id, label: fullName(to) } : {}), updatedAt: now })
      .where(eq(meetingActionOwners.id, owner.id));
  }
  if (actions.length > 0) {
    await tx.insert(meetingActionEvents).values(
      actions.map(({ owner }) => ({ id: newId('me'), ownerId: owner.id, actorId: viewer.id, kind: 'changed', reason: `سپردن کارهای همکار (پاسخ‌گو: ${fullName(from)} ← ${fullName(to)})` })),
    );
  }
  for (const m of await tx.select().from(meetings).where(and(openMeetings(from.id), eq(meetings.confidential, false)))) {
    await tx.update(meetings).set({ secretaryId: swapOne(m.secretaryId, from.id, to.id), chairId: swapOne(m.chairId, from.id, to.id), updatedAt: now }).where(eq(meetings.id, m.id));
  }
  for (const s of await tx.select().from(meetingSeries).where(and(liveSeries(from.id), eq(meetingSeries.confidential, false)))) {
    await tx.update(meetingSeries).set({ secretaryId: swapOne(s.secretaryId, from.id, to.id), chairId: swapOne(s.chairId, from.id, to.id), updatedAt: now }).where(eq(meetingSeries.id, s.id));
  }
}

async function moveRecruitment(tx: UnitTx, from: string, to: string, interviewIds: string[], itemIds: string[]) {
  const now = new Date();
  for (const i of interviewIds.length ? await tx.select().from(interviews).where(inArray(interviews.id, interviewIds)) : []) {
    await tx.update(interviews).set({ interviewerIds: swap(i.interviewerIds, from, to), updatedAt: now }).where(eq(interviews.id, i.id));
  }
  for (const p of await tx.select().from(onboardingPlans).where(openPlans(from))) {
    // Nobody looks after their own first months.
    if (p.employeeId === to) continue;
    await tx
      .update(onboardingPlans)
      .set({ ownerId: swapOne(p.ownerId, from, to), buddyId: swapOne(p.buddyId, from, to), followUpId: swapOne(p.followUpId, from, to), updatedAt: now })
      .where(eq(onboardingPlans.id, p.id));
  }
  if (itemIds.length) await tx.update(onboardingItems).set({ assigneeId: to }).where(inArray(onboardingItems.id, itemIds));
}

/**
 * Hands everything that can move to the successor and applies `leave` (switching the person off) in the same
 * transaction. Returns what is still open in the person's name or has nobody to act on it.
 */
export async function handOver<T>(viewer: SessionUser, person: Employee, to: Employee, leave: (tx: UnitTx) => Promise<T>, stays = staysOn(person)): Promise<{ result: T; left: OpenWorkItem[] }> {
  const before = await openWorkOf(person, stays);
  const recruitment = await loadRecruitmentSettings();
  const here = await engines(person, recruitment, true);
  const wereWaiting = new Set((await waitingRecords(recruitment, here)).filter((r) => !r.own && r.holders(here).includes(person.id)).map((r) => r.key));
  const [seesMeetings, interviewIds, itemIds] = await Promise.all([meetingPeopleIds([to.id]), openInterviews(person.id), openItems(person.id)]);

  // The unit's page has its own history and checks; naming the same head again changes nothing, so a failure below can be tried again.
  for (const [department, head] of await unitHeads()) if (head === person.id) await setUnitHead(viewer, department, to.id);
  const { result, touched } = await db.transaction(async (tx) => {
    await moveRoles(tx, person.id, to.id);
    // The successor's own manager becomes their predecessor's.
    if (!stays && to.directManagerId === person.id) await tx.update(employees).set({ directManagerId: person.directManagerId === to.id ? null : person.directManagerId }).where(eq(employees.id, to.id));
    if (!stays) await tx.update(employees).set({ directManagerId: to.id }).where(and(eq(employees.directManagerId, person.id), ne(employees.id, to.id), eq(employees.isActive, true)));
    const people = await moveTasks(tx, person, to);
    if (seesMeetings.has(to.id)) await moveMeetings(tx, viewer, person, to);
    await moveRecruitment(tx, person.id, to.id, interviewIds, itemIds);
    await tx.update(documents).set({ ownerId: to.id }).where(eq(documents.ownerId, person.id));
    await tx.update(guides).set({ ownerId: to.id }).where(eq(guides.ownerId, person.id));
    return { result: await leave(tx), touched: people };
  });

  const { items: left } = await openWorkOf(person, stays);
  const now = await loadRecruitmentSettings();
  const after = await engines(person, now, false);
  const stuck = (await waitingRecords(now, after)).filter((r) => wereWaiting.has(r.key) && r.holders(after).length === 0);
  // E.g. the successor asked for it themselves and may not sign it.
  if (stuck.length > 0 && !left.some((i) => i.key === 'requests')) {
    left.push({ key: 'requests', label: 'درخواستی که هنوز کسی برای امضایش نیست', kind: 'work', count: stuck.length, examples: stuck.slice(0, EXAMPLES).map((r) => r.label), stalls: true, moves: false });
  }

  const moved = before.items.filter((i) => i.moves);
  if (moved.length > 0) {
    const text = openWorkText(moved, toPersianDigits);
    await audit(viewer, { action: 'update', entity: 'employee', id: person.id, title: fullName(person), detail: `نقش‌ها و کارهای باز به ${fullName(to)} سپرده شد: ${text}` });
    await createNotifications([to.id], { title: `کارهای ${fullName(person)} به شما سپرده شد`, message: text, type: 'system', linkTab: 'dashboard' });
  }
  for (const resource of ['hr', 'employees', 'department_pages'] as const) broadcastChange(resource);
  for (const id of new Set([to.id, ...touched])) signalUser(id, 'tasks');
  signalUser(to.id, 'meetings');
  return { result, left };
}

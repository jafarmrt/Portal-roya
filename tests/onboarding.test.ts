import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { applications, onboardingItems, onboardingPlans, notifications } from '../server/db/schema';
import { processOnboardingReminders } from '../server/routes/onboarding';
import { toJalali } from '../shared/jalali';
import { DEFAULT_TEMPLATE, probationEndOf } from '../shared/onboarding';
import { createEmployee, resetDatabase, setupAdmin, workMorning } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const DESIGN = 'طراحی';
const day = (offset: number) => toJalali(new Date(Date.now() + offset * 86_400_000));

describe('«جذب و استخدام» 3: the onboarding plan', () => {
  let admin: Agent;
  let hr: Person;
  let expert: Person;
  let designHead: Person;
  let ceo: Person;
  let itPerson: Person;
  let buddy: Person;
  let newcomer: Person;
  let outsider: Person;
  let planId: string;
  let applicationId: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    const viewer = (await admin.post('/api/roles').send({ name: 'کارشناس جذب', description: '', permissions: ['recruitment.view'] }).expect(201)).body;
    hr = await createEmployee(admin, { username: 'ob.hr', department: 'd', role: manager.id });
    expert = await createEmployee(admin, { username: 'ob.expert', department: 'd', role: viewer.id });
    designHead = await createEmployee(admin, { username: 'ob.designhead', department: DESIGN });
    ceo = await createEmployee(admin, { username: 'ob.ceo', department: 'd' });
    itPerson = await createEmployee(admin, { username: 'ob.it', department: 'فناوری اطلاعات' });
    buddy = await createEmployee(admin, { username: 'ob.buddy', department: DESIGN });
    newcomer = await createEmployee(admin, { username: 'ob.newcomer', department: DESIGN });
    outsider = await createEmployee(admin, { username: 'ob.outsider', department: 'فروش' });
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designHead.id, about: '' }).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, expert, designHead, ceo, itPerson, buddy, newcomer, outsider].map((p) => p.id) }).expect(200);
    await hr.agent.put('/api/recruitment/settings').send({ deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any', itPersonId: itPerson.id }).expect(200);
    const created = (await designHead.agent.post('/api/recruitment/requests').send({ department: DESIGN, jobTitle: 'طراح ارشد', headcount: 1, jobNotes: '', reason: 'توسعه', proposedGrade: 1 }).expect(201)).body;
    await hr.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve', grade: 1 }).expect(200);
    await ceo.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    const added = (await expert.agent.post(`/api/recruitment/requests/${created.id}/applications`).send({ fullName: 'پریسا امینی', mobile: '09125550000' }).expect(201)).body;
    applicationId = added.application.id;
    // The selection itself is tested elsewhere; here the candidate has passed it.
    await db.update(applications).set({ screening: 'accepted', managerReview: 'approved', stage: 'decision', finalDecision: 'approve' }).where(eq(applications.id, applicationId));
  });
  afterAll(() => pool.end());

  it('keeps the IT person and the template in the settings', async () => {
    const base = { deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any' };
    await hr.agent.put('/api/recruitment/settings').send({ ...base, onboardingTemplate: [{ title: '', phase: 'day1', responsible: 'hr' }] }).expect(400);
    await hr.agent.put('/api/recruitment/settings').send({ ...base, onboardingTemplate: [{ title: 'x', phase: 'W13', responsible: 'hr' }] }).expect(400);
    await hr.agent.put('/api/recruitment/settings').send({ ...base, itPersonId: 'nobody' }).expect(400);
    const { settings } = (await hr.agent.get('/api/recruitment/settings').expect(200)).body;
    expect(settings.itPersonId).toBe(itPerson.id);
    expect(settings.onboardingTemplate).toHaveLength(DEFAULT_TEMPLATE.length);
  });

  it('drafts the plan from the template when the hire is recorded', async () => {
    const start = day(10);
    const hired = (await expert.agent.post(`/api/recruitment/applications/${applicationId}/hire`).send({ startDate: start, probationMonths: 2 }).expect(200)).body;
    planId = hired.onboardingId;
    const [plan] = await db.select().from(onboardingPlans).where(eq(onboardingPlans.id, planId));
    expect(plan).toMatchObject({ status: 'draft', personName: 'پریسا امینی', department: DESIGN, grade: 1, ownerId: designHead.id, followUpId: expert.id, probationEnd: probationEndOf(start, 2) });
    const items = await db.select().from(onboardingItems).where(eq(onboardingItems.planId, planId));
    expect(items).toHaveLength(DEFAULT_TEMPLATE.length);
    expect(items.find((i) => i.title === 'فراهم‌سازی سخت‌افزار')?.assigneeId).toBe(itPerson.id);
    expect(items.find((i) => i.title === 'تشریح شرح وظایف و انتظارات')?.assigneeId).toBe(designHead.id);
    expect(items.find((i) => i.title === 'تعریف اثرانگشت')?.dueDate).toBe(start);
    expect(items.find((i) => i.phase === 'before')?.dueDate).toBe(day(9));
  });

  it('shows the plan to HR, the CEO and the unit’s head, not to others', async () => {
    expect((await designHead.agent.get('/api/recruitment/onboarding').expect(200)).body.plans).toHaveLength(1);
    expect((await ceo.agent.get('/api/recruitment/onboarding').expect(200)).body.plans).toHaveLength(1);
    expect((await outsider.agent.get('/api/recruitment/onboarding').expect(200)).body.plans).toHaveLength(0);
    await outsider.agent.get(`/api/recruitment/onboarding/${planId}`).expect(404);
    // The IT person has items, but the plan is not running yet.
    await itPerson.agent.get(`/api/recruitment/onboarding/${planId}`).expect(404);
    const summary = (await hr.agent.get('/api/recruitment/summary').expect(200)).body;
    expect(summary.onboarding).toBe(true);
    expect(summary.waiting).toBeGreaterThan(0);
  });

  it('lets HR edit the plan, keeps checked documents and items, and sends it to the CEO', async () => {
    const detail = (await expert.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200)).body;
    const items = detail.items.map((i: { id: string; title: string; details: string; phase: string; responsible: string; assigneeId: string }) => ({
      id: i.id,
      title: i.title,
      details: i.details,
      phase: i.phase,
      responsible: i.responsible,
      assigneeId: i.assigneeId,
    }));
    const body = {
      employeeId: newcomer.id,
      startDate: detail.startDate,
      probationMonths: 2,
      ownerId: designHead.id,
      buddyId: buddy.id,
      followUpId: expert.id,
      meetingDate: day(1),
      attendeeIds: [designHead.id, hr.id],
      guests: '',
      documents: { degrees: true, photos: true, unknown: true },
      documentsDue: day(12),
      items: [...items.slice(1), { title: 'آشنایی با نرم‌افزار طراحی', phase: 'W1', responsible: 'buddy', assigneeId: buddy.id }],
    };
    await designHead.agent.put(`/api/recruitment/onboarding/${planId}`).send(body).expect(403);
    await expert.agent.put(`/api/recruitment/onboarding/${planId}`).send({ ...body, items: [{ ...items[0], assigneeId: 'nobody' }] }).expect(400);
    await expert.agent.put(`/api/recruitment/onboarding/${planId}`).send(body).expect(200);
    const after = (await expert.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200)).body;
    expect(after.items).toHaveLength(DEFAULT_TEMPLATE.length);
    expect(after.documents).toEqual({ degrees: true, photos: true });
    expect(after.buddy.id).toBe(buddy.id);
    expect(after.items.some((i: { title: string }) => i.title === 'آشنایی با نرم‌افزار طراحی')).toBe(true);
    await expert.agent.post(`/api/recruitment/onboarding/${planId}/submit`).expect(200);
    await expert.agent.post(`/api/recruitment/onboarding/${planId}/decision`).send({ decision: 'approve' }).expect(403);
    await ceo.agent.post(`/api/recruitment/onboarding/${planId}/decision`).send({ decision: 'return' }).expect(400);
    await ceo.agent.post(`/api/recruitment/onboarding/${planId}/decision`).send({ decision: 'return', comment: 'همراه را عوض کنید' }).expect(200);
    await expert.agent.post(`/api/recruitment/onboarding/${planId}/submit`).expect(200);
    await ceo.agent.post(`/api/recruitment/onboarding/${planId}/decision`).send({ decision: 'approve' }).expect(200);
    const approved = (await ceo.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200)).body;
    expect(approved.status).toBe('active');
    expect(approved.events.map((e: { action: string }) => e.action)).toEqual(['created', 'submitted', 'returned', 'submitted', 'approved']);
    const itBell = await db.select().from(notifications).where(eq(notifications.userId, itPerson.id));
    expect(itBell.some((n) => n.title.includes('کار با شما'))).toBe(true);
  });

  it('counts an item only when its person did it and the colleague confirmed it', async () => {
    const mine = (await itPerson.agent.get('/api/recruitment/onboarding/mine').expect(200)).body;
    expect(mine.plan).toBeNull();
    expect(mine.tasks.length).toBeGreaterThanOrEqual(2);
    const task = mine.tasks[0];
    // The IT person sees only their own items of the plan.
    const limited = (await itPerson.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200)).body;
    expect(limited.items.every((i: { assigneeId: string }) => i.assigneeId === itPerson.id)).toBe(true);
    expect(limited.concerns).toEqual([]);
    expect(limited.events).toEqual([]);
    await newcomer.agent.post(`/api/recruitment/onboarding/${planId}/items/${task.id}/confirm`).expect(409);
    await outsider.agent.post(`/api/recruitment/onboarding/${planId}/items/${task.id}/done`).send({}).expect(404);
    await buddy.agent.post(`/api/recruitment/onboarding/${planId}/items/${task.id}/done`).send({}).expect(403);
    await itPerson.agent.post(`/api/recruitment/onboarding/${planId}/items/${task.id}/done`).send({ note: 'لپ‌تاپ تحویل شد' }).expect(200);
    await itPerson.agent.post(`/api/recruitment/onboarding/${planId}/items/${task.id}/confirm`).expect(403);
    const own = (await newcomer.agent.get('/api/recruitment/onboarding/mine').expect(200)).body;
    expect(own.plan).toMatchObject({ id: planId, toConfirm: 1 });
    expect(own.plan.progress.done).toBe(0);
    await newcomer.agent.post(`/api/recruitment/onboarding/${planId}/items/${task.id}/confirm`).expect(200);
    await newcomer.agent.post(`/api/recruitment/onboarding/${planId}/items/${task.id}/confirm`).expect(409);
    await itPerson.agent.post(`/api/recruitment/onboarding/${planId}/items/${task.id}/done`).send({ undo: true }).expect(409);
    expect((await newcomer.agent.get('/api/recruitment/onboarding/mine').expect(200)).body.plan.progress.done).toBe(1);
  });

  it('takes the colleague’s concern to HR and brings back the answer', async () => {
    await outsider.agent.post(`/api/recruitment/onboarding/${planId}/concerns`).send({ text: 'سلام' }).expect(404);
    await buddy.agent.post(`/api/recruitment/onboarding/${planId}/concerns`).send({ text: 'سلام' }).expect(403);
    await newcomer.agent.post(`/api/recruitment/onboarding/${planId}/concerns`).send({ text: 'هنوز میز ندارم.' }).expect(201);
    const forHr = (await hr.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200)).body;
    expect(forHr.concerns).toHaveLength(1);
    // The unit's head reads the plan but not the colleague's concerns.
    expect((await designHead.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200)).body.concerns).toEqual([]);
    await designHead.agent.post(`/api/recruitment/onboarding/${planId}/concerns/${forHr.concerns[0].id}/answer`).send({ answer: 'باشد' }).expect(403);
    await hr.agent.post(`/api/recruitment/onboarding/${planId}/concerns/${forHr.concerns[0].id}/answer`).send({ answer: 'فردا تحویل می‌شود.' }).expect(200);
    const forNewcomer = (await newcomer.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200)).body;
    expect(forNewcomer.concerns[0]).toMatchObject({ text: 'هنوز میز ندارم.', answer: 'فردا تحویل می‌شود.' });
  });

  it('reminds late items again every few working days, and a week before the probation ends', async () => {
    const morning = await workMorning(1);
    await db.update(onboardingItems).set({ dueDate: day(-3) }).where(eq(onboardingItems.planId, planId));
    const early = new Date(morning);
    early.setHours(6);
    expect(await processOnboardingReminders(early)).toBe(0);
    const first = await processOnboardingReminders(morning);
    expect(first).toBeGreaterThan(0);
    expect(await processOnboardingReminders(morning)).toBe(0);
    expect(await processOnboardingReminders(await workMorning(2))).toBe(0);
    expect(await processOnboardingReminders(await workMorning(3))).toBe(first);
    await db.update(onboardingPlans).set({ probationEnd: day(5) }).where(eq(onboardingPlans.id, planId));
    await processOnboardingReminders(morning);
    const [plan] = await db.select().from(onboardingPlans).where(eq(onboardingPlans.id, planId));
    expect(plan.endReminderAt).not.toBeNull();
    const bell = await db.select().from(notifications).where(eq(notifications.userId, hr.id));
    expect(bell.some((n) => n.title.includes('پایان دورهٔ آزمایشی'))).toBe(true);
  });

  it('makes a renewed plan for a colleague at work, and lets HR finish, cancel and reopen', async () => {
    await designHead.agent.post('/api/recruitment/onboarding').send({ employeeId: buddy.id, startDate: day(0) }).expect(403);
    const { id } = (await hr.agent.post('/api/recruitment/onboarding').send({ employeeId: buddy.id, startDate: day(0) }).expect(201)).body;
    const renewal = (await hr.agent.get(`/api/recruitment/onboarding/${id}`).expect(200)).body;
    expect(renewal.employee.id).toBe(buddy.id);
    expect(renewal.items.every((i: { phase: string }) => i.phase !== 'before')).toBe(true);
    await hr.agent.post(`/api/recruitment/onboarding/${id}/cancel`).send({}).expect(200);
    await hr.agent.post(`/api/recruitment/onboarding/${id}/finish`).send({}).expect(409);
    await hr.agent.post(`/api/recruitment/onboarding/${id}/reopen`).send({}).expect(200);
    await hr.agent.post(`/api/recruitment/onboarding/${planId}/finish`).send({}).expect(200);
    expect((await newcomer.agent.get('/api/recruitment/onboarding/mine').expect(200)).body.plan).toBeNull();
  });
});

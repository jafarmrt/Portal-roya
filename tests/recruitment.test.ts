import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { notifications, recruitmentEvents, staffingRequests } from '../server/db/schema';
import { isDayOff } from '../server/dayWeek';
import { processRecruitmentReminders, workdaysBetween } from '../server/routes/recruitment';
import { toJalali } from '../shared/jalali';
import { orgStructure } from '../shared/hrServices';
import { recruitmentSettings } from '../shared/recruitment';
import { createEmployee, pathFor, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const DESIGN = 'طراحی';

const request = (department: string, extra: Record<string, unknown> = {}) => ({
  department,
  jobTitle: 'کارشناس فروش',
  headcount: 2,
  jobNotes: 'دو سال سابقهٔ فروش',
  reason: 'افزایش حجم سفارش‌ها',
  proposedGrade: 2,
  ...extra,
});

const recruitmentNotifications = (userId: string) =>
  db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'recruitment'))).orderBy(asc(notifications.id));

const historyOf = async (id: string) =>
  (
    await db
      .select()
      .from(recruitmentEvents)
      .where(eq(recruitmentEvents.recordId, id))
      .orderBy(asc(recruitmentEvents.id))
  ).map((e) => `${e.action}${e.step ? `:${e.step}` : ''}`);

describe('the approval chain (shared)', () => {
  const chain = (department: string, personId: string | null = 'p1') =>
    pathFor('staffing', orgStructure({ deputies: [{ id: 'sales', title: 'معاونت فروش', personId, departments: [SALES] }], hrManagerIds: ['h'], ceoIds: ['c'] }), department, {});
  it('passes the deputy only for units under a deputyship with someone in it', () => {
    expect(chain(SALES)).toEqual(['deputy', 'hr', 'final']);
    expect(chain(DESIGN)).toEqual(['hr', 'final']);
    expect(chain(SALES, null)).toEqual(['hr', 'final']);
  });
  it('fills in the defaults: one sales deputyship, «یکی کافی است»', () => {
    expect(recruitmentSettings({})).toMatchObject({ finalRule: 'any', hrApproverIds: [], finalApproverIds: [] });
    expect(recruitmentSettings(null).deputies[0].title).toBe('معاونت فروش');
  });
});

describe('«جذب و استخدام»: the staffing request (F-HR-010)', () => {
  let admin: Agent;
  let salesHead: Person;
  let designHead: Person;
  let deputy: Person;
  let hr: Person;
  let ceo: Person;
  let deputyCeo: Person;
  let expert: Person;
  let colleague: Person;
  let salesRequestId: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    const viewer = (await admin.post('/api/roles').send({ name: 'کارشناس جذب', description: '', permissions: ['recruitment.view'] }).expect(201)).body;
    salesHead = await createEmployee(admin, { username: 'rec.saleshead', department: SALES });
    designHead = await createEmployee(admin, { username: 'rec.designhead', department: DESIGN });
    deputy = await createEmployee(admin, { username: 'rec.deputy', department: SALES });
    hr = await createEmployee(admin, { username: 'rec.hr', department: 'd', role: manager.id });
    ceo = await createEmployee(admin, { username: 'rec.ceo', department: 'd' });
    deputyCeo = await createEmployee(admin, { username: 'rec.deputyceo', department: 'd' });
    expert = await createEmployee(admin, { username: 'rec.expert', department: 'd', role: viewer.id });
    colleague = await createEmployee(admin, { username: 'rec.colleague', department: SALES });
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: salesHead.id, about: '' }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designHead.id, about: '' }).expect(200);
  });
  afterAll(() => pool.end());

  it('starts in preview, and its settings are reachable by its manager before it is shown to them', async () => {
    expect((await salesHead.agent.get('/api/recruitment/summary').expect(200)).body).toEqual({ canSee: false, canManage: false, canCreate: false, waiting: 0, interviews: 0, committees: false, tracker: false, onboarding: false });
    await salesHead.agent.post('/api/recruitment/requests').send(request(SALES)).expect(404);
    expect((await hr.agent.get('/api/recruitment/settings').expect(200)).body.settings.finalRule).toBe('any');
    const everyone = [salesHead, designHead, deputy, hr, ceo, deputyCeo, expert, colleague].map((p) => p.id);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: everyone }).expect(200);
  });

  it('is shown only to managers: a colleague does not see it or any request', async () => {
    expect((await colleague.agent.get('/api/recruitment/summary').expect(200)).body).toMatchObject({ canSee: false, canCreate: false });
    expect((await salesHead.agent.get('/api/recruitment/summary').expect(200)).body).toMatchObject({ canSee: true, canCreate: true, canManage: false });
    expect((await hr.agent.get('/api/recruitment/summary').expect(200)).body).toMatchObject({ canSee: true, canManage: true });
    expect((await expert.agent.get('/api/recruitment/summary').expect(200)).body).toMatchObject({ canSee: true, canCreate: false });
    await colleague.agent.get('/api/recruitment/settings').expect(404);
    // Who approves recruitment does not travel with the public settings.
    expect((await salesHead.agent.get('/api/settings').expect(200)).body).not.toHaveProperty('recruitment');
  });

  it('refuses a request while a step has nobody to approve it', async () => {
    const refused = await salesHead.agent.post('/api/recruitment/requests').send(request(SALES)).expect(400);
    expect(refused.body.error).toContain('مدیر منابع انسانی');
  });

  it('lets only recruitment’s manager change who approves, and keeps each unit under one deputyship', async () => {
    const settings = {
      deputies: [{ id: 'sales', title: 'معاونت فروش', personId: deputy.id, departments: [SALES] }],
      hrApproverIds: [hr.id],
      finalApproverIds: [ceo.id, deputyCeo.id],
      finalRule: 'any',
    };
    await salesHead.agent.put('/api/recruitment/settings').send(settings).expect(403);
    const twice = await hr.agent
      .put('/api/recruitment/settings')
      .send({ ...settings, deputies: [...settings.deputies, { id: 'ops', title: 'معاونت عملیات', personId: null, departments: [SALES] }] })
      .expect(400);
    expect(twice.body.error).toContain('فقط زیر یک معاونت');
    await hr.agent.put('/api/recruitment/settings').send({ ...settings, deputies: [{ ...settings.deputies[0], departments: ['ناموجود'] }] }).expect(400);
    await hr.agent.put('/api/recruitment/settings').send(settings).expect(200);
    expect((await deputy.agent.get('/api/recruitment/summary').expect(200)).body.canSee).toBe(true);
  });

  it('lets a unit head ask staff for their own unit only', async () => {
    await salesHead.agent.post('/api/recruitment/requests').send(request(DESIGN)).expect(403);
    await colleague.agent.post('/api/recruitment/requests').send(request(SALES)).expect(403);
    await salesHead.agent.post('/api/recruitment/requests').send(request(SALES, { reason: '' })).expect(400);
    await salesHead.agent.post('/api/recruitment/requests').send(request(SALES, { headcount: 0 })).expect(400);
    await salesHead.agent.post('/api/recruitment/requests').send(request(SALES, { proposedGrade: 3 })).expect(400);

    const created = (await salesHead.agent.post('/api/recruitment/requests').send(request(SALES)).expect(201)).body;
    salesRequestId = created.id;
    expect(created.number).toBe(`${toJalali(new Date(), 'jYYYY')}/001`);
    expect(created.steps.map((s: { step: string }) => s.step)).toEqual(['deputy', 'hr', 'final']);
    expect(created).toMatchObject({ status: 'pending', currentStep: 'deputy', waitingOnMe: false, formCode: 'F-HR-010', formRevision: '02' });
    expect(created.waitingOn).toEqual([{ id: deputy.id, name: expect.any(String) }]);
    const told = await recruitmentNotifications(deputy.id);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ linkTab: 'recruitment', linkId: salesRequestId });
    expect((await deputy.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBe(1);
  });

  it('shows a request to its unit, its deputy, recruitment and its approvers, and to nobody else', async () => {
    for (const p of [salesHead, deputy, hr, ceo, expert]) {
      await p.agent.get(`/api/recruitment/requests/${salesRequestId}`).expect(200);
      expect((await p.agent.get('/api/recruitment/requests').expect(200)).body.requests.map((r: { id: string }) => r.id)).toContain(salesRequestId);
    }
    for (const p of [designHead, colleague]) {
      await p.agent.get(`/api/recruitment/requests/${salesRequestId}`).expect(404);
      expect((await p.agent.get('/api/recruitment/requests').expect(200)).body.requests).toEqual([]);
    }
  });

  it('takes a decision only from the one the request waits on, and a return or rejection needs a reason', async () => {
    await hr.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'approve' }).expect(403);
    await expert.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'approve' }).expect(403);
    await salesHead.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'approve' }).expect(403);
    await deputy.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'return' }).expect(400);
    await deputy.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'reject', comment: '' }).expect(400);
  });

  it('goes back to the requester for correction, and starts the chain again when sent back', async () => {
    const returned = (await deputy.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'return', comment: 'تعداد را یک نفر کنید' }).expect(200)).body;
    expect(returned).toMatchObject({ status: 'returned', currentStep: null });
    expect((await salesHead.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBe(1);
    const told = await recruitmentNotifications(salesHead.id);
    expect(told.at(-1)?.message).toContain('تعداد را یک نفر کنید');
    // Only the requester (or recruitment's manager) corrects it.
    await deputy.agent.put(`/api/recruitment/requests/${salesRequestId}`).send(request(SALES, { headcount: 1 })).expect(400);
    const detail = (await salesHead.agent.get(`/api/recruitment/requests/${salesRequestId}`).expect(200)).body;
    expect(detail.can).toMatchObject({ edit: true, decide: false, cancel: true });

    const again = (await salesHead.agent.put(`/api/recruitment/requests/${salesRequestId}`).send(request(SALES, { headcount: 1, comment: 'اصلاح شد' })).expect(200)).body;
    expect(again).toMatchObject({ status: 'pending', currentStep: 'deputy', headcount: 1 });
    expect(await historyOf(salesRequestId)).toEqual(['submitted', 'returned:deputy', 'resubmitted']);
  });

  it('lets HR settle the grade, and one of the CEO and deputy CEO is enough by default', async () => {
    await deputy.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'approve', comment: 'موافقم' }).expect(200);
    const atHr = (await hr.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'approve', grade: 1 }).expect(200)).body;
    expect(atHr).toMatchObject({ grade: 1, proposedGrade: 2, currentStep: 'final' });
    expect(atHr.waitingOn.map((p: { id: string }) => p.id).sort()).toEqual([ceo.id, deputyCeo.id].sort());
    const done = (await ceo.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(done).toMatchObject({ status: 'approved', currentStep: null, grade: 1 });
    await deputyCeo.agent.post(`/api/recruitment/requests/${salesRequestId}/decision`).send({ decision: 'approve' }).expect(403);
    expect((await recruitmentNotifications(salesHead.id)).at(-1)?.title).toContain('تأیید شد');
    expect(await historyOf(salesRequestId)).toEqual(['submitted', 'returned:deputy', 'resubmitted', 'approved:deputy', 'approved:hr', 'approved:final']);
  });

  it('can need both the CEO and the deputy CEO, as the settings say', async () => {
    const current = (await hr.agent.get('/api/recruitment/settings').expect(200)).body.settings;
    await hr.agent.put('/api/recruitment/settings').send({ ...current, finalRule: 'all' }).expect(200);
    const created = (await designHead.agent.post('/api/recruitment/requests').send(request(DESIGN, { jobTitle: 'طراح داخلی', proposedGrade: 1 })).expect(201)).body;
    expect(created.number).toBe(`${toJalali(new Date(), 'jYYYY')}/002`);
    expect(created.steps.map((s: { step: string }) => s.step)).toEqual(['hr', 'final']);
    await hr.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    const one = (await ceo.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(one).toMatchObject({ status: 'pending', currentStep: 'final', grade: 1 });
    expect(one.waitingOn.map((p: { id: string }) => p.id)).toEqual([deputyCeo.id]);
    await ceo.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(403);
    const both = (await deputyCeo.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(both.status).toBe('approved');
    await hr.agent.put('/api/recruitment/settings').send({ ...current, finalRule: 'any' }).expect(200);
  });

  it('ends a rejected request for good', async () => {
    const created = (await designHead.agent.post('/api/recruitment/requests').send(request(DESIGN)).expect(201)).body;
    const rejected = (await hr.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'reject', comment: 'بودجه ندارد' }).expect(200)).body;
    expect(rejected.status).toBe('rejected');
    await ceo.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(403);
    await designHead.agent.put(`/api/recruitment/requests/${created.id}`).send(request(DESIGN)).expect(400);
  });

  it('counts the requester’s own step as signed: HR asking for a committee’s post goes straight to the CEO', async () => {
    const created = (await hr.agent.post('/api/recruitment/requests').send(request(DESIGN, { origin: 'committee', proposedGrade: 1 })).expect(201)).body;
    expect(created).toMatchObject({ currentStep: 'final', grade: 1, origin: 'committee' });
    expect(await historyOf(created.id)).toEqual(['submitted', 'auto_approved:hr']);
  });

  it('lets the requester withdraw a request, and only recruitment’s manager close an approved post', async () => {
    const created = (await salesHead.agent.post('/api/recruitment/requests').send(request(SALES)).expect(201)).body;
    await deputy.agent.post(`/api/recruitment/requests/${created.id}/cancel`).send({ comment: 'نه' }).expect(403);
    await salesHead.agent.post(`/api/recruitment/requests/${created.id}/cancel`).send({ comment: '' }).expect(400);
    const cancelled = (await salesHead.agent.post(`/api/recruitment/requests/${created.id}/cancel`).send({ comment: 'نیاز برطرف شد' }).expect(200)).body;
    expect(cancelled.status).toBe('cancelled');
    expect((await deputy.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBe(0);

    await salesHead.agent.post(`/api/recruitment/requests/${salesRequestId}/close`).send({ comment: 'استخدام شد' }).expect(403);
    const closed = (await hr.agent.post(`/api/recruitment/requests/${salesRequestId}/close`).send({ comment: 'استخدام شد' }).expect(200)).body;
    expect(closed.status).toBe('closed');
  });

  it('reminds approvers on a working morning after two working days, once', async () => {
    const created = (await salesHead.agent.post('/api/recruitment/requests').send(request(SALES, { jobTitle: 'انباردار' })).expect(201)).body;
    // A working morning a little ahead, so the test never depends on today being one.
    const morning = new Date();
    morning.setHours(10, 0, 0, 0);
    do morning.setDate(morning.getDate() + 1);
    while (await isDayOff(morning));
    const sent = new Date(morning.getTime() - 10 * 24 * 60 * 60 * 1000);
    await db.update(staffingRequests).set({ stepSince: sent }).where(eq(staffingRequests.id, created.id));
    expect(await workdaysBetween(sent, morning)).toBeGreaterThanOrEqual(2);

    const before = (await recruitmentNotifications(deputy.id)).length;
    const early = new Date(morning);
    early.setHours(7);
    expect(await processRecruitmentReminders(early)).toBe(0);
    expect(await processRecruitmentReminders(morning)).toBe(1);
    expect(await processRecruitmentReminders(morning)).toBe(0);
    const told = await recruitmentNotifications(deputy.id);
    expect(told).toHaveLength(before + 1);
    expect(told.at(-1)?.title).toContain('یادآوری');
  });
});

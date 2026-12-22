import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { committeeMeetings, hiringPlans, interviewResults, interviews, notifications, onboardingItems, onboardingPlans, recruitmentEvents, recruitmentReminders } from '../server/db/schema';
import { isDayOff } from '../server/dayWeek';
import { processWaitingReminders } from '../server/recruitmentReminders';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin, workMorning } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const day = (offset: number) => toJalali(new Date(Date.now() + offset * 86_400_000));

describe('substitutes and reminders in every stage of recruitment', () => {
  let admin: Agent;
  let hr: Person;
  let head: Person;
  let ceo: Person;
  let deputyCeo: Person;
  let chair: Person;
  let sub: Person;
  let specialist: Person;
  let requestId: string;
  let applicationId: string;

  const nameOf = (p: Person) => expect.stringContaining(p.id === ceo.id ? 'si.ceo' : p.id === chair.id ? 'si.chair' : 'si.');
  const waiting = async (who: Person) => (await who.agent.get('/api/recruitment/summary').expect(200)).body;
  const bell = async (who: Person) => (await db.select().from(notifications).where(eq(notifications.userId, who.id))).map((n) => n.title);
  /** `sub` stands in today for these people, and for nobody else. */
  const standIn = async (...away: Person[]) => {
    for (const p of [head, ceo, deputyCeo, chair, hr]) {
      const { delegations } = (await p.agent.get('/api/hr/delegations').expect(200)).body as { delegations: { id: string; mine: boolean }[] };
      for (const d of delegations.filter((x) => x.mine)) await p.agent.delete(`/api/hr/delegations/${d.id}`).expect(200);
    }
    for (const p of away) await p.agent.post('/api/hr/delegations').send({ substituteId: sub.id, from: day(0), to: day(10) }).expect(201);
  };
  const base = () => ({
    deputies: [],
    hrApproverIds: [hr.id],
    finalApproverIds: [ceo.id, deputyCeo.id],
    finalRule: 'any',
    committees: { technical: { chairId: chair.id, secretaryId: hr.id, memberIds: [] }, high: { chairId: chair.id, secretaryId: hr.id, memberIds: [] } },
  });

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    hr = await createEmployee(admin, { username: 'si.hr', department: 'd', role: manager.id });
    head = await createEmployee(admin, { username: 'si.head', department: SALES });
    ceo = await createEmployee(admin, { username: 'si.ceo', department: 'd' });
    deputyCeo = await createEmployee(admin, { username: 'si.deputyceo', department: 'd' });
    chair = await createEmployee(admin, { username: 'si.chair', department: 'd' });
    sub = await createEmployee(admin, { username: 'si.sub', department: 'd' });
    specialist = await createEmployee(admin, { username: 'si.specialist', department: 'd' });
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, head, ceo, deputyCeo, chair, sub, specialist].map((p) => p.id) }).expect(200);
    await hr.agent.put('/api/recruitment/settings').send(base()).expect(200);
    const created = (await head.agent.post('/api/recruitment/requests').send({ department: SALES, jobTitle: 'کارشناس فروش', headcount: 2, jobNotes: '', reason: 'نیاز', proposedGrade: 1 }).expect(201)).body;
    requestId = created.id;
    await hr.agent.post(`/api/recruitment/requests/${requestId}/decision`).send({ decision: 'approve', grade: 1 }).expect(200);
    await ceo.agent.post(`/api/recruitment/requests/${requestId}/decision`).send({ decision: 'approve' }).expect(200);
  });
  afterAll(() => pool.end());

  it('lets a committee chair and the CEO name a substitute in the inbox', async () => {
    for (const p of [chair, ceo]) expect((await p.agent.get('/api/hr/summary').expect(200)).body.approver).toBe(true);
    expect((await sub.agent.get('/api/hr/summary').expect(200)).body.approver).toBe(false);
  });

  it('gives the hiring plan to the chair’s substitute, who reads the post only through it', async () => {
    await sub.agent.get(`/api/recruitment/requests/${requestId}`).expect(404);
    await hr.agent.put(`/api/recruitment/requests/${requestId}/plan`).send({ interviewerIds: [hr.id], technicalEvaluatorId: specialist.id }).expect(200);
    await standIn(chair);
    // Nothing waits on the chair yet, so there is nothing to read.
    await sub.agent.get(`/api/recruitment/requests/${requestId}`).expect(404);
    const sent = (await hr.agent.post(`/api/recruitment/requests/${requestId}/plan/submit`).send({}).expect(200)).body;
    expect(sent.waitingOn).toEqual([{ id: chair.id, name: nameOf(chair) }, { id: sub.id, name: expect.any(String), for: nameOf(chair) }]);
    expect(await bell(sub)).toContain('طرح‌ریزی مسیر جذب منتظر تأیید شما: کارشناس فروش');
    expect(await waiting(sub)).toMatchObject({ canSee: true, waiting: 1, committees: false, tracker: false });
    await sub.agent.get(`/api/recruitment/requests/${requestId}`).expect(200);
    expect((await sub.agent.get(`/api/recruitment/requests/${requestId}/plan`).expect(200)).body.can).toMatchObject({ decide: true, edit: false });
    const row = (await sub.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'approve', comment: 'موافقم' }).expect(200)).body;
    expect(row.status).toBe('final');
    // The next step is the CEO's, not the chair's.
    await sub.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'approve' }).expect(403);
    const { events } = (await hr.agent.get(`/api/recruitment/requests/${requestId}/plan`).expect(200)).body as { events: { action: string; comment: string }[] };
    expect(events.at(-1)).toMatchObject({ action: 'plan_approved', comment: expect.stringMatching(/^به جانشینی از .*: موافقم$/) });
  });

  it('counts a substitute’s signature for the one away, where every final approver must sign', async () => {
    await hr.agent.put('/api/recruitment/settings').send({ ...base(), finalRule: 'all' }).expect(200);
    await standIn(ceo);
    const first = (await sub.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(first).toMatchObject({ status: 'final', stepApprovedBy: [ceo.id] });
    expect(first.waitingOn.map((p: { id: string }) => p.id)).toEqual([deputyCeo.id]);
    // The CEO's part is signed; neither signs it again.
    await ceo.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'approve' }).expect(403);
    // The deputy CEO, standing in for nobody, closes it.
    expect((await deputyCeo.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'approve' }).expect(200)).body.status).toBe('approved');
    await hr.agent.put('/api/recruitment/settings').send(base()).expect(200);
  });

  it('gives the resumes to the unit head’s substitute, without contact details', async () => {
    const add = async (fullName: string, mobile: string) => {
      const id = (await hr.agent.post(`/api/recruitment/requests/${requestId}/applications`).send({ fullName, mobile }).expect(201)).body.application.id as string;
      await hr.agent.post(`/api/recruitment/applications/${id}/screen`).send({ decision: 'accepted', grade: 'B' }).expect(200);
      return id;
    };
    applicationId = await add('متقاضی اول', '09120000001');
    const second = await add('متقاضی دوم', '09120000002');
    await standIn(head);
    await sub.agent.get(`/api/recruitment/applications/${applicationId}`).expect(404);
    await hr.agent.post(`/api/recruitment/requests/${requestId}/send`).expect(200);
    expect(await bell(sub)).toContain('۲ رزومه منتظر نظر شما');
    expect((await waiting(sub)).waiting).toBe(2);
    const { applications } = (await sub.agent.get('/api/recruitment/applications').expect(200)).body as { applications: { waitingOnMe: boolean; candidate: { mobile: string } }[] };
    expect(applications).toHaveLength(2);
    expect(applications.every((a) => a.waitingOnMe && a.candidate.mobile === '')).toBe(true);
    const detail = (await sub.agent.get(`/api/recruitment/applications/${applicationId}`).expect(200)).body;
    expect(detail).toMatchObject({ reviewsInPlaceOf: expect.stringContaining('si.head'), can: { review: true, stage: false } });
    await sub.agent.post(`/api/recruitment/applications/${applicationId}/review`).send({ decision: 'approve' }).expect(200);
    await sub.agent.post(`/api/recruitment/applications/${second}/review`).send({ decision: 'reject', comment: 'نامرتبط' }).expect(200);
    const [event] = await db.select().from(recruitmentEvents).where(eq(recruitmentEvents.action, 'manager_rejected'));
    expect(event).toMatchObject({ actorId: sub.id, comment: expect.stringMatching(/^به جانشینی از .*: نامرتبط$/) });
    // With nothing left waiting, the candidates are closed to the substitute again.
    await sub.agent.get(`/api/recruitment/applications/${applicationId}`).expect(404);
    expect((await waiting(sub)).waiting).toBe(0);
  });

  it('gives the final decision to the CEO’s substitute, the psychologist’s result kept from them', async () => {
    await db.insert(interviews).values([
      { id: 'si-hr', applicationId, kind: 'hr', date: day(0), time: '09:00', durationMinutes: 30, interviewerIds: [hr.id], status: 'done' },
      { id: 'si-psych', applicationId, kind: 'psych', date: day(0), time: '10:00', durationMinutes: 30, interviewerIds: [specialist.id], status: 'done' },
    ]);
    await db.insert(interviewResults).values([
      { id: 'si-r1', interviewId: 'si-hr', interviewerId: hr.id, interviewerName: 'hr', opinion: 'خوب', verdict: 'approve' },
      { id: 'si-r2', interviewId: 'si-psych', interviewerId: specialist.id, interviewerName: 'روانشناس', opinion: 'محرمانه', verdict: null, rating: 'B' },
    ]);
    await standIn(ceo);
    await hr.agent.post(`/api/recruitment/applications/${applicationId}/to-decision`).expect(200);
    const view = (await sub.agent.get(`/api/recruitment/applications/${applicationId}/interviews`).expect(200)).body;
    expect(view.can.decide).toBe(true);
    expect(view.interviews.map((i: { kind: string; hiddenResults: number }) => [i.kind, i.hiddenResults])).toEqual([['hr', 0], ['psych', 1]]);
    expect(JSON.stringify(view)).not.toContain('محرمانه');
    await sub.agent.post(`/api/recruitment/applications/${applicationId}/decide`).send({ decision: 'approve' }).expect(200);
    const after = (await hr.agent.get(`/api/recruitment/applications/${applicationId}/interviews`).expect(200)).body;
    expect(after.decision).toMatchObject({ verdict: 'approve', comment: expect.stringMatching(/^به جانشینی از /) });
  });

  it('gives the committee’s minutes to the chair’s substitute, and only while they wait', async () => {
    await standIn(chair);
    const minutes = { committee: 'technical', date: day(0), requestId: null, attendeeIds: [hr.id], decisions: 'مصوبه' };
    const make = async () => (await hr.agent.post('/api/recruitment/committee-meetings').send(minutes).expect(201)).body.id as string;
    const id = await make();
    const other = await make();
    await sub.agent.post(`/api/recruitment/committee-meetings/${id}/decision`).send({ decision: 'approve' }).expect(404);
    await hr.agent.post(`/api/recruitment/committee-meetings/${id}/submit`).expect(200);
    expect(await waiting(sub)).toMatchObject({ waiting: 1, committees: true });
    const seen = (await sub.agent.get('/api/recruitment/committees').expect(200)).body.meetings;
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id, can: { decide: true, edit: false } });
    const approved = (await sub.agent.post(`/api/recruitment/committee-meetings/${id}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(approved.approvedBy).toMatch(/\(به جانشینی از .*si\.chair.*\)$/);
    await db.delete(committeeMeetings).where(eq(committeeMeetings.id, other));
  });

  it('gives the onboarding plan and the end of the probation to substitutes, never of themselves', async () => {
    const plan = (id: string, employeeId: string | null) => ({
      id,
      employeeId,
      personName: `همکار ${id}`,
      department: SALES,
      jobTitle: 'کارشناس',
      grade: 2 as const,
      startDate: day(-50),
      probationMonths: 2,
      probationEnd: day(5),
      ownerId: head.id,
      followUpId: hr.id,
      status: 'draft' as const,
      formCode: 'F-HR-033',
      formRevision: '01',
    });
    await db.insert(onboardingPlans).values([plan('si-plan', null), plan('si-own', sub.id)]);
    await db.insert(onboardingItems).values(['si-plan', 'si-own'].map((planId) => ({ id: `i-${planId}`, planId, position: 0, title: 'معرفی', phase: 'day1' as const, responsible: 'hr' as const, assigneeId: hr.id, dueDate: day(3) })));
    await standIn(ceo, head);
    await hr.agent.post('/api/recruitment/onboarding/si-plan/submit').expect(200);
    await hr.agent.post('/api/recruitment/onboarding/si-own/submit').expect(200);
    expect(await waiting(sub)).toMatchObject({ waiting: 1, onboarding: true });
    expect((await sub.agent.get('/api/recruitment/onboarding/si-plan').expect(200)).body).toMatchObject({ approvesInPlaceOf: nameOf(ceo), can: { decide: true } });
    await sub.agent.post('/api/recruitment/onboarding/si-own/decision').send({ decision: 'approve' }).expect(403);
    await sub.agent.post('/api/recruitment/onboarding/si-plan/decision').send({ decision: 'approve' }).expect(200);
    await ceo.agent.post('/api/recruitment/onboarding/si-own/decision').send({ decision: 'approve' }).expect(200);
    expect((await hr.agent.get('/api/recruitment/onboarding/si-plan').expect(200)).body.approvedBy.name).toMatch(/به جانشینی از/);

    // The review: the manager's by their substitute; of themselves, never.
    const review = (id: string) => sub.agent.get(`/api/recruitment/onboarding/${id}/review`);
    for (const id of ['si-plan', 'si-own']) await hr.agent.post(`/api/recruitment/onboarding/${id}/review/open`).expect(200);
    await review('si-own').expect(404);
    const mine = (await review('si-plan').expect(200)).body;
    expect(mine.roles).toHaveLength(1);
    expect(mine.roles[0]).toMatchObject({ role: 'manager', canWrite: true, inPlaceOf: expect.stringContaining('si.head') });
    const body = { scores: { technical: 'A' }, recommendation: 'hire' };
    await sub.agent.put('/api/recruitment/onboarding/si-own/review/manager').send(body).expect(404);
    await sub.agent.put('/api/recruitment/onboarding/si-plan/review/manager').send(body).expect(200);
    await hr.agent.put('/api/recruitment/onboarding/si-plan/review/hr').send(body).expect(200);
    await hr.agent.post('/api/recruitment/onboarding/si-plan/review/send').expect(200);
    const deciding = (await review('si-plan').expect(200)).body;
    expect(deciding).toMatchObject({ decidesInPlaceOf: nameOf(ceo), can: { decide: true } });
    expect(deciding.roles.map((r: { role: string }) => r.role)).toEqual(['manager', 'hr']);
    await sub.agent.post('/api/recruitment/onboarding/si-plan/review/decision').send({ outcome: 'hire', contractType: 'temporary' }).expect(200);
    const { decisions } = (await hr.agent.get('/api/recruitment/onboarding/si-plan/review').expect(200)).body;
    expect(decisions[0].decidedByName).toMatch(/به جانشینی از/);
    await db.delete(onboardingPlans);
  });

  it('reminds whoever each stage waits on every few working days, their substitute too', async () => {
    await standIn(chair);
    await db.delete(notifications);
    await db.update(hiringPlans).set({ status: 'chair', stepApprovedBy: [], updatedAt: new Date() });
    const ids: string[] = [];
    for (const [i, mobile] of ['09120000011', '09120000012'].entries()) {
      const id = (await hr.agent.post(`/api/recruitment/requests/${requestId}/applications`).send({ fullName: `رزومه ${i}`, mobile }).expect(201)).body.application.id as string;
      await hr.agent.post(`/api/recruitment/applications/${id}/screen`).send({ decision: 'accepted', grade: 'B' }).expect(200);
      ids.push(id);
    }
    await hr.agent.post(`/api/recruitment/requests/${requestId}/send`).expect(200);
    await db.insert(interviews).values({ id: 'si-due', applicationId: ids[0], kind: 'technical', date: day(0), time: '09:00', durationMinutes: 30, interviewerIds: [specialist.id, chair.id], status: 'scheduled' });
    await db.insert(interviewResults).values({ id: 'si-r3', interviewId: 'si-due', interviewerId: chair.id, interviewerName: 'chair', opinion: 'خوب', rating: 'A', verdict: null });
    await db.delete(notifications);

    const early = await workMorning(2);
    early.setHours(6);
    expect(await processWaitingReminders(early)).toBe(0);
    // The first day off after today, whatever it is, reminds nobody.
    const off = new Date(early);
    off.setHours(10);
    while (!(await isDayOff(off))) off.setDate(off.getDate() + 1);
    expect(await processWaitingReminders(off)).toBe(0);
    expect(await processWaitingReminders(await workMorning(1))).toBe(0);
    expect(await processWaitingReminders(await workMorning(2))).toBe(3);
    expect(await processWaitingReminders(await workMorning(2))).toBe(0);
    const plan = 'یادآوری: طرح‌ریزی مسیر جذب منتظر تأیید شما است';
    expect(await bell(chair)).toEqual([plan]);
    expect(await bell(sub)).toEqual([plan]);
    // The two resumes of the post are one reminder, and the interviewer's is theirs alone.
    const [resumes] = await db.select().from(notifications).where(eq(notifications.userId, head.id));
    expect(resumes).toMatchObject({ title: 'یادآوری: رزومه‌ها منتظر نظر شما است', message: expect.stringMatching(/^۲ رزومه .* ۲ روز کاری/), linkId: requestId });
    expect(await bell(specialist)).toEqual(['یادآوری: نتیجهٔ مصاحبه منتظر شما است']);
    expect(await processWaitingReminders(await workMorning(3))).toBe(0);
    expect(await processWaitingReminders(await workMorning(4))).toBe(3);
  });

  it('follows the number of days in the settings, zero being none, and forgets what no longer waits', async () => {
    await hr.agent.put('/api/recruitment/settings').send({ ...base(), remindAfterDays: 31 }).expect(400);
    expect((await hr.agent.put('/api/recruitment/settings').send({ ...base(), remindAfterDays: 0 }).expect(200)).body.settings.remindAfterDays).toBe(0);
    expect(await processWaitingReminders(await workMorning(8))).toBe(0);
    // Saving without the number keeps it.
    expect((await hr.agent.put('/api/recruitment/settings').send(base()).expect(200)).body.settings.remindAfterDays).toBe(0);
    await hr.agent.put('/api/recruitment/settings').send({ ...base(), remindAfterDays: 4 }).expect(200);
    expect(await processWaitingReminders(await workMorning(7))).toBe(0);
    await db.update(hiringPlans).set({ status: 'approved' });
    expect(await processWaitingReminders(await workMorning(8))).toBe(2);
    expect((await db.select().from(recruitmentReminders)).map((r) => r.key).sort()).toEqual(['interview:si-due', `review:${requestId}`]);
  });
});

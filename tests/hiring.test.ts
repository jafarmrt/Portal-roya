import { eq } from 'drizzle-orm';
import fs from 'fs';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { db, pool } from '../server/db/index';
import { applications, candidateFiles, candidates, interviewResults, recruitmentAccessLog } from '../server/db/schema';
import { purgeExpiredCandidates } from '../server/recruitmentRetention';
import { PURGED_NAME } from '../shared/hiring';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const OTHER = 'تولید';
const day = (offset: number) => toJalali(new Date(Date.now() + offset * 86_400_000));

const committees = (p: { chair: string; secretary: string; members: string[]; highChair: string }) => ({
  technical: { chairId: p.chair, secretaryId: p.secretary, memberIds: p.members },
  high: { chairId: p.highChair, secretaryId: p.secretary, memberIds: [] },
});

describe('«جذب و استخدام» 2.3: the hiring plan, the committees, the tracker and the retention', () => {
  let admin: Agent;
  let hr: Person;
  let expert: Person;
  let salesHead: Person;
  let otherHead: Person;
  let ceo: Person;
  let chair: Person;
  let member: Person;
  let colleague: Person;
  let requestId: string;
  let otherRequestId: string;
  let gradeTwoId: string;
  let decidingId: string;
  let secondId: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    const viewer = (await admin.post('/api/roles').send({ name: 'کارشناس جذب', description: '', permissions: ['recruitment.view'] }).expect(201)).body;
    hr = await createEmployee(admin, { username: 'hp.hr', department: 'd', role: manager.id });
    expert = await createEmployee(admin, { username: 'hp.expert', department: 'd', role: viewer.id });
    salesHead = await createEmployee(admin, { username: 'hp.saleshead', department: SALES });
    otherHead = await createEmployee(admin, { username: 'hp.otherhead', department: OTHER });
    ceo = await createEmployee(admin, { username: 'hp.ceo', department: 'd' });
    chair = await createEmployee(admin, { username: 'hp.chair', department: 'd' });
    member = await createEmployee(admin, { username: 'hp.member', department: OTHER });
    colleague = await createEmployee(admin, { username: 'hp.colleague', department: SALES });
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: salesHead.id, about: '' }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(OTHER)}`).send({ headId: otherHead.id, about: '' }).expect(200);
    await admin
      .put('/api/settings/pilot')
      .send({ roles: [], userIds: [hr, expert, salesHead, otherHead, ceo, chair, member, colleague].map((p) => p.id) })
      .expect(200);
    await hr.agent.put('/api/recruitment/settings').send({ deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any' }).expect(200);

    const request = async (head: Person, department: string, proposedGrade: 1 | 2, jobTitle: string) => {
      const created = (await head.agent.post('/api/recruitment/requests').send({ department, jobTitle, headcount: 2, jobNotes: '', reason: 'نیاز', proposedGrade }).expect(201)).body;
      await hr.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve', grade: proposedGrade }).expect(200);
      await ceo.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
      return created.id as string;
    };
    requestId = await request(salesHead, SALES, 1, 'کارشناس فروش');
    otherRequestId = await request(otherHead, OTHER, 1, 'حسابدار');
    gradeTwoId = await request(salesHead, SALES, 2, 'انباردار');
  });
  afterAll(() => pool.end());

  it('keeps the committees in the recruitment settings, with colleagues who can sign in', async () => {
    const base = { deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any' };
    await hr.agent
      .put('/api/recruitment/settings')
      .send({ ...base, committees: committees({ chair: 'nobody', secretary: hr.id, members: [], highChair: ceo.id }) })
      .expect(400);
    await hr.agent.put('/api/recruitment/settings').send({ ...base, retentionYears: 20 }).expect(400);
    const saved = (
      await hr.agent
        .put('/api/recruitment/settings')
        .send({ ...base, committees: committees({ chair: chair.id, secretary: hr.id, members: [member.id], highChair: ceo.id }), retentionYears: 5 })
        .expect(200)
    ).body.settings;
    expect(saved.committees.technical).toEqual({ chairId: chair.id, secretaryId: hr.id, memberIds: [member.id] });
    // Saving without the committees keeps them.
    const again = (await hr.agent.put('/api/recruitment/settings').send(base).expect(200)).body.settings;
    expect(again.committees.technical.chairId).toBe(chair.id);
    // A committee member reads every post (the technical committee plans them), without contacts.
    expect((await member.agent.get('/api/recruitment/summary').expect(200)).body.canSee).toBe(true);
    await member.agent.get(`/api/recruitment/requests/${requestId}`).expect(200);
  });

  it('lets HR write the plan of a grade-1 post only, and sends it to the chair and then the CEO', async () => {
    const plan = {
      salaryRange: '۳۰ تا ۴۰ میلیون',
      workplace: 'دفتر مرکزی',
      jobStandard: 'exists',
      callMethods: ['جابینجا'],
      resumeChannels: ['email', 'portal'],
      requirements: 'آشنایی با CRM',
      criteria: { field: { value: 'مدیریت بازرگانی', weight: 'B' }, experience: { value: 'دو سال', weight: 'A' } },
      interviewerIds: [salesHead.id],
      decider: 'committee',
      probationMonths: 2,
      onboardingOwnerId: salesHead.id,
      technicalEvaluatorId: salesHead.id,
    };
    await hr.agent.put(`/api/recruitment/requests/${gradeTwoId}/plan`).send(plan).expect(409);
    await salesHead.agent.put(`/api/recruitment/requests/${requestId}/plan`).send(plan).expect(403);
    await hr.agent.put(`/api/recruitment/requests/${requestId}/plan`).send({ ...plan, interviewerIds: ['nobody'] }).expect(400);
    await hr.agent.put(`/api/recruitment/requests/${requestId}/plan`).send({ ...plan, probationMonths: 5 }).expect(400);
    const saved = (await hr.agent.put(`/api/recruitment/requests/${requestId}/plan`).send(plan).expect(200)).body;
    expect(saved).toMatchObject({ status: 'draft', formCode: 'F-HR-011' });
    expect(saved.data.criteria.field).toEqual({ value: 'مدیریت بازرگانی', weight: 'B' });
    expect(saved.data.criteria.age).toEqual({ value: '', weight: '' });

    const sent = (await hr.agent.post(`/api/recruitment/requests/${requestId}/plan/submit`).send({}).expect(200)).body;
    expect(sent.status).toBe('chair');
    await hr.agent.put(`/api/recruitment/requests/${requestId}/plan`).send(plan).expect(409);
    expect((await chair.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBe(1);
    await ceo.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'approve' }).expect(403);
    await chair.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'return' }).expect(400);
    const returned = (await chair.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'return', comment: 'محدودهٔ حقوق را دقیق کنید' }).expect(200)).body;
    expect(returned.status).toBe('returned');
    await hr.agent.put(`/api/recruitment/requests/${requestId}/plan`).send({ ...plan, salaryRange: '۳۵ میلیون' }).expect(200);
    await hr.agent.post(`/api/recruitment/requests/${requestId}/plan/submit`).send({}).expect(200);
    expect((await chair.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'approve' }).expect(200)).body.status).toBe('final');
    const approved = (await ceo.agent.post(`/api/recruitment/requests/${requestId}/plan/decision`).send({ decision: 'approve', comment: 'موافقم' }).expect(200)).body;
    expect(approved.status).toBe('approved');

    const view = (await salesHead.agent.get(`/api/recruitment/requests/${requestId}/plan`).expect(200)).body;
    expect(view.plan.data.salaryRange).toBe('۳۵ میلیون');
    expect(view.can).toMatchObject({ edit: false, decide: false, reopen: false });
    expect((view.events as { action: string }[]).map((e) => e.action)).toEqual(['plan_submitted', 'plan_returned', 'plan_submitted', 'plan_approved', 'plan_approved']);
    expect((await colleague.agent.get(`/api/recruitment/requests/${requestId}/plan`)).status).toBe(404);
  });

  it('signs the steps of whoever sends the plan and also approves it', async () => {
    // HR's manager chairs nothing here; the chair sending a plan signs the chair's step at once.
    await hr.agent
      .put('/api/recruitment/settings')
      .send({ deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any', committees: committees({ chair: hr.id, secretary: hr.id, members: [], highChair: ceo.id }) })
      .expect(200);
    await hr.agent.put(`/api/recruitment/requests/${otherRequestId}/plan`).send({ interviewerIds: [otherHead.id] }).expect(200);
    const sent = (await hr.agent.post(`/api/recruitment/requests/${otherRequestId}/plan/submit`).send({}).expect(200)).body;
    expect(sent.status).toBe('final');
    await hr.agent
      .put('/api/recruitment/settings')
      .send({ deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any', committees: committees({ chair: chair.id, secretary: hr.id, members: [member.id], highChair: ceo.id }) })
      .expect(200);
  });

  it('offers the plan’s interviewers and probation when interviews are set', async () => {
    const add = async (fullName: string, mobile: string) =>
      (await expert.agent.post(`/api/recruitment/requests/${requestId}/applications`).send({ fullName, mobile, source: 'جابینجا' }).expect(201)).body.application.id as string;
    decidingId = await add('سارا کریمی', '09121230001');
    secondId = await add('امید رحیمی', '09121230002');
    for (const id of [decidingId, secondId]) {
      await expert.agent.post(`/api/recruitment/applications/${id}/screen`).send({ decision: 'accepted', grade: 'B' }).expect(200);
    }
    await expert.agent.post(`/api/recruitment/requests/${requestId}/send`).expect(200);
    for (const id of [decidingId, secondId]) {
      await salesHead.agent.post(`/api/recruitment/applications/${id}/review`).send({ decision: 'approve' }).expect(200);
      const view = (await expert.agent.get(`/api/recruitment/applications/${id}/interviews`).expect(200)).body;
      expect(view.plan).toMatchObject({ interviewerIds: [salesHead.id], probationMonths: 2, decider: 'committee' });
      const interview = (await expert.agent.post(`/api/recruitment/applications/${id}/interviews`).send({ kind: 'hr', date: day(0), time: '09:00', interviewerIds: [hr.id] }).expect(201)).body.id;
      await hr.agent.post(`/api/recruitment/interviews/${interview}/result`).send({ opinion: 'خوب', verdict: 'approve' }).expect(200);
      await expert.agent.post(`/api/recruitment/applications/${id}/to-decision`).expect(200);
    }
    // The unit head interviews nobody's psychology; their view has no plan defaults.
    expect((await salesHead.agent.get(`/api/recruitment/applications/${decidingId}/interviews`).expect(200)).body.plan).toBeNull();
  });

  it('takes the high committee’s opinion as the final decision where the plan says so', async () => {
    const minutes = {
      committee: 'high',
      date: day(0),
      requestId,
      attendeeIds: [ceo.id, hr.id],
      guests: 'مشاور بیرونی',
      agenda: 'تصمیم نهایی کارشناس فروش',
      decisions: 'یک نفر تأیید شد',
      candidateDecisions: [
        { applicationId: decidingId, verdict: 'approve', comment: '' },
        { applicationId: secondId, verdict: 'reject', comment: '' },
      ],
    };
    await colleague.agent.post('/api/recruitment/committee-meetings').send(minutes).expect(403);
    await hr.agent.post('/api/recruitment/committee-meetings').send(minutes).expect(400);
    minutes.candidateDecisions[1].comment = 'تجربهٔ کم';
    await hr.agent.post('/api/recruitment/committee-meetings').send({ ...minutes, requestId: null }).expect(400);
    const created = (await hr.agent.post('/api/recruitment/committee-meetings').send(minutes).expect(201)).body;
    expect(created).toMatchObject({ status: 'draft', can: { edit: true, submit: true, decide: false } });
    expect(created.candidateDecisions[0].candidateName).toBe('سارا کریمی');
    const sent = (await hr.agent.post(`/api/recruitment/committee-meetings/${created.id}/submit`).expect(200)).body;
    expect(sent.status).toBe('pending');
    expect((await ceo.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBeGreaterThanOrEqual(1);
    await hr.agent.put(`/api/recruitment/committee-meetings/${created.id}`).send(minutes).expect(403);
    // The technical committee's chair does not read the high committee's minutes, let alone approve them.
    await chair.agent.post(`/api/recruitment/committee-meetings/${created.id}/decision`).send({ decision: 'approve' }).expect(404);
    await hr.agent.post(`/api/recruitment/committee-meetings/${created.id}/decision`).send({ decision: 'approve' }).expect(403);
    const approved = (await ceo.agent.post(`/api/recruitment/committee-meetings/${created.id}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(approved).toMatchObject({ status: 'approved', approvedBy: expect.stringContaining('hp.ceo') });
    await hr.agent.delete(`/api/recruitment/committee-meetings/${created.id}`).expect(403);

    const [first] = await db.select().from(applications).where(eq(applications.id, decidingId));
    const [second] = await db.select().from(applications).where(eq(applications.id, secondId));
    expect(first).toMatchObject({ finalDecision: 'approve', status: 'active', decidedById: ceo.id });
    expect(second).toMatchObject({ finalDecision: 'reject', status: 'rejected', rejectReason: 'تجربهٔ کم' });

    const list = (await member.agent.get('/api/recruitment/committees').expect(200)).body;
    expect(list.meetings).toHaveLength(0);
    expect((await ceo.agent.get('/api/recruitment/committees').expect(200)).body.meetings).toHaveLength(1);
    expect(list.committees.find((c: { id: string }) => c.id === 'technical')).toMatchObject({ canWrite: true, chair: { id: chair.id } });
    expect((await colleague.agent.get('/api/recruitment/committees').expect(200)).body.meetings).toHaveLength(0);
  });

  it('builds the F-HR-024 tracker from the data, a unit head seeing their own units', async () => {
    await expert.agent.post(`/api/recruitment/applications/${decidingId}/hire`).send({ startDate: day(5), probationMonths: 2 }).expect(200);
    const all = (await hr.agent.get('/api/recruitment/tracker').expect(200)).body;
    expect(all.rows).toHaveLength(3);
    const row = all.rows.find((r: { id: string }) => r.id === requestId);
    expect(row).toMatchObject({
      received: 2,
      sentToManager: 2,
      contacted: 2,
      firstInterview: 2,
      secondInterview: 2,
      hired: 1,
      sources: [{ name: 'جابینجا', count: 2 }],
      hireDates: [day(5)],
    });
    expect(row.interviewers).toHaveLength(1);
    expect(all.totals).toMatchObject({ received: 2, hired: 1 });
    const own = (await salesHead.agent.get('/api/recruitment/tracker').expect(200)).body;
    expect(own.rows.map((r: { department: string }) => r.department)).toEqual([SALES, SALES]);
    expect((await colleague.agent.get('/api/recruitment/tracker').expect(200)).body.rows).toHaveLength(0);
  });

  it('removes a candidate’s details five years after their last application closed, keeping the hired', async () => {
    const [rejected] = await db.select().from(applications).where(eq(applications.id, secondId));
    const file = `purge-test-${Date.now()}.pdf`;
    fs.writeFileSync(path.join(config.privateDir, file), '%PDF-1.4');
    await db.insert(candidateFiles).values({ id: `cf-${file}`, candidateId: rejected.candidateId, name: 'cv.pdf', mimeType: 'application/pdf', size: 8, storedName: file });
    await db.insert(recruitmentAccessLog).values({ actorName: 'x', candidateId: rejected.candidateId, candidateName: 'امید رحیمی', action: 'view' });

    expect(await purgeExpiredCandidates(new Date(Date.now() + 4 * 365 * 86_400_000))).toBe(0);
    expect(await purgeExpiredCandidates(new Date(Date.now() + 6 * 365 * 86_400_000))).toBe(1);
    const [gone] = await db.select().from(candidates).where(eq(candidates.id, rejected.candidateId));
    expect(gone).toMatchObject({ fullName: PURGED_NAME, mobile: '', email: '' });
    expect(gone.purgedAt).not.toBeNull();
    expect(await db.select().from(candidateFiles).where(eq(candidateFiles.candidateId, rejected.candidateId))).toHaveLength(0);
    expect(fs.existsSync(path.join(config.privateDir, file))).toBe(false);
    const log = await db.select().from(recruitmentAccessLog).where(eq(recruitmentAccessLog.candidateId, rejected.candidateId));
    expect(log.every((l) => l.candidateName === PURGED_NAME)).toBe(true);
    const results = await db.select({ opinion: interviewResults.opinion }).from(interviewResults);
    expect(results.some((r) => r.opinion === '')).toBe(true);
    // What the audit needs stays.
    const [kept] = await db.select().from(applications).where(eq(applications.id, secondId));
    expect(kept).toMatchObject({ rejectReason: 'تجربهٔ کم', resumeGrade: 'B' });
    // The hired candidate is kept.
    const [hired] = await db.select().from(applications).where(eq(applications.id, decidingId));
    const [person] = await db.select().from(candidates).where(eq(candidates.id, hired.candidateId));
    expect(person.fullName).toBe('سارا کریمی');
  });
});

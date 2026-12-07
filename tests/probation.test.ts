import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { notifications, onboardingPlans, probationDecisions } from '../server/db/schema';
import { processOnboardingReminders } from '../server/routes/onboarding';
import { toJalali } from '../shared/jalali';
import { probationEndOf } from '../shared/onboarding';
import { extensionRoom } from '../shared/probation';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const DESIGN = 'طراحی';
const day = (offset: number) => toJalali(new Date(Date.now() + offset * 86_400_000));
const morning = () => {
  const now = new Date();
  now.setHours(10, 0, 0, 0);
  return now;
};
const scores = { technical: 'A', discipline: 'B', teamwork: 'B' };

describe('«جذب و استخدام» 4: the probation review (F-HR-005) and the CEO’s decision', () => {
  let admin: Agent;
  let hr: Person;
  let expert: Person;
  let designHead: Person;
  let deputy: Person;
  let ceo: Person;
  let newcomer: Person;
  let outsider: Person;
  const planId = 'plan-probation-test';
  const start = day(-50);

  const review = (who: Person) => who.agent.get(`/api/recruitment/onboarding/${planId}/review`);
  const bell = async (who: Person) => (await db.select().from(notifications).where(eq(notifications.userId, who.id))).map((n) => n.title);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    const viewer = (await admin.post('/api/roles').send({ name: 'کارشناس جذب', description: '', permissions: ['recruitment.view'] }).expect(201)).body;
    hr = await createEmployee(admin, { username: 'pr.hr', department: 'd', role: manager.id });
    expert = await createEmployee(admin, { username: 'pr.expert', department: 'd', role: viewer.id });
    designHead = await createEmployee(admin, { username: 'pr.designhead', department: DESIGN });
    deputy = await createEmployee(admin, { username: 'pr.deputy', department: 'd' });
    ceo = await createEmployee(admin, { username: 'pr.ceo', department: 'd' });
    newcomer = await createEmployee(admin, { username: 'pr.newcomer', department: DESIGN });
    outsider = await createEmployee(admin, { username: 'pr.outsider', department: 'فروش' });
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designHead.id, about: '' }).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, expert, designHead, deputy, ceo, newcomer, outsider].map((p) => p.id) }).expect(200);
    await hr.agent
      .put('/api/recruitment/settings')
      .send({ deputies: [{ id: 'design', title: 'معاونت طراحی', personId: deputy.id, departments: [DESIGN] }], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any' })
      .expect(200);
    await db.insert(onboardingPlans).values({
      id: planId,
      employeeId: newcomer.id,
      personName: 'نیما کاظمی',
      department: DESIGN,
      jobTitle: 'طراح',
      grade: 2,
      startDate: start,
      probationMonths: 2,
      probationEnd: day(5),
      ownerId: designHead.id,
      followUpId: expert.id,
      status: 'active',
      formCode: 'F-HR-033',
      formRevision: '01',
    });
  });
  afterAll(() => pool.end());

  it('never lets the probation pass three months in all', () => {
    expect(extensionRoom(1, 0)).toBe(2);
    expect(extensionRoom(2, 1)).toBe(0);
    expect(extensionRoom(3, 0)).toBe(0);
  });

  it('opens on its own a week before the probation ends, and tells the reviewers', async () => {
    expect((await review(hr).expect(200)).body).toMatchObject({ status: 'none', can: { open: true } });
    await review(designHead).expect(404);
    const early = morning();
    early.setHours(7);
    await processOnboardingReminders(early);
    expect((await review(hr).expect(200)).body.status).toBe('none');
    await processOnboardingReminders(morning());
    await processOnboardingReminders(morning());
    const opened = (await review(hr).expect(200)).body;
    expect(opened.status).toBe('open');
    expect(opened.roles.map((r: { role: string }) => r.role)).toEqual(['manager', 'deputy', 'hr']);
    expect(opened.missing).toEqual(['manager', 'hr']);
    for (const who of [designHead, deputy, hr]) expect((await bell(who)).filter((t) => t.startsWith('ارزیابی پایان دورهٔ آزمایشی'))).toHaveLength(1);
    await hr.agent.post(`/api/recruitment/onboarding/${planId}/review/open`).expect(409);
  });

  it('shows each reviewer their own part only, and never the colleague', async () => {
    const mine = (await review(deputy).expect(200)).body;
    expect(mine.roles.map((r: { role: string }) => r.role)).toEqual(['deputy']);
    expect(mine.decisions).toEqual([]);
    await review(newcomer).expect(404);
    await review(outsider).expect(404);
    // The unit's deputy reads the plan too, and the review waits on them.
    expect((await deputy.agent.get('/api/recruitment/onboarding').expect(200)).body.plans).toHaveLength(1);
    await deputy.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200);
    const summary = (await deputy.agent.get('/api/recruitment/summary').expect(200)).body;
    expect(summary).toMatchObject({ onboarding: true, waiting: 1 });
  });

  it('takes each role’s review from its reviewer, and HR sends it once the manager and HR have written', async () => {
    const body = { scores, recommendation: 'hire', comment: 'خوب کار می‌کند' };
    await outsider.agent.put(`/api/recruitment/onboarding/${planId}/review/manager`).send(body).expect(404);
    await deputy.agent.put(`/api/recruitment/onboarding/${planId}/review/manager`).send(body).expect(403);
    await designHead.agent.put(`/api/recruitment/onboarding/${planId}/review/manager`).send({ ...body, scores: {} }).expect(400);
    await designHead.agent.put(`/api/recruitment/onboarding/${planId}/review/manager`).send({ ...body, recommendation: 'maybe' }).expect(400);
    await designHead.agent.put(`/api/recruitment/onboarding/${planId}/review/manager`).send({ ...body, recommendation: 'extend' }).expect(200);
    await designHead.agent.put(`/api/recruitment/onboarding/${planId}/review/manager`).send(body).expect(200);
    const sent = await expert.agent.post(`/api/recruitment/onboarding/${planId}/review/send`).expect(409);
    expect(sent.body.error).toContain('مدیر اداری و منابع انسانی');
    await hr.agent.put(`/api/recruitment/onboarding/${planId}/review/hr`).send(body).expect(200);
    await designHead.agent.post(`/api/recruitment/onboarding/${planId}/review/send`).expect(403);
    await expert.agent.post(`/api/recruitment/onboarding/${planId}/review/send`).expect(200);
    const atCeo = (await review(ceo).expect(200)).body;
    expect(atCeo).toMatchObject({ status: 'ceo', can: { decide: true } });
    expect(atCeo.roles.find((r: { role: string }) => r.role === 'manager').review).toMatchObject({ recommendation: 'hire', scores });
    expect(await bell(ceo)).toContain('تصمیم پایان دورهٔ آزمایشی نیما کاظمی');
    await designHead.agent.put(`/api/recruitment/onboarding/${planId}/review/manager`).send(body).expect(409);
    expect((await ceo.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBe(1);
  });

  it('extends the probation only within three months, and starts a new round', async () => {
    await hr.agent.post(`/api/recruitment/onboarding/${planId}/review/decision`).send({ outcome: 'hire', contractType: 'official' }).expect(403);
    const tooLong = await ceo.agent.post(`/api/recruitment/onboarding/${planId}/review/decision`).send({ outcome: 'extend', extendMonths: 2 }).expect(400);
    expect(tooLong.body.error).toContain('سه ماه');
    await ceo.agent.post(`/api/recruitment/onboarding/${planId}/review/decision`).send({ outcome: 'extend', extendMonths: 1, comment: 'یک ماه دیگر' }).expect(200);
    const [plan] = await db.select().from(onboardingPlans).where(eq(onboardingPlans.id, planId));
    expect(plan).toMatchObject({ reviewStatus: 'none', reviewRound: 2, extendedMonths: 1, probationEnd: probationEndOf(start, 3), endReminderAt: null, status: 'active' });
    expect(await bell(expert)).toContain('پایان دورهٔ آزمایشی نیما کاظمی: تصمیم مدیرعامل');
    // The new round's review opens a week before the new end.
    await db.update(onboardingPlans).set({ probationEnd: day(3) }).where(eq(onboardingPlans.id, planId));
    await processOnboardingReminders(morning());
    const round2 = (await review(hr).expect(200)).body;
    expect(round2).toMatchObject({ status: 'open', round: 2, extensionRoom: 0 });
    expect(round2.roles.every((r: { review: unknown }) => r.review === null)).toBe(true);
    expect(round2.decisions).toHaveLength(1);
  });

  it('hires (or ends) for good: the plan closes, and no extension is left', async () => {
    const body = { scores, recommendation: 'hire' };
    await designHead.agent.put(`/api/recruitment/onboarding/${planId}/review/manager`).send(body).expect(200);
    await hr.agent.put(`/api/recruitment/onboarding/${planId}/review/hr`).send(body).expect(200);
    await hr.agent.post(`/api/recruitment/onboarding/${planId}/review/send`).expect(200);
    // HR takes it back once, and sends it again.
    await hr.agent.post(`/api/recruitment/onboarding/${planId}/review/reopen`).expect(200);
    await hr.agent.post(`/api/recruitment/onboarding/${planId}/review/send`).expect(200);
    const decide = (b: object) => ceo.agent.post(`/api/recruitment/onboarding/${planId}/review/decision`).send(b);
    expect((await decide({ outcome: 'extend', extendMonths: 1 }).expect(400)).body.error).toContain('سقف');
    await decide({ outcome: 'end' }).expect(400);
    await decide({ outcome: 'hire' }).expect(400);
    await decide({ outcome: 'hire', contractType: 'temporary', contractMonths: 12 }).expect(200);
    await decide({ outcome: 'hire', contractType: 'official' }).expect(409);
    const [plan] = await db.select().from(onboardingPlans).where(eq(onboardingPlans.id, planId));
    expect(plan).toMatchObject({ reviewStatus: 'decided', status: 'done' });
    const decisions = await db.select().from(probationDecisions).where(and(eq(probationDecisions.planId, planId), eq(probationDecisions.round, 2)));
    expect(decisions[0]).toMatchObject({ outcome: 'hire', contractType: 'temporary', contractMonths: 12, decidedByName: expect.any(String) });
    const detail = (await hr.agent.get(`/api/recruitment/onboarding/${planId}`).expect(200)).body;
    expect(detail.review).toEqual({ status: 'decided', round: 2 });
    expect(detail.events.map((e: { action: string }) => e.action).filter((a: string) => a.startsWith('review_'))).toEqual([
      'review_opened',
      'review_written',
      'review_written',
      'review_written',
      'review_sent',
      'review_decided',
      'review_opened',
      'review_written',
      'review_written',
      'review_sent',
      'review_reopened',
      'review_sent',
      'review_decided',
    ]);
  });
});

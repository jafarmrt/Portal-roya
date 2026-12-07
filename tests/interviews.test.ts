import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { calendarEvents, interviews, notifications } from '../server/db/schema';
import { decidersOf } from '../server/routes/interviews';
import { toJalali } from '../shared/jalali';
import { recruitmentSettings } from '../shared/recruitment';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const DESIGN = 'طراحی';
const day = (offset: number) => toJalali(new Date(Date.now() + offset * 86_400_000));

describe('who takes the final decision', () => {
  const settings = recruitmentSettings({ hrApproverIds: ['hr'], finalApproverIds: ['ceo'] });
  it('is the CEO / deputy CEO for grade 1 and the HR manager for grade 2, by the settled grade', () => {
    expect(decidersOf(settings, { grade: 1, proposedGrade: 2 })).toEqual(['ceo']);
    expect(decidersOf(settings, { grade: 2, proposedGrade: 1 })).toEqual(['hr']);
    expect(decidersOf(settings, { grade: null, proposedGrade: 1 })).toEqual(['ceo']);
  });
});

describe('«جذب و استخدام»: interviews, results, the final decision and the hire', () => {
  let admin: Agent;
  let hr: Person;
  let expert: Person;
  let designHead: Person;
  let ceo: Person;
  let specialist: Person;
  let psychologist: Person;
  let colleague: Person;
  let requestId: string;
  let applicationId: string;
  let waitingId: string;
  let technicalId: string;
  let psychId: string;

  const told = async (person: Person) =>
    db.select().from(notifications).where(and(eq(notifications.userId, person.id), eq(notifications.type, 'recruitment')));

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    const viewer = (await admin.post('/api/roles').send({ name: 'کارشناس جذب', description: '', permissions: ['recruitment.view'] }).expect(201)).body;
    hr = await createEmployee(admin, { username: 'int.hr', department: 'd', role: manager.id });
    expert = await createEmployee(admin, { username: 'int.expert', department: 'd', role: viewer.id });
    designHead = await createEmployee(admin, { username: 'int.designhead', department: DESIGN });
    ceo = await createEmployee(admin, { username: 'int.ceo', department: 'd' });
    specialist = await createEmployee(admin, { username: 'int.specialist', department: DESIGN });
    // A consultant from outside the company: an account with no role of its own.
    psychologist = await createEmployee(admin, { username: 'int.psych', department: 'd' });
    colleague = await createEmployee(admin, { username: 'int.colleague', department: DESIGN });
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designHead.id, about: '' }).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, expert, designHead, ceo, specialist, psychologist, colleague].map((p) => p.id) }).expect(200);
    await hr.agent.put('/api/recruitment/settings').send({ deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any' }).expect(200);

    const created = (await designHead.agent.post('/api/recruitment/requests').send({ department: DESIGN, jobTitle: 'سرپرست طراحی', headcount: 1, jobNotes: '', reason: 'پست تازه', proposedGrade: 1 }).expect(201)).body;
    requestId = created.id;
    await hr.agent.post(`/api/recruitment/requests/${requestId}/decision`).send({ decision: 'approve', grade: 1 }).expect(200);
    await ceo.agent.post(`/api/recruitment/requests/${requestId}/decision`).send({ decision: 'approve' }).expect(200);
    const add = async (fullName: string, mobile: string) =>
      (await expert.agent.post(`/api/recruitment/requests/${requestId}/applications`).send({ fullName, mobile }).expect(201)).body.application.id as string;
    applicationId = await add('نگار صادقی', '09121110000');
    waitingId = await add('رضا موسوی', '09121110001');
    await expert.agent.post(`/api/recruitment/applications/${applicationId}/screen`).send({ decision: 'accepted', grade: 'A' }).expect(200);
    await expert.agent.post(`/api/recruitment/requests/${requestId}/send`).expect(200);
    await designHead.agent.post(`/api/recruitment/applications/${applicationId}/review`).send({ decision: 'approve' }).expect(200);
  });
  afterAll(() => pool.end());

  it('schedules an interview only for a candidate the unit approved, on a calendar only its interviewers see', async () => {
    const technical = { kind: 'technical', date: day(1), time: '10:30', durationMinutes: 60, location: 'اتاق جلسات', interviewerIds: [specialist.id, designHead.id] };
    await designHead.agent.post(`/api/recruitment/applications/${applicationId}/interviews`).send(technical).expect(403);
    await expert.agent.post(`/api/recruitment/applications/${waitingId}/interviews`).send(technical).expect(409);
    await expert.agent.post(`/api/recruitment/applications/${applicationId}/interviews`).send({ ...technical, date: day(-2) }).expect(400);
    await expert.agent.post(`/api/recruitment/applications/${applicationId}/interviews`).send({ ...technical, interviewerIds: ['nobody'] }).expect(400);
    technicalId = (await expert.agent.post(`/api/recruitment/applications/${applicationId}/interviews`).send(technical).expect(201)).body.id;

    const [row] = await db.select().from(interviews).where(eq(interviews.id, technicalId));
    const [event] = await db.select().from(calendarEvents).where(eq(calendarEvents.id, row.calendarEventId!));
    expect(event).toMatchObject({ date: day(1), time: '10:30', endTime: '11:30', type: 'meeting', targetUserIds: [specialist.id, designHead.id] });
    expect(event.title).not.toContain('نگار');
    const specialistCalendar = (await specialist.agent.get('/api/calendar_events').expect(200)).body as { id: string }[];
    expect(specialistCalendar.some((e) => e.id === event.id)).toBe(true);
    expect(((await colleague.agent.get('/api/calendar_events').expect(200)).body as { id: string }[]).some((e) => e.id === event.id)).toBe(false);
    expect((await told(specialist)).some((n) => n.title.includes('نگار صادقی'))).toBe(true);

    const detail = (await expert.agent.get(`/api/recruitment/applications/${applicationId}`).expect(200)).body;
    expect(detail.stage).toBe('second_interview');
    // HR's interview later does not move the candidate back.
    const hrInterview = (await expert.agent.post(`/api/recruitment/applications/${applicationId}/interviews`).send({ kind: 'hr', date: day(2), time: '09:00', interviewerIds: [hr.id] }).expect(201)).body.id;
    expect((await expert.agent.get(`/api/recruitment/applications/${applicationId}`).expect(200)).body.stage).toBe('second_interview');
    // Cancelled, it leaves the calendar.
    const [hrRow] = await db.select().from(interviews).where(eq(interviews.id, hrInterview));
    await expert.agent.post(`/api/recruitment/interviews/${hrInterview}/cancel`).send({ comment: 'نیاز نشد' }).expect(200);
    expect(await db.select().from(calendarEvents).where(eq(calendarEvents.id, hrRow.calendarEventId!))).toHaveLength(0);

    psychId = (await expert.agent.post(`/api/recruitment/applications/${applicationId}/interviews`).send({ kind: 'psych', date: day(0), time: '14:00', interviewerIds: [psychologist.id] }).expect(201)).body.id;
  });

  it('moves an interview with its calendar entry', async () => {
    await expert.agent
      .put(`/api/recruitment/interviews/${technicalId}`)
      .send({ kind: 'technical', date: day(0), time: '11:00', durationMinutes: 30, location: '', interviewerIds: [specialist.id, designHead.id] })
      .expect(200);
    const [row] = await db.select().from(interviews).where(eq(interviews.id, technicalId));
    const [event] = await db.select().from(calendarEvents).where(eq(calendarEvents.id, row.calendarEventId!));
    expect(event).toMatchObject({ date: day(0), time: '11:00', endTime: '11:30' });
    await expert.agent.put(`/api/recruitment/interviews/${technicalId}`).send({ kind: 'joint', date: day(0), time: '11:00', interviewerIds: [specialist.id] }).expect(400);
  });

  it('shows interviewers the candidates they interview, without contact details, and nobody else', async () => {
    const summary = (await psychologist.agent.get('/api/recruitment/summary').expect(200)).body;
    expect(summary).toMatchObject({ canSee: true, interviews: 1, waiting: 1 });
    const mine = (await specialist.agent.get('/api/recruitment/interviews/mine').expect(200)).body;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ candidate: 'نگار صادقی', kind: 'technical', submitted: false, due: true });
    const detail = (await specialist.agent.get(`/api/recruitment/applications/${applicationId}`).expect(200)).body;
    expect(detail.candidate).toMatchObject({ fullName: 'نگار صادقی', mobile: '', email: '' });
    await specialist.agent.get(`/api/recruitment/applications/${waitingId}`).expect(404);
    await specialist.agent.get(`/api/recruitment/requests/${requestId}/applications`).expect(404);
    await colleague.agent.get(`/api/recruitment/applications/${applicationId}/interviews`).expect(404);
  });

  it('keeps each result to its interviewer until they record their own, and the psychologist’s for HR’s manager and the CEO', async () => {
    await specialist.agent.post(`/api/recruitment/interviews/${technicalId}/result`).send({ opinion: 'مسلط به نرم‌افزارها' }).expect(400);
    await expert.agent.post(`/api/recruitment/interviews/${technicalId}/result`).send({ opinion: 'x', rating: 'A' }).expect(403);
    await specialist.agent.post(`/api/recruitment/interviews/${technicalId}/result`).send({ opinion: 'مسلط به نرم‌افزارها', rating: 'A' }).expect(200);

    const technicalFor = async (p: Person) =>
      ((await p.agent.get(`/api/recruitment/applications/${applicationId}/interviews`).expect(200)).body.interviews as { id: string; results: unknown[]; hiddenResults: number; status: string }[]).find(
        (i) => i.id === technicalId,
      )!;
    // The unit head interviews too: the specialist's opinion waits until theirs is in.
    expect(await technicalFor(designHead)).toMatchObject({ results: [], hiddenResults: 1, status: 'scheduled' });
    expect((await technicalFor(expert)).results).toHaveLength(1);
    await designHead.agent.post(`/api/recruitment/interviews/${technicalId}/result`).send({ opinion: 'تجربهٔ کافی ندارد', rating: 'C' }).expect(200);
    expect(await technicalFor(designHead)).toMatchObject({ hiddenResults: 0, status: 'done' });
    expect((await technicalFor(designHead)).results).toHaveLength(2);
    expect((await told(expert)).some((n) => n.title.includes('کامل شد'))).toBe(true);

    await psychologist.agent.post(`/api/recruitment/interviews/${psychId}/result`).send({ opinion: 'مناسب', rating: 'A' }).expect(400);
    await psychologist.agent.post(`/api/recruitment/interviews/${psychId}/result`).send({ opinion: 'از نظر روانی مناسب کار تیمی', verdict: 'approve' }).expect(200);
    const psychFor = async (p: Person) =>
      ((await p.agent.get(`/api/recruitment/applications/${applicationId}/interviews`).expect(200)).body.interviews as { id: string; results: { opinion: string }[]; hiddenResults: number }[]).find(
        (i) => i.id === psychId,
      )!;
    expect((await psychFor(hr)).results[0].opinion).toContain('کار تیمی');
    expect((await psychFor(ceo)).results).toHaveLength(1);
    expect(await psychFor(expert)).toMatchObject({ results: [], hiddenResults: 1 });
    expect(await psychFor(designHead)).toMatchObject({ results: [], hiddenResults: 1 });
    expect((await psychFor(psychologist)).results).toHaveLength(1);
    // The history says a result came in, never what it says.
    const history = (await expert.agent.get(`/api/recruitment/applications/${applicationId}`).expect(200)).body.events as { action: string; comment: string }[];
    expect(history.filter((e) => e.action === 'result')).toHaveLength(3);
    expect(history.some((e) => e.comment.includes('کار تیمی'))).toBe(false);
  });

  it('sends the candidate to the final decision, which for grade 1 is the CEO’s', async () => {
    await designHead.agent.post(`/api/recruitment/applications/${applicationId}/to-decision`).expect(403);
    await expert.agent.post(`/api/recruitment/applications/${applicationId}/to-decision`).expect(200);
    expect((await told(ceo)).some((n) => n.title.includes('تصمیم نهایی'))).toBe(true);
    expect((await ceo.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBe(1);
    await expert.agent.post(`/api/recruitment/applications/${applicationId}/stage`).send({ stage: 'contacted' }).expect(409);
    await hr.agent.post(`/api/recruitment/applications/${applicationId}/decide`).send({ decision: 'approve' }).expect(403);
    await ceo.agent.post(`/api/recruitment/applications/${applicationId}/decide`).send({ decision: 'reject' }).expect(400);
    const decided = (await ceo.agent.post(`/api/recruitment/applications/${applicationId}/decide`).send({ decision: 'approve', comment: 'موافقم' }).expect(200)).body;
    expect(decided).toMatchObject({ stage: 'decision', status: 'active' });
    await ceo.agent.post(`/api/recruitment/applications/${applicationId}/decide`).send({ decision: 'approve' }).expect(409);
    await specialist.agent.post(`/api/recruitment/interviews/${technicalId}/result`).send({ opinion: 'تغییر', rating: 'B' }).expect(409);
    const view = (await designHead.agent.get(`/api/recruitment/applications/${applicationId}/interviews`).expect(200)).body;
    expect(view.decision).toMatchObject({ verdict: 'approve', comment: 'موافقم' });
    expect(view.can).toMatchObject({ decide: false, hire: false });
    expect((await expert.agent.get(`/api/recruitment/applications/${applicationId}/interviews`).expect(200)).body.can.hire).toBe(true);
  });

  it('shows a unit head their open posts on the dashboard, with the candidates at each step', async () => {
    const posts = (await designHead.agent.get('/api/recruitment/my-posts').expect(200)).body;
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ id: requestId, status: 'approved', headcount: 1, candidates: { total: 2, screening: 1, decision: 1, hired: 0, reviewsForMe: 0 } });
    expect((await colleague.agent.get('/api/recruitment/my-posts').expect(200)).body).toEqual([]);
    expect((await specialist.agent.get('/api/recruitment/my-posts').expect(200)).body).toEqual([]);
  });

  it('records the hire and closes the post once it has as many as it asked for', async () => {
    const hire = { startDate: day(10), probationMonths: 2, degreeVerified: true };
    await designHead.agent.post(`/api/recruitment/applications/${applicationId}/hire`).send(hire).expect(403);
    await expert.agent.post(`/api/recruitment/applications/${applicationId}/hire`).send({ ...hire, probationMonths: 6 }).expect(400);
    const hired = (await expert.agent.post(`/api/recruitment/applications/${applicationId}/hire`).send(hire).expect(200)).body;
    expect(hired).toMatchObject({ status: 'hired', stage: 'hired', requestClosed: true });
    const request = (await designHead.agent.get(`/api/recruitment/requests/${requestId}`).expect(200)).body;
    expect(request.status).toBe('closed');
    expect(request.events.at(-1)).toMatchObject({ action: 'closed' });
    expect((await told(designHead)).some((n) => n.title.includes('استخدام: نگار صادقی'))).toBe(true);
    const view = (await expert.agent.get(`/api/recruitment/applications/${applicationId}/interviews`).expect(200)).body;
    expect(view.hire).toEqual({ startDate: day(10), probationMonths: 2, degreeVerified: true });
    // Closed, the post takes no more candidates.
    await expert.agent.post(`/api/recruitment/requests/${requestId}/applications`).send({ fullName: 'دیگری' }).expect(409);
  });
});

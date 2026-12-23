import { and, eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import {
  applications, assignedTasks, candidates, departmentPages, documents, employees, guides, hrRequests, interviews, meetingActionEvents, meetingActionOwners, meetingDecisions, meetings, meetingSeries,
  notifications, onboardingItems, onboardingPlans, processRoles, settings, staffingRequests,
} from '../server/db/schema';
import { loadOrgStructure } from '../server/orgStructure';
import { loadCaseRoles } from '../server/processEngine';
import { loadRecruitmentSettings } from '../server/routes/recruitment';
import { emptyCommittee } from '../shared/hiring';
import { type OpenWork, openWorkText } from '../shared/openWork';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const IT = 'فناوری اطلاعات';

describe('someone with roles and open work leaves', () => {
  let admin: Agent;
  let boss: Person;
  let next: Person;
  let seller: Person;
  let hr: Person;
  let missionId: string;

  const mission = {
    form: 'mission', destination: 'شیراز', purpose: 'بازدید', fromDate: '1405/10/01', toDate: '1405/10/03',
    costs: [{ title: 'هزینهٔ اقامت', basis: '', amount: 20_000_000, note: '' }],
  };
  const waitingOf = async (who: Person) => ((await who.agent.get('/api/hr/summary').expect(200)).body.items as { id: string }[]).map((i) => i.id);
  const workOf = async (id: string) => (await admin.get(`/api/employees/${id}/open-work`).expect(200)).body as OpenWork;
  const keys = (work: OpenWork) => work.items.map((i) => i.key);
  const task = (id: string, assignerId: string, assigneeId: string, groupId = id, status: 'new' | 'accepted' | 'done' = 'accepted') => ({ id, groupId, assignerId, assigneeId, title: 'کار محرمانه', dueDate: '1405/11/01', status });

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    boss = await createEmployee(admin, { username: 'w.boss', department: SALES });
    next = await createEmployee(admin, { username: 'w.next', department: SALES });
    seller = await createEmployee(admin, { username: 'w.seller', department: SALES });
    hr = await createEmployee(admin, { username: 'w.hr', department: IT });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [boss, next, seller, hr].map((p) => p.id) }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: { deputies: [{ id: 'sales', title: 'معاونت فروش', personId: null, departments: [SALES] }], hrManagerIds: [hr.id], financeManagerIds: [boss.id], paymentIds: [boss.id, hr.id], ceoIds: [hr.id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    await admin.put('/api/hr/cases/settings').send({ treasuryIds: [boss.id], warehouseIds: [], itIds: [], assetsIds: [], psychologistIds: [], committeeIds: [hr.id, boss.id] }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: boss.id, about: '' }).expect(200);
    await admin.patch(`/api/employees/${boss.id}`).send({ directManagerId: next.id }).expect(200);
    await admin.patch(`/api/employees/${next.id}`).send({ directManagerId: boss.id }).expect(200);
    await admin.patch(`/api/employees/${seller.id}`).send({ directManagerId: boss.id }).expect(200);
    missionId = (await seller.agent.post('/api/hr/requests').send(mission).expect(201)).body.id;

    const [{ recruitment }] = await db.select({ recruitment: settings.recruitment }).from(settings);
    await db.update(settings).set({ recruitment: { ...recruitment, itPersonId: boss.id, committees: { technical: { chairId: boss.id, secretaryId: hr.id, memberIds: [boss.id, next.id] }, high: emptyCommittee() } } });
    await db.insert(processRoles).values({ id: 'r1', label: 'ناظر', personIds: [boss.id] });
    await db.insert(assignedTasks).values([
      task('t1', seller.id, boss.id),
      task('t2', next.id, boss.id), // the successor gave it: goes back to them
      task('t3', seller.id, boss.id, 'g3'),
      task('t3b', seller.id, next.id, 'g3'), // the successor has a copy already
      task('t4', boss.id, seller.id),
      task('t5', seller.id, boss.id, 't5', 'done'),
    ]);
    await db.insert(meetings).values([
      { id: 'm1', kind: 'internal', year: 1405, title: 'جلسه', status: 'final' },
      { id: 'm2', kind: 'internal', year: 1405, title: 'پیش‌نویس', status: 'draft', secretaryId: boss.id, chairId: hr.id },
      { id: 'm3', kind: 'internal', year: 1405, title: 'محرمانه', status: 'draft', secretaryId: boss.id, confidential: true },
    ]);
    await db.insert(meetingSeries).values({ id: 's1', title: 'دوره‌ای', chairId: boss.id });
    await db.insert(meetingDecisions).values({ id: 'd1', meetingId: 'm1', text: 'مصوبه' });
    await db.insert(meetingActionOwners).values([
      { id: 'o1', decisionId: 'd1', meetingId: 'm1', kind: 'person', label: 'w.boss', employeeId: boss.id, responderId: boss.id },
      { id: 'o2', decisionId: 'd1', meetingId: 'm1', kind: 'person', label: 'w.boss', employeeId: boss.id, responderId: boss.id, status: 'done' },
    ]);
    const doc = { category: 'x', fileUrl: '/uploads/x.pdf', fileName: 'x', fileSize: 1, mimeType: 'application/pdf', uploadedById: hr.id };
    await db.insert(documents).values({ id: 'doc1', title: 'سند', ownerId: boss.id, ...doc });
    await db.insert(guides).values({ id: 'g1', title: 'راهنما', category: 'x', content: 'x', ownerId: boss.id, createdById: hr.id, updatedById: hr.id });
    await db.insert(staffingRequests).values({
      id: 'st1', number: '1405/900', department: IT, requesterName: 'x', requestDate: '1405/10/01', jobTitle: 'کارشناس', headcount: 1, reason: 'توسعه', proposedGrade: 2, status: 'approved', formCode: 'F', formRevision: '01',
    });
    await db.insert(candidates).values({ id: 'c1', fullName: 'داوطلب' } as never);
    await db.insert(applications).values({ id: 'a1', candidateId: 'c1', requestId: 'st1' } as never);
    await db.insert(interviews).values([
      { id: 'i1', applicationId: 'a1', kind: 'technical', date: '1405/12/01', time: '10:00', interviewerIds: [boss.id, hr.id] },
      { id: 'i2', applicationId: 'a1', kind: 'technical', date: '1405/09/01', time: '10:00', interviewerIds: [boss.id], status: 'done' },
    ] as never);
    const plan = { personName: 'تازه‌وارد', department: IT, jobTitle: 'x', startDate: '1405/10/01', probationMonths: 3, probationEnd: '1406/01/01', status: 'active' as const, formCode: 'F', formRevision: '01' };
    await db.insert(onboardingPlans).values([
      { id: 'p1', ownerId: boss.id, buddyId: hr.id, ...plan },
      { id: 'p2', followUpId: boss.id, ...plan, status: 'done' as const },
    ]);
    await db.insert(onboardingItems).values([
      { id: 'oi1', planId: 'p1', title: 'x', phase: 'before', assigneeId: boss.id, dueDate: '1405/10/01' },
      { id: 'oi2', planId: 'p1', title: 'y', phase: 'before', assigneeId: boss.id, dueDate: '1405/10/01', doneAt: new Date() },
    ] as never);
  });
  afterAll(() => pool.end());

  it('lists the roles and the open work, and what would stop', async () => {
    const work = await workOf(boss.id);
    expect(work.suggestedId).toBe(next.id);
    const counts = Object.fromEntries(work.items.map((i) => [i.key, i.count]));
    expect(counts).toEqual({
      unitHead: 1, financeManagerIds: 1, paymentIds: 1, committeeIds: 1, treasuryIds: 1, formRoles: 1, technicalChair: 1, itPerson: 1, reports: 2,
      requests: 1, tasks: 3, tasksGiven: 1, meetingActions: 1, meetings: 1, series: 1, confidential: 1, interviews: 1, onboarding: 1, onboardingItems: 1, documents: 1, guides: 1,
    });
    const stalls = work.items.filter((i) => i.stalls).map((i) => i.key).sort();
    // Payment has a second person, and so has the HR committee.
    expect(stalls).toEqual(['financeManagerIds', 'formRoles', 'requests', 'technicalChair', 'treasuryIds', 'unitHead']);
    // Private work is counted, never named.
    expect(JSON.stringify(work)).not.toContain('کار محرمانه');
    expect(openWorkText(work.items.slice(0, 1), String)).toBe(`مسئول واحد (${SALES})`);
    expect((await workOf(seller.id)).items.map((i) => i.key)).toEqual(['tasks', 'tasksGiven']);
    await seller.agent.get(`/api/employees/${boss.id}/open-work`).expect(403);
  });

  it('asks for a successor first', async () => {
    const refused = await admin.patch(`/api/employees/${boss.id}`).send({ isActive: false }).expect(409);
    expect(refused.body.code).toBe('OPEN_WORK');
    expect((await admin.delete(`/api/employees/${boss.id}/account`).expect(409)).body.code).toBe('OPEN_WORK');
    await admin.patch(`/api/employees/${boss.id}`).send({ isActive: false, handoverTo: boss.id }).expect(400);
    await admin.patch(`/api/employees/${boss.id}`).send({ isActive: false, handoverTo: 'nobody' }).expect(400);
    await admin.patch(`/api/employees/${boss.id}`).send({ handoverTo: next.id }).expect(400);
    await admin.post(`/api/employees/${boss.id}/handover`).send({ toId: next.id }).expect(400);
    expect((await db.select().from(employees).where(eq(employees.id, boss.id)))[0].isActive).toBe(true);
  });

  it('hands everything to the successor, and the waiting request goes on', async () => {
    expect(await waitingOf(boss)).toContain(missionId);
    const gone = (await admin.patch(`/api/employees/${boss.id}`).send({ isActive: false, handoverTo: next.id }).expect(200)).body;
    expect(gone.isActive).toBe(false);
    expect(gone.handoverLeft).toBe('کار باز در جلسه‌های محرمانه');

    expect(await waitingOf(next)).toContain(missionId);
    expect((await db.select().from(departmentPages).where(eq(departmentPages.department, SALES)))[0].headId).toBe(next.id);
    const org = await loadOrgStructure();
    expect(org).toMatchObject({ financeManagerIds: [next.id], paymentIds: [next.id, hr.id], hrManagerIds: [hr.id] });
    expect(await loadCaseRoles()).toMatchObject({ treasuryIds: [next.id], committeeIds: [hr.id, next.id] });
    const recruitment = await loadRecruitmentSettings();
    expect(recruitment.itPersonId).toBe(next.id);
    expect(recruitment.committees.technical).toEqual({ chairId: next.id, secretaryId: hr.id, memberIds: [next.id] });
    expect((await db.select().from(processRoles))[0].personIds).toEqual([next.id]);

    const people = new Map((await db.select().from(employees)).map((e) => [e.id, e.directManagerId]));
    expect(people.get(seller.id)).toBe(next.id);
    expect(people.get(next.id)).toBeNull();

    const tasks = new Map((await db.select().from(assignedTasks)).map((t) => [t.id, t]));
    expect(tasks.get('t1')).toMatchObject({ assigneeId: next.id, status: 'new' });
    expect(tasks.get('t2')).toMatchObject({ assigneeId: boss.id, status: 'declined' });
    expect(tasks.get('t3')).toMatchObject({ assigneeId: boss.id, status: 'declined' });
    expect(tasks.get('t4')!.assignerId).toBe(next.id);
    expect(tasks.get('t5')!.assigneeId).toBe(boss.id);

    const actions = new Map((await db.select().from(meetingActionOwners)).map((o) => [o.id, o]));
    expect(actions.get('o1')).toMatchObject({ responderId: next.id, employeeId: next.id, label: 'همکار w.next' });
    expect(actions.get('o2')!.responderId).toBe(boss.id);
    expect(await db.select().from(meetingActionEvents)).toHaveLength(1);
    const held = new Map((await db.select().from(meetings)).map((m) => [m.id, m]));
    expect(held.get('m2')).toMatchObject({ secretaryId: next.id, chairId: hr.id });
    expect(held.get('m3')!.secretaryId).toBe(boss.id);
    expect((await db.select().from(meetingSeries))[0].chairId).toBe(next.id);

    expect((await db.select().from(documents))[0].ownerId).toBe(next.id);
    expect((await db.select().from(guides))[0].ownerId).toBe(next.id);
    const held2 = new Map((await db.select().from(interviews)).map((i) => [i.id, i.interviewerIds]));
    expect(held2.get('i1')).toEqual([next.id, hr.id]);
    expect(held2.get('i2')).toEqual([boss.id]);
    expect((await db.select().from(onboardingPlans).where(eq(onboardingPlans.id, 'p1')))[0]).toMatchObject({ ownerId: next.id, buddyId: hr.id });
    const items = new Map((await db.select().from(onboardingItems)).map((i) => [i.id, i.assigneeId]));
    expect([items.get('oi1'), items.get('oi2')]).toEqual([next.id, boss.id]);

    expect(await db.select().from(notifications).where(and(eq(notifications.userId, next.id), like(notifications.title, '%به شما سپرده شد%')))).toHaveLength(1);
    expect(keys(await workOf(boss.id))).toEqual(['confidential']);
    // The successor signs it on.
    await next.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve' }).expect(200);
    expect((await db.select().from(hrRequests).where(eq(hrRequests.id, missionId)))[0].stepIndex).toBeGreaterThan(0);
  });

  it('says so when a request is left with nobody to sign it', async () => {
    const own = (await seller.agent.post('/api/hr/requests').send({ ...mission, fromDate: '1405/11/01', toDate: '1405/11/02' }).expect(201)).body.id as string;
    expect(await waitingOf(next)).toContain(own);
    // Only the account goes, so they stay the manager of their people.
    expect(keys((await admin.get(`/api/employees/${next.id}/open-work?for=account`).expect(200)).body)).not.toContain('reports');
    // Left without a successor on purpose; it can still be handed over afterwards.
    expect((await admin.delete(`/api/employees/${next.id}/account`).send({ handoverTo: null }).expect(200)).body.hasAccount).toBe(false);
    const work = await workOf(next.id);
    expect(work.items.find((i) => i.key === 'financeManagerIds')?.stalls).toBe(true);
    // The unit lost its head with the account, so the request waits on nobody.
    expect(keys(work)).not.toContain('unitHead');
    const { left } = (await admin.post(`/api/employees/${next.id}/handover`).send({ toId: hr.id }).expect(200)).body as { left: OpenWork['items'] };
    expect(left).toEqual([]);
    expect((await loadOrgStructure()).financeManagerIds).toEqual([hr.id]);
    expect((await db.select().from(employees).where(eq(employees.id, seller.id)))[0].directManagerId).toBe(next.id);
  });

  it('nobody but an admin takes over themselves', async () => {
    const role = (await admin.post('/api/roles').send({ name: 'کارکنان', permissions: ['users.manage'] })).body;
    const manager = await createEmployee(admin, { username: 'w.manager', department: IT, role: role.id });
    await manager.agent.patch(`/api/employees/${hr.id}`).send({ isActive: false, handoverTo: manager.id }).expect(403);
    await manager.agent.patch(`/api/employees/${hr.id}`).send({ isActive: false, handoverTo: seller.id }).expect(200);
    expect((await loadOrgStructure()).financeManagerIds).toEqual([seller.id]);
  });
});

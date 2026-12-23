import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { hrCases, hrRequests, meetingActionOwners, meetingDecisions, meetings, meetingSeries, notices, processForms, processFormVersions, settings, staffingRequests } from '../server/db/schema';
import { renameInAnswers, renameInDeputies } from '../server/unitPlaces';
import { CASE_FORMS, formFields } from '../shared/hrCases';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const TEHRAN = 'فروش تهران';
const DESIGN = 'طراحی';
const IT = 'فناوری اطلاعات';

describe('a unit under a new name: the rules', () => {
  const deputies = [
    { id: 'a', title: 'معاونت فروش', personId: 'p', departments: [SALES, DESIGN] },
    { id: 'b', title: 'معاونت فنی', personId: 'q', departments: [IT] },
  ];
  it('keeps the unit under its deputyship, and a merged one under that of the unit that stays', () => {
    expect(renameInDeputies(deputies, SALES, TEHRAN).map((d) => d.departments)).toEqual([[TEHRAN, DESIGN], [IT]]);
    expect(renameInDeputies(deputies, SALES, IT).map((d) => d.departments)).toEqual([[DESIGN], [IT]]);
    expect(renameInDeputies(deputies, SALES, DESIGN).map((d) => d.departments)).toEqual([[DESIGN], [IT]]);
  });
  it('changes unit fields only: words someone wrote stay as they are', () => {
    const transfer = { toDepartment: SALES, newTitle: SALES, reason: 'x' };
    expect(renameInAnswers(transfer, formFields(CASE_FORMS.transfer), SALES, TEHRAN)).toEqual({ toDepartment: TEHRAN, newTitle: SALES, reason: 'x' });
    const handover = { receiverId: 'p1', receiverIdDepartment: SALES };
    expect(renameInAnswers(handover, formFields(CASE_FORMS.handover), SALES, TEHRAN)).toEqual({ receiverId: 'p1', receiverIdDepartment: TEHRAN });
  });
});

describe('renaming and merging a unit with work on its way', () => {
  let admin: Agent;
  let head: Person;
  let deputy: Person;
  let hr: Person;
  let seller: Person;
  let itStaff: Person;
  let missionId: string;
  let transferId: string;

  const mission = {
    form: 'mission', destination: 'شیراز', purpose: 'بازدید', fromDate: '1405/10/01', toDate: '1405/10/03',
    costs: [{ title: 'هزینهٔ اقامت', basis: '', amount: 20_000_000, note: '' }],
  };
  const waitingOf = async (who: Person) => ((await who.agent.get('/api/hr/summary').expect(200)).body.items as { id: string }[]).map((i) => i.id);
  const rename = (from: string, to: string) => admin.post('/api/settings/departments/rename').send({ from, to }).expect(200);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    head = await createEmployee(admin, { username: 'u.head', department: SALES });
    deputy = await createEmployee(admin, { username: 'u.deputy', department: 'd' });
    hr = await createEmployee(admin, { username: 'u.hr', department: 'd' });
    seller = await createEmployee(admin, { username: 'u.seller', department: SALES });
    itStaff = await createEmployee(admin, { username: 'u.itstaff', department: IT });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [head, deputy, hr, seller, itStaff].map((p) => p.id) }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: {
          deputies: [{ id: 'sales', title: 'معاونت فروش', personId: deputy.id, departments: [SALES] }],
          hrManagerIds: [hr.id], financeManagerIds: [hr.id], paymentIds: [hr.id], ceoIds: [hr.id],
        },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    await admin
      .put('/api/hr/cases/settings')
      .send({ treasuryIds: [], warehouseIds: [], itIds: [], assetsIds: [], psychologistIds: [hr.id], committeeIds: [hr.id] })
      .expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(IT)}`).send({ headId: hr.id, about: '' }).expect(200);
    missionId = (await seller.agent.post('/api/hr/requests').send(mission).expect(201)).body.id;
    transferId = (
      await hr.agent.post('/api/hr/cases')
        .send({ form: 'transfer', subjectId: itStaff.id, data: { currentTitle: 'پشتیبان', toDepartment: SALES, newTitle: 'کارشناس فروش', reason: 'درخواست شاغل' } })
        .expect(201)
    ).body.id;

    const now = new Date();
    await db.insert(staffingRequests).values({
      id: 'st1', number: '1405/900', department: SALES, requesterName: 'x', requestDate: '1405/10/01', jobTitle: 'فروشنده', headcount: 1, reason: 'توسعه', proposedGrade: 2, formCode: 'F', formRevision: '01',
    });
    await db.insert(notices).values({ id: 'n1', text: 'جلسهٔ فروش', targetDepartments: [SALES], startsAt: now, endsAt: new Date(now.getTime() + 86_400_000), createdById: head.id });
    await db.insert(meetingSeries).values({ id: 's1', title: 'کمیته', hostDepartment: SALES });
    await db.insert(meetings).values({ id: 'm1', kind: 'internal', year: 1405, title: 'جلسه', hostDepartment: SALES, status: 'final' });
    await db.insert(meetingDecisions).values({ id: 'd1', meetingId: 'm1', text: 'مصوبه' });
    await db.insert(meetingActionOwners).values({ id: 'o1', decisionId: 'd1', meetingId: 'm1', kind: 'unit', label: SALES, department: SALES, responderId: head.id, responderAuto: true });
    await db.insert(processForms).values({ id: 'visit' });
    await db.insert(processFormVersions).values({ formId: 'visit', version: 1, definition: { ...CASE_FORMS.training, id: 'visit', starters: { who: 'units', units: [DESIGN, SALES] } } as never });
  });
  afterAll(() => pool.end());

  it('says beforehand what a rename touches', async () => {
    const impact = (await admin.get(`/api/settings/departments/impact?name=${encodeURIComponent(SALES)}`).expect(200)).body;
    const count = Object.fromEntries(impact.items.map((i: { key: string; open: number }) => [i.key, i.open]));
    expect(count).toMatchObject({ employees: 2, hrRequests: 1, staffing: 1, notices: 1, meetingSeries: 1, actions: 1, deputies: 1 });
    await seller.agent.get(`/api/settings/departments/impact?name=${encodeURIComponent(SALES)}`).expect(403);
    await admin.get('/api/settings/departments/impact?name=x').expect(404);
  });

  it('takes the requests, the deputyship and everything else along', async () => {
    expect(await waitingOf(head)).toContain(missionId);
    await rename(SALES, TEHRAN);

    expect(await waitingOf(head)).toContain(missionId);
    expect((await db.select().from(hrRequests).where(eq(hrRequests.id, missionId)))[0].department).toBe(TEHRAN);
    // A new mission still passes by the deputy.
    const steps = (await seller.agent.get('/api/hr/preview?form=mission').expect(200)).body.steps.map((s: { step: string }) => s.step);
    expect(steps.slice(0, 3)).toEqual(['unitHead', 'deputy', 'hr']);
    const [transfer] = await db.select().from(hrCases).where(eq(hrCases.id, transferId));
    expect(transfer.data).toMatchObject({ toDepartment: TEHRAN, newTitle: 'کارشناس فروش' });

    expect((await db.select().from(staffingRequests))[0].department).toBe(TEHRAN);
    expect((await db.select().from(notices))[0].targetDepartments).toEqual([TEHRAN]);
    expect((await db.select().from(meetings))[0].hostDepartment).toBe(TEHRAN);
    expect((await db.select().from(meetingSeries))[0].hostDepartment).toBe(TEHRAN);
    expect((await db.select().from(meetingActionOwners))[0]).toMatchObject({ department: TEHRAN, label: TEHRAN });
    const [form] = await db.select().from(processFormVersions).where(eq(processFormVersions.formId, 'visit'));
    expect(form.definition.starters).toEqual({ who: 'units', units: [DESIGN, TEHRAN] });

    // Nothing anywhere still has the old name.
    const impact = (await admin.get(`/api/settings/departments/impact?name=${encodeURIComponent(TEHRAN)}`).expect(200)).body;
    expect(impact.items.find((i: { key: string }) => i.key === 'hrRequests').count).toBe(1);
  });

  it('a unit merged into one without a head brings its head, so its requests still reach someone', async () => {
    await rename(TEHRAN, DESIGN);
    expect(await waitingOf(head)).toContain(missionId);
    const [row] = await db.select({ org: settings.orgStructure }).from(settings);
    expect(row.org.deputies?.[0].departments).toEqual([DESIGN]);
    const [form] = await db.select().from(processFormVersions).where(eq(processFormVersions.formId, 'visit'));
    expect(form.definition.starters).toEqual({ who: 'units', units: [DESIGN] });
    expect((await db.select().from(notices))[0].targetDepartments).toEqual([DESIGN]);
  });

  it('does not let a unit that only requests name be dropped from the list', async () => {
    await admin.put('/api/settings').send({ departments: [DESIGN, IT, 'd', 'بایگانی'] }).expect(200);
    await db.update(staffingRequests).set({ department: 'بایگانی' });
    const res = await admin.put('/api/settings').send({ departments: [DESIGN, IT, 'd'] }).expect(400);
    expect(res.body.error).toContain('بایگانی');
  });
});

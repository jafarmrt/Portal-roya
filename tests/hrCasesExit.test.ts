import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { hrEvents, notifications } from '../server/db/schema';
import { partsToSign } from '../shared/hrCases';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const DESIGN = 'طراحی';
const MONTH = '1405/11';

const historyOf = async (id: string) =>
  (await db.select().from(hrEvents).where(and(eq(hrEvents.recordType, 'case'), eq(hrEvents.recordId, id))).orderBy(asc(hrEvents.id))).map(
    (e) => `${e.action}${e.step ? `:${e.step}` : ''}`,
  );
const lastNote = async (userId: string) =>
  (await db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'hr'))).orderBy(asc(notifications.id))).at(-1);

// «ویژهٔ مدیران» 3b: salary change (the committee all sign), exit clearance (units sign in any order) and
// the work handover (the colleague signs it themselves).
describe('«ویژهٔ مدیران»: salary, clearance and handover', () => {
  let admin: Agent;
  let hrManager: Person;
  let ceo: Person;
  let finance: Person;
  let payer: Person;
  let salesHead: Person;
  let designHead: Person;
  let seller: Person;
  let designer: Person;
  let m1: Person;
  let m2: Person;
  let treasury: Person;
  let warehouse: Person;
  let it_: Person;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    hrManager = await createEmployee(admin, { username: 'x.hr', department: 'd' });
    ceo = await createEmployee(admin, { username: 'x.ceo', department: 'd' });
    finance = await createEmployee(admin, { username: 'x.finance', department: 'd' });
    payer = await createEmployee(admin, { username: 'x.payer', department: 'd' });
    salesHead = await createEmployee(admin, { username: 'x.saleshead', department: SALES });
    designHead = await createEmployee(admin, { username: 'x.designhead', department: DESIGN });
    seller = await createEmployee(admin, { username: 'x.seller', department: SALES });
    designer = await createEmployee(admin, { username: 'x.designer', department: DESIGN });
    m1 = await createEmployee(admin, { username: 'x.m1', department: 'd' });
    m2 = await createEmployee(admin, { username: 'x.m2', department: 'd' });
    treasury = await createEmployee(admin, { username: 'x.treasury', department: 'd' });
    warehouse = await createEmployee(admin, { username: 'x.warehouse', department: 'd' });
    it_ = await createEmployee(admin, { username: 'x.it', department: 'd' });
    const everyone = [hrManager, ceo, finance, payer, salesHead, designHead, seller, designer, m1, m2, treasury, warehouse, it_].map((p) => p.id);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: everyone }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: { deputies: [], hrManagerIds: [hrManager.id], financeManagerIds: [finance.id], paymentIds: [payer.id], ceoIds: [ceo.id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: salesHead.id, about: '' }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designHead.id, about: '' }).expect(200);
    await admin
      .put('/api/hr/cases/settings')
      .send({ treasuryIds: [treasury.id], warehouseIds: [warehouse.id], itIds: [it_.id], assetsIds: [], psychologistIds: [], committeeIds: [m1.id, m2.id] })
      .expect(200);
  });
  afterAll(() => pool.end());

  let salaryId: string;
  it('a salary change: HR fills in the pay and the scores, then every committee member signs', async () => {
    const created = (await salesHead.agent.post('/api/hr/cases').send({ form: 'salary', subjectId: seller.id, data: { jobTitle: 'کارشناس فروش', managerNote: 'دو سال بهترین فروش' } }).expect(201)).body;
    salaryId = created.id;
    expect(created.currentStep).toBe('hr');
    await seller.agent.get(`/api/hr/cases/${salaryId}`).expect(404);
    // The result and the month it starts are required.
    const missing = await hrManager.agent.post(`/api/hr/cases/${salaryId}/decision`).send({ decision: 'approve', fields: { base: 100 } }).expect(400);
    expect(missing.body.error).toContain('زمان اعمال در حقوق');
    const atCommittee = (
      await hrManager.agent
        .post(`/api/hr/cases/${salaryId}/decision`)
        .send({ decision: 'approve', comment: 'موافق', fields: { base: 150_000_000, attraction: 20_000_000, sEducation: 30, sExperience: 25, group: '۵', rank: '۲', effectiveMonth: MONTH, result: 'ارتقا به گروه ۵' } })
        .expect(200)
    ).body;
    expect(atCommittee).toMatchObject({ currentStep: 'committee', stepData: { hr: { base: 150_000_000, sEducation: 30, effectiveMonth: MONTH } } });
    const step = atCommittee.steps.find((s: { step: string }) => s.step === 'committee');
    expect(step.parts.map((p: { key: string }) => p.key).sort()).toEqual([m1.id, m2.id].sort());
    expect(atCommittee.waitingOn).toHaveLength(2);
    const half = (await m2.agent.post(`/api/hr/cases/${salaryId}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(half).toMatchObject({ status: 'pending', waitingOnMe: false });
    await m2.agent.post(`/api/hr/cases/${salaryId}/decision`).send({ decision: 'approve' }).expect(403);
    // m1 is away: their substitute signs for them.
    const today = toJalali(new Date());
    await m1.agent.post('/api/hr/delegations').send({ substituteId: designer.id, from: today, to: today }).expect(201);
    expect((await designer.agent.get(`/api/hr/cases/${salaryId}`).expect(200)).body.waitingOnMe).toBe(true);
    const done = (await designer.agent.post(`/api/hr/cases/${salaryId}/decision`).send({ decision: 'approve', comment: 'امضا' }).expect(200)).body;
    const signed = (await db.select().from(hrEvents).where(and(eq(hrEvents.recordId, salaryId), eq(hrEvents.step, `committee:${m1.id}` as never))))[0];
    expect(signed.comment).toContain('به جانشینی از');
    expect(done.status).toBe('done');
    // Payroll is told and reads it now.
    expect((await lastNote(payer.id))?.title).toContain('تأیید شد');
    await payer.agent.get(`/api/hr/cases/${salaryId}`).expect(200);
    expect(await historyOf(salaryId)).toEqual(['submitted', 'auto_approved:head', 'approved:hr', `approved:committee:${m2.id}`, `approved:committee:${m1.id}`]);
  });

  let exitId: string;
  it('an exit clearance: HR and the CEO agree, then the units sign in any order', async () => {
    const blocked = await salesHead.agent.post('/api/hr/cases').send({ form: 'exit', subjectId: seller.id, data: { jobTitle: 'کارشناس فروش', lastDay: '1405/10/30' } }).expect(400);
    expect(blocked.body.error).toContain('جمع‌دار اموال');
    await admin
      .put('/api/hr/cases/settings')
      .send({ treasuryIds: [treasury.id], warehouseIds: [warehouse.id], itIds: [it_.id], assetsIds: [it_.id], psychologistIds: [], committeeIds: [m1.id, m2.id] })
      .expect(200);
    const created = (await salesHead.agent.post('/api/hr/cases').send({ form: 'exit', subjectId: seller.id, data: { jobTitle: 'کارشناس فروش', lastDay: '1405/10/30' } }).expect(201)).body;
    exitId = created.id;
    expect(created.currentStep).toBe('hr');
    // The colleague follows their own clearance.
    expect((await seller.agent.get(`/api/hr/cases/${exitId}`).expect(200)).body.can.decide).toBe(false);
    await hrManager.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve' }).expect(200);
    const atUnits = (await ceo.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(atUnits.currentStep).toBe('clearance');
    expect(atUnits.waitingOn.map((p: { id: string }) => p.id).sort()).toEqual([salesHead.id, treasury.id, warehouse.id, it_.id].sort());
    // The page names each signer only the units their own signature covers, not every unit still left.
    const units = atUnits.steps.find((s: { step: string }) => s.step === 'clearance').parts as { key: string; signed: unknown; approvers: { id: string }[] }[];
    const covers = (id: string) => partsToSign(units, id).map((p) => p.key);
    expect(covers(treasury.id)).toEqual(['treasury']);
    expect(covers(it_.id)).toEqual(['it', 'assets']);
    expect(covers(ceo.id)).toEqual([]);
    // Units only approve here; a debt goes in the note.
    await treasury.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'reject', comment: 'x' }).expect(400);
    await warehouse.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve', comment: 'یک دریل تحویل نشده' }).expect(200);
    // One person holding two units (IT and assets) signs both at once.
    const afterIt = (await it_.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve' }).expect(200)).body;
    const parts = afterIt.steps.find((s: { step: string }) => s.step === 'clearance').parts;
    expect(parts.filter((p: { signed: unknown }) => p.signed).map((p: { key: string }) => p.key).sort()).toEqual(['assets', 'it', 'warehouse']);
    expect(partsToSign(parts, it_.id)).toEqual([]);
    expect(parts.find((p: { key: string }) => p.key === 'warehouse').signed.comment).toBe('یک دریل تحویل نشده');
    // The last two sign at the same moment; it moves on once.
    await Promise.all([
      treasury.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve' }),
      salesHead.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve' }),
    ]);
    const atWork = (await hrManager.agent.get(`/api/hr/cases/${exitId}`).expect(200)).body;
    expect(atWork).toMatchObject({ currentStep: 'work', waitingOnMe: true });
    expect((await historyOf(exitId)).filter((e) => e.startsWith('approved:clearance'))).toHaveLength(5);
  });

  it('HR writes the work days, finance the amount, the CEO the payment', async () => {
    await hrManager.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve', fields: { fromDate: '1400/01/15', toDate: '1405/10/30', workDays: 30, leaveDays: 4 } }).expect(200);
    await finance.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve', fields: { settlement: 0 } }).expect(400);
    await finance.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'approve', fields: { settlement: 420_000_000 } }).expect(200);
    const back = (await ceo.agent.post(`/api/hr/cases/${exitId}/decision`).send({ decision: 'return', comment: 'دریل کسر شود' }).expect(200)).body;
    expect(back.status).toBe('returned');
    // The sender sends it again; it starts its way again, HR first.
    const again = (await salesHead.agent.put(`/api/hr/cases/${exitId}`).send({ form: 'exit', data: { jobTitle: 'کارشناس فروش', lastDay: '1405/10/30', note: 'دریل کسر شود' } }).expect(200)).body;
    expect(again).toMatchObject({ status: 'pending', currentStep: 'hr' });
    expect(again.stepData.finance.settlement).toBe(420_000_000);
  });

  it('a handover: the colleague signs it themselves, then the receiver’s head and HR; it shows on the clearance', async () => {
    const created = (
      await salesHead.agent
        .post('/api/hr/cases')
        .send({ form: 'handover', subjectId: seller.id, data: { receiverId: designer.id, files: [{ name: 'گزارش فروش ماهانه', place: 'درایو مشترک' }], accounts: 'راهکاران، ایمیل' } })
        .expect(201)
    ).body;
    expect(created).toMatchObject({ currentStep: 'giver', names: { receiverId: expect.stringContaining('x.designer') } });
    expect(created.waitingOn.map((p: { id: string }) => p.id)).toEqual([seller.id]);
    // The receiver reads it.
    await designer.agent.get(`/api/hr/cases/${created.id}`).expect(200);
    await seller.agent.post(`/api/hr/cases/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    const atHead = (await designHead.agent.get(`/api/hr/cases/${created.id}`).expect(200)).body;
    expect(atHead.currentStep).toBe('receiverHead');
    expect(atHead.related.map((r: { id: string }) => r.id)).toEqual([exitId]);
    await designHead.agent.post(`/api/hr/cases/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    const done = (await hrManager.agent.post(`/api/hr/cases/${created.id}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(done.status).toBe('done');
    const exit = (await hrManager.agent.get(`/api/hr/cases/${exitId}`).expect(200)).body;
    expect(exit.related).toEqual([expect.objectContaining({ id: created.id, form: 'handover', status: 'done' })]);
  });
});

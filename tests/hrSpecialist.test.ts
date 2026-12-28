import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const MONTH = toJalali(new Date(), 'jYYYY/jMM');

describe('«کارشناس اداری و منابع انسانی»: prepares requests, sees no salary, signs nothing', () => {
  let admin: Agent;
  let hr: Person;
  let head: Person;
  let seller: Person;
  let specialist: Person;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const role = (await admin.post('/api/roles').send({ name: 'کارشناس منابع انسانی', description: '', permissions: ['hr.prepare'] }).expect(201)).body;
    hr = await createEmployee(admin, { username: 's.hr', department: 'd' });
    const finance = await createEmployee(admin, { username: 's.finance', department: 'd' });
    head = await createEmployee(admin, { username: 's.head', department: SALES });
    seller = await createEmployee(admin, { username: 's.seller', department: SALES });
    specialist = await createEmployee(admin, { username: 's.specialist', department: 'd', role: role.id });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, finance, head, seller, specialist].map((p) => p.id) }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: { deputies: [], hrManagerIds: [hr.id], financeManagerIds: [finance.id], paymentIds: [finance.id], ceoIds: [hr.id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
    await admin.put('/api/hr/cases/settings').send({ treasuryIds: [], warehouseIds: [], itIds: [], assetsIds: [], psychologistIds: [], committeeIds: [hr.id] }).expect(200);
  });
  afterAll(() => pool.end());

  const training = { department: SALES, items: [{ title: 'اکسل', reason: 'گزارش‌ها', people: 'کارشناسان' }] };
  const send = (by: Person, form: string, data: Record<string, unknown>, subjectId?: string) => by.agent.post('/api/hr/cases').send({ form, data, subjectId });
  const listed = async (by: Person) => (await by.agent.get('/api/hr/cases').expect(200)).body.cases.map((c: { id: string }) => c.id);

  it('reads the managers’ forms and sends one for any unit, without signing or cancelling', async () => {
    const theirs = (await send(head, 'training', training).expect(201)).body.id;
    expect(await listed(specialist)).toContain(theirs);
    const { can } = (await specialist.agent.get(`/api/hr/cases/${theirs}`).expect(200)).body;
    expect(can).toEqual({ decide: false, decisions: [], edit: false, cancel: false });
    await specialist.agent.post(`/api/hr/cases/${theirs}/decision`).send({ decision: 'approve' }).expect(403);
    await specialist.agent.post(`/api/hr/cases/${theirs}/cancel`).send({ comment: 'نه' }).expect(403);
    // One they send still passes by the unit's head.
    expect((await send(specialist, 'training', training).expect(201)).body.currentStep).toBe('head');
  });

  it('neither sees nor sends a salary change', async () => {
    const data = { jobTitle: 'کارشناس', managerNote: 'خوب' };
    const { id } = (await send(head, 'salary', data, seller.id).expect(201)).body;
    expect(await listed(hr)).toContain(id);
    expect(await listed(specialist)).not.toContain(id);
    await specialist.agent.get(`/api/hr/cases/${id}`).expect(404);
    await send(specialist, 'salary', data, seller.id).expect(403);
    const { forms } = (await specialist.agent.get('/api/hr/cases/summary').expect(200)).body;
    expect(forms.map((f: { id: string }) => f.id)).not.toContain('salary');
    expect(forms.map((f: { id: string }) => f.id)).toContain('transfer');
  });

  it('a form made in the builder can be kept from them too', async () => {
    const formId = (await hr.agent.post('/api/hr/forms').send({ label: 'ارزیابی' }).expect(201)).body.id;
    const { def, draftAt } = (await hr.agent.get(`/api/hr/forms/${formId}`).expect(200)).body;
    const ready = { ...def, starters: { who: 'managers' }, confidential: true, hint: 'نمونه', fields: [{ fields: [{ key: 'note', label: 'شرح', type: 'text', required: true }] }] };
    await hr.agent.put(`/api/hr/forms/${formId}/draft`).send({ def: ready, draftAt }).expect(200);
    await hr.agent.post(`/api/hr/forms/${formId}/publish`).send({ to: 'everyone', version: 1 }).expect(200);
    const { id } = (await send(head, formId, { note: 'x' }).expect(201)).body;
    await hr.agent.get(`/api/hr/cases/${id}`).expect(200);
    await specialist.agent.get(`/api/hr/cases/${id}`).expect(404);
  });

  it('reads the advances and closes their list, without approving one', async () => {
    const { id } = (await seller.agent.post('/api/hr/requests').send({ form: 'advance', amount: 10_000_000, month: MONTH, deductMonth: MONTH, note: '' }).expect(201)).body;
    expect((await specialist.agent.get(`/api/hr/requests/${id}`).expect(200)).body.can).toMatchObject({ decide: false, cancel: false });
    await specialist.agent.post(`/api/hr/requests/${id}/decision`).send({ decision: 'approve' }).expect(403);
    await hr.agent.post(`/api/hr/requests/${id}/decision`).send({ decision: 'approve' }).expect(200);
    const summary = (await specialist.agent.get('/api/hr/summary').expect(200)).body;
    expect(summary).toMatchObject({ canManage: false, canPrepareList: true, seesRatings: false, canBuildForms: false, seesLists: true, pool: 1 });
    const list = (await specialist.agent.post('/api/hr/batches').send({}).expect(201)).body;
    expect(list).toMatchObject({ status: 'finance', can: { approve: false, pay: false } });
    await specialist.agent.post(`/api/hr/batches/${list.id}/approve`).send({}).expect(403);
  });

  it('changes no setting of the section', async () => {
    await specialist.agent.get('/api/hr/cases/settings').expect(404);
    await specialist.agent.put('/api/hr/cases/settings').send({ committeeIds: [specialist.id] }).expect(403);
    await specialist.agent.get('/api/hr/ratings').expect(404);
  });
});

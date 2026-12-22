import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { hrCases, processForms, processFormVersions } from '../server/db/schema';
import { loadForms } from '../server/processForms';
import { CODED_FORM_IDS } from '../shared/codedForms';
import { CASE_FORM_IDS, CASE_FORMS, type CaseFormDef } from '../shared/hrCases';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';

describe('the versions of the forms', () => {
  let admin: Agent;
  let hr: Person;
  let head: Person;
  const send = async (title: string) =>
    (await head.agent.post('/api/hr/cases').send({ form: 'training', data: { department: SALES, items: [{ title, reason: 'نیاز' }] } }).expect(201)).body;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    hr = await createEmployee(admin, { username: 'v.hr', department: 'd' });
    head = await createEmployee(admin, { username: 'v.head', department: SALES });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr.id, head.id] }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: { deputies: [], hrManagerIds: [hr.id], financeManagerIds: [], paymentIds: [], ceoIds: [] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
  });
  afterAll(() => pool.end());

  it('puts the forms the portal ships with in the database once, as version 1', async () => {
    // Several pages open at the same moment on a new installation.
    await db.delete(processForms);
    const books = await Promise.all([loadForms(), loadForms(), loadForms()]);
    for (const book of books) expect(book.ids().map((id) => `${id}@${book.startable(id, false)?.version}`)).toEqual([...CASE_FORM_IDS, ...CODED_FORM_IDS].map((id) => `${id}@1`));
    expect(await db.select().from(processFormVersions)).toHaveLength(CASE_FORM_IDS.length + CODED_FORM_IDS.length);
    expect(books[0].startable('exit', false)?.def).toEqual(CASE_FORMS.exit);
  });

  it('a request keeps to the version it started with; new ones start on the newest published one', async () => {
    const old = await send('اکسل');
    expect(old).toMatchObject({ formVersion: 1, currentStep: 'hr' });

    // Version 2: another name, one more field, and the unit's head no longer signs. A draft changes nothing.
    const v2: CaseFormDef = {
      ...CASE_FORMS.training,
      revision: '02',
      label: 'درخواست آموزش',
      fields: [...CASE_FORMS.training.fields, { fields: [{ key: 'budget', label: 'هزینه', type: 'rial' }] }],
      steps: [{ key: 'training', label: 'تأیید مسئول آموزش', signer: 'مسئول آموزش', who: ['hr'], decisions: ['approve', 'return'] }],
    };
    await db.insert(processFormVersions).values({ formId: 'training', version: 2, definition: v2 });
    expect((await head.agent.get('/api/hr/cases/summary').expect(200)).body.forms[0].label).toBe('آموزش واحدی');
    await db.update(processFormVersions).set({ status: 'published', publishedAt: new Date() }).where(eq(processFormVersions.version, 2));
    expect((await head.agent.get('/api/hr/cases/summary').expect(200)).body.forms[0].label).toBe('درخواست آموزش');

    const fresh = await send('مذاکره');
    expect(fresh).toMatchObject({ formVersion: 2, formRevision: '02', currentStep: 'training', number: expect.stringMatching(/\/002$/) });

    const list = (await hr.agent.get('/api/hr/cases').expect(200)).body;
    expect(Object.keys(list.forms).sort()).toEqual(['training@1', 'training@2']);
    expect(list.cases.map((c: { steps: { step: string }[] }) => c.steps.map((s) => s.step))).toEqual([['training'], ['head', 'hr']]);
    const detail = (await hr.agent.get(`/api/hr/cases/${old.id}`).expect(200)).body;
    expect(detail.def.label).toBe('آموزش واحدی');

    // The old one comes back, is corrected and ends, all on version 1.
    await hr.agent.post(`/api/hr/cases/${old.id}/decision`).send({ decision: 'return', comment: 'کامل کنید' }).expect(200);
    const again = (await head.agent.put(`/api/hr/cases/${old.id}`).send({ form: 'training', data: { department: SALES, items: [{ title: 'اکسل', reason: 'گزارش' }], budget: 5 } }).expect(200)).body;
    expect(again).toMatchObject({ formVersion: 1, currentStep: 'hr' });
    expect(again.data).not.toHaveProperty('budget');
    expect((await hr.agent.post(`/api/hr/cases/${old.id}/decision`).send({ decision: 'approve' }).expect(200)).body.status).toBe('done');
    expect((await hr.agent.post(`/api/hr/cases/${fresh.id}/decision`).send({ decision: 'approve' }).expect(200)).body.status).toBe('done');
    expect((await db.select().from(hrCases)).map((c) => c.formVersion).sort()).toEqual([1, 2]);
  });
});

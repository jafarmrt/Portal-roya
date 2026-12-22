import fs from 'fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { removeUnsentCaseFiles } from '../server/processFiles';
import { processCaseReminders } from '../server/routes/hrCases';
import { db, pool } from '../server/db/index';
import { hrCases, notifications, processFiles, processForms, processFormVersions } from '../server/db/schema';
import { CASE_FORMS, type CaseField, type CaseFormDef, checkValues, conditionHolds, shownFields, valueProblems } from '../shared/hrCases';
import { blankForm, formProblems } from '../shared/processForms';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const DESIGN = 'طراحی';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const EXPENSES: CaseField = {
  key: 'expenses',
  label: 'هزینه‌ها',
  type: 'rows',
  required: true,
  sum: 'amount',
  columns: [
    { key: 'about', label: 'شرح', type: 'text', required: true },
    { key: 'amount', label: 'مبلغ', type: 'rial', required: true },
  ],
};
const LIMIT = 50_000_000;

describe('the new kinds of fields and conditions (shared)', () => {
  const ctx = { departments: [SALES], hasPerson: () => true };
  const fields: CaseField[] = [
    { key: 'why', label: 'برای چه', type: 'select', required: true, options: ['نمایشگاه', 'سایر'] },
    { key: 'note', label: 'توضیح', type: 'textarea', required: true, showIf: { field: 'why', op: 'is', value: 'سایر' } },
    { key: 'urgent', label: 'فوری', type: 'bool', required: true },
  ];

  it('asks for a conditional field only when its condition holds, and drops what a hidden one held', () => {
    expect(checkValues(fields, { why: 'نمایشگاه', note: 'مانده از قبل', urgent: false }, ctx)).toEqual({ values: { why: 'نمایشگاه', urgent: false } });
    expect(valueProblems(fields, { why: 'سایر' }, ctx).map((p) => p.path)).toEqual(['note', 'urgent']);
    expect(checkValues(fields, { why: 'نمایشگاه', urgent: 'بله' }, ctx)).toHaveProperty('error');
    // A field that hangs on a hidden one is hidden too.
    const chain: CaseField[] = [...fields, { key: 'more', label: 'بیشتر', type: 'text', showIf: { field: 'note', op: 'not', value: 'x' } }];
    expect(shownFields(chain, { why: 'نمایشگاه' }).map((f) => f.key)).toEqual(['why', 'urgent']);
  });

  it('compares the total of a table', () => {
    const rows = (...amounts: number[]) => ({ expenses: amounts.map((amount) => ({ about: 'x', amount })) });
    const above = { field: 'expenses', op: 'gt' as const, value: 100 };
    expect(conditionHolds(above, [EXPENSES], rows(60, 41))).toBe(true);
    expect(conditionHolds(above, [EXPENSES], rows(60, 40))).toBe(false);
    expect(conditionHolds(above, [EXPENSES], {})).toBe(false);
  });

  it('the forms the portal ships with, a blank one and the first draft pass the checks for publishing', () => {
    const at = { roles: [], departments: [SALES] };
    for (const def of Object.values(CASE_FORMS)) expect(formProblems(def, at), def.id).toEqual([]);
    expect(formProblems(blankForm('form-x', 'نمونه'), at)).toEqual([]);
    const json = /'(\{.*\})'::jsonb/.exec(fs.readFileSync('drizzle/0085_form_builder.sql', 'utf8'))![1];
    expect(formProblems(JSON.parse(json) as CaseFormDef, at)).toEqual([]);
  });

  it('points out what keeps a form from being published, where it is', () => {
    const base = blankForm('form-x', 'نمونه');
    const at = (def: CaseFormDef) => formProblems(def, { roles: [], departments: [SALES] }).map((p) => p.at);
    expect(at({ ...base, steps: [] })).toEqual(['path']);
    expect(at({ ...base, starters: { who: 'units', units: [] } })).toEqual(['starters']);
    const [step] = base.steps;
    expect(at({ ...base, steps: [{ ...step, who: ['role:gone'] }] })).toEqual([`step:${step.key}`]);
    expect(at({ ...base, steps: [{ ...step, when: { field: 'gone', op: 'gt', value: 1 } }] })).toEqual([`step:${step.key}`]);
    // A condition reads only from above, so a form is answered from top to bottom.
    expect(at({ ...base, fields: [{ fields: [fields[1], fields[0]] }] })).toEqual(['field:note']);
  });
});

describe('«فرم‌ساز»', () => {
  let admin: Agent;
  let hr: Person;
  let head: Person;
  let seller: Person;
  let designer: Person;
  let ceo: Person;
  let cashier: Person;
  let formId: string;
  let roleId: string;
  let draftAt: string | null = null;

  const definition = (): CaseFormDef => ({
    ...blankForm(formId, 'هزینه‌های بدون فاکتور'),
    code: 'F-FI-011',
    fields: [{ fields: [EXPENSES, { key: 'receipts', label: 'رسید', type: 'file', maxFiles: 2 }] }],
    steps: [
      { key: 'head', label: 'تأیید مدیر واحد', signer: 'مدیر واحد', who: ['head'], decisions: ['approve', 'reject', 'return'] },
      { key: 'ceo', label: 'تصویب', signer: 'مدیرعامل', who: ['ceo'], decisions: ['approve', 'reject'], when: { field: 'expenses', op: 'gt', value: LIMIT } },
      { key: 'pay', label: 'پرداخت', signer: 'صندوق', who: [`role:${roleId}`], decisions: ['approve'], approveLabel: 'پرداخت شد', fields: [{ fields: [{ key: 'doc', label: 'شمارهٔ سند', type: 'text', required: true }] }] },
    ],
    starters: { who: 'everyone' },
    remindAfter: 1,
  });
  const saveDraft = async (def: CaseFormDef) => {
    const res = await hr.agent.put(`/api/hr/forms/${formId}/draft`).send({ def, draftAt }).expect(200);
    draftAt = res.body.draftAt;
    return res.body.version as number;
  };
  const send = (from: Person, amount: number, more: object = {}) =>
    from.agent.post('/api/hr/cases').send({ form: formId, data: { expenses: [{ about: 'کرایهٔ وانت', amount }], ...more } });
  const labels = async (p: Person) => (await p.agent.get('/api/hr/cases/summary').expect(200)).body.forms.map((f: CaseFormDef) => f.label);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    hr = await createEmployee(admin, { username: 'b.hr', department: 'd' });
    head = await createEmployee(admin, { username: 'b.head', department: SALES });
    seller = await createEmployee(admin, { username: 'b.seller', department: SALES });
    designer = await createEmployee(admin, { username: 'b.designer', department: DESIGN });
    ceo = await createEmployee(admin, { username: 'b.ceo', department: 'd' });
    cashier = await createEmployee(admin, { username: 'b.cashier', department: 'd' });
    await admin.put('/api/settings/features/hrServices').send({ state: 'on' }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: { deputies: [], hrManagerIds: [hr.id], financeManagerIds: [], paymentIds: [], ceoIds: [ceo.id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designer.id, about: '' }).expect(200);
  });
  afterAll(() => pool.end());

  it('is only for its builders: the holders of the permission and the HR manager', async () => {
    await admin.get('/api/hr/forms').expect(200);
    expect((await hr.agent.get('/api/hr/summary').expect(200)).body.canBuildForms).toBe(true);
    for (const p of [head, seller]) {
      expect((await p.agent.get('/api/hr/summary').expect(200)).body.canBuildForms).toBe(false);
      await p.agent.get('/api/hr/forms').expect(404);
      await p.agent.post('/api/hr/forms').send({ label: 'x' }).expect(404);
      await p.agent.put('/api/hr/forms/roles').send({ roles: [] }).expect(404);
      await p.agent.post('/api/hr/forms/trial').send({ def: {}, requesterId: p.id }).expect(404);
    }
  });

  it('a new form is a draft nobody else sees', async () => {
    formId = (await hr.agent.post('/api/hr/forms').send({ label: 'هزینه‌های بدون فاکتور' }).expect(201)).body.id;
    roleId = (await hr.agent.put('/api/hr/forms/roles').send({ roles: [{ label: 'صندوق', personIds: [cashier.id] }] }).expect(200)).body.roles[0].id;
    await hr.agent.put('/api/hr/forms/roles').send({ roles: [{ label: 'x', personIds: ['nobody'] }] }).expect(400);
    draftAt = (await hr.agent.get(`/api/hr/forms/${formId}`).expect(200)).body.draftAt;
    const stale = draftAt;
    expect(await saveDraft(definition())).toBe(1);
    // Someone else's save in the meantime is not overwritten.
    await admin.put(`/api/hr/forms/${formId}/draft`).send({ def: definition(), draftAt: stale }).expect(409);
    expect(await labels(seller)).toEqual([]);
    await send(seller, 1000).expect(400);
    await hr.agent.put(`/api/hr/forms/${formId}/draft`).send({ def: { ...definition(), steps: [{ key: 'a:b' }] }, draftAt }).expect(400);
  });

  it('a trial run names the people and saves and tells nothing', async () => {
    const before = (await db.select().from(notifications)).length;
    const run = async (amount: number, requester = seller) =>
      (await hr.agent.post('/api/hr/forms/trial').send({ def: definition(), requesterId: requester.id, data: { expenses: [{ about: 'x', amount }] } }).expect(200)).body.steps;
    const small = await run(1000);
    expect(small.map((s: { approvers: { id: string }[] }) => s.approvers.map((a) => a.id))).toEqual([[head.id], [ceo.id], [cashier.id]]);
    expect(small.map((s: { applies: boolean; passes: string | null }) => [s.applies, s.passes])).toEqual([[true, null], [false, 'skip'], [true, null]]);
    expect((await run(LIMIT + 1))[1]).toMatchObject({ applies: true, passes: null });
    // The unit's own head signs by sending.
    expect((await run(1000, head))[0].passes).toBe('self');
    expect(await db.select().from(hrCases)).toHaveLength(0);
    expect(await db.select().from(notifications)).toHaveLength(before);
  });

  it('an unfinished form is not published; a pilot reaches only the pilot group, then everyone', async () => {
    const publish = (to: string, version = 1) => hr.agent.post(`/api/hr/forms/${formId}/publish`).send({ to, version });
    await saveDraft({ ...definition(), steps: [] });
    expect((await publish('pilot').expect(400)).body.error).toContain('مسیر تأیید');
    await saveDraft(definition());
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [seller.id] }).expect(200);
    await publish('pilot').expect(200);
    await publish('pilot').expect(409);
    expect(await labels(seller)).toEqual(['هزینه‌های بدون فاکتور']);
    expect(await labels(designer)).not.toContain('هزینه‌های بدون فاکتور');
    await publish('everyone').expect(200);
    expect(await labels(designer)).toContain('هزینه‌های بدون فاکتور');
    draftAt = null;
  });

  let small: string;
  it('a small request passes the CEO by, who does not read it, and ends with the payment', async () => {
    const file = (await seller.agent.post('/api/hr/cases/files').attach('files', PNG, 'رسید.png').expect(201)).body.files[0];
    await seller.agent.post('/api/hr/cases/files').attach('files', Buffer.from('MZ program'), 'رسید.png').expect(400);
    await designer.agent.get(`/api/hr/cases/files/${file.id}`).expect(404);
    // A file someone else uploaded cannot be pulled into one's own form.
    await send(designer, 1000, { receipts: [file] }).expect(400);
    const created = (await send(seller, 1000, { receipts: [{ id: file.id, name: 'نام ساختگی', size: 1 }] }).expect(201)).body;
    small = created.id;
    expect(created).toMatchObject({ currentStep: 'head', department: SALES, formCode: 'F-FI-011' });
    expect(created.data.receipts).toEqual([file]);
    expect(created.steps.map((s: { skipped: boolean }) => s.skipped)).toEqual([false, true, false]);
    await head.agent.get(`/api/hr/cases/files/${file.id}`).expect(200);
    await designer.agent.get(`/api/hr/cases/files/${file.id}`).expect(404);
    expect((await head.agent.post(`/api/hr/cases/${small}/decision`).send({ decision: 'approve' }).expect(200)).body.currentStep).toBe('pay');
    await ceo.agent.get(`/api/hr/cases/${small}`).expect(404);
    await cashier.agent.post(`/api/hr/cases/${small}/decision`).send({ decision: 'approve' }).expect(400);
    expect((await cashier.agent.post(`/api/hr/cases/${small}/decision`).send({ decision: 'approve', fields: { doc: '۱۲۳' } }).expect(200)).body.status).toBe('done');
    await ceo.agent.get(`/api/hr/cases/${small}`).expect(404);
  });

  it('a large one goes to the CEO; the form’s own reminder days count', async () => {
    const big = (await send(designer, LIMIT + 1).expect(201)).body;
    // The designer heads their unit, so the request is already past it.
    expect(big).toMatchObject({ currentStep: 'ceo', waitingOn: [{ id: ceo.id }] });
    // Sunday 1405/10/06, 10:00: one working day after the Saturday it came.
    await db.update(hrCases).set({ stepSince: new Date('2026-12-26T06:00:00Z') }).where(eq(hrCases.id, big.id));
    expect(await processCaseReminders(new Date('2026-12-27T06:30:00Z'))).toBe(1);
    expect(await processCaseReminders(new Date('2026-12-27T07:30:00Z'))).toBe(0);
  });

  it('a second version leaves the first’s requests as they were; a form in use can be switched off', async () => {
    const waiting = (await send(seller, 2000).expect(201)).body;
    const v2 = definition();
    expect(await saveDraft({ ...v2, steps: [v2.steps[2]] })).toBe(2);
    // The role is still in use by a request on its way and cannot be dropped.
    expect((await hr.agent.put('/api/hr/forms/roles').send({ roles: [] }).expect(400)).body.error).toContain('صندوق');
    await hr.agent.post(`/api/hr/forms/${formId}/publish`).send({ to: 'everyone', version: 2 }).expect(200);
    expect((await send(seller, 3000).expect(201)).body).toMatchObject({ formVersion: 2, currentStep: 'pay' });
    expect((await head.agent.get(`/api/hr/cases/${waiting.id}`).expect(200)).body).toMatchObject({ formVersion: 1, currentStep: 'head' });
    await hr.agent.put(`/api/hr/forms/${formId}/state`).send({ state: 'off' }).expect(200);
    await send(seller, 1000).expect(400);
    await head.agent.post(`/api/hr/cases/${waiting.id}/decision`).send({ decision: 'return', comment: 'رسید؟' }).expect(200);
    await seller.agent.put(`/api/hr/cases/${waiting.id}`).send({ form: formId, data: { expenses: [{ about: 'x', amount: 5 }] } }).expect(200);
  });

  it('a draft is thrown away, and a never published form with it; a form can start as a copy', async () => {
    const copy = (await hr.agent.post('/api/hr/forms').send({ label: 'کپی', copyOf: 'exit' }).expect(201)).body.id;
    expect((await hr.agent.get(`/api/hr/forms/${copy}`).expect(200)).body).toMatchObject({ label: 'کپی', code: '', steps: 6, published: null });
    expect((await hr.agent.delete(`/api/hr/forms/${copy}/draft`).expect(200)).body).toEqual({ removed: true });
    expect(await db.select().from(processForms).where(eq(processForms.id, copy))).toHaveLength(0);
    await hr.agent.delete(`/api/hr/forms/${formId}/draft`).expect(404);
    expect(await db.select().from(processFormVersions).where(eq(processFormVersions.formId, formId))).toHaveLength(2);
  });

  it('files of a form never sent are removed after two days', async () => {
    const file = (await seller.agent.post('/api/hr/cases/files').attach('files', PNG, 'a.png').expect(201)).body.files[0];
    expect(await removeUnsentCaseFiles()).toBe(0);
    expect(await removeUnsentCaseFiles(new Date(Date.now() + 3 * 86_400_000))).toBe(1);
    expect((await db.select().from(processFiles)).map((f) => f.id)).not.toContain(file.id);
  });
});

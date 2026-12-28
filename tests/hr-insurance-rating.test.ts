import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { hrRatings, hrRequests, hrRequestViews } from '../server/db/schema';
import { hrSettings, orgStructure } from '../shared/hrServices';
import { isValidNationalId, isValidSheba, normalizeSheba } from '../shared/hrInsurance';
import { ratingOpen, tallyRatings } from '../shared/hrRating';
import { createEmployee, pathFor, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

// Made-up numbers whose check digits hold; no real person's.
const ID_SELF = '0012345679';
const ID_SPOUSE = '0023456787';
const ID_CHILD = '0034567895';
const SHEBA = 'IR062960000000100324200001';

const person = (nationalId: string, extra: Record<string, unknown> = {}) => ({
  fatherName: 'علی',
  nationalId,
  issuePlace: 'تهران',
  idNumber: '123',
  birthDate: '1365/04/20',
  plan: 'طرح ۲',
  ...extra,
});
const insurance = (extra: Record<string, unknown> = {}) => ({
  form: 'insurance',
  ...person(ID_SELF),
  accountNumber: '۱۲۳۴۵۶۷۸۹',
  sheba: SHEBA,
  dependents: [
    { name: 'همسر نمونه', relation: 'همسر', ...person(ID_SPOUSE, { fatherName: 'حسن' }) },
    { name: 'فرزند نمونه', relation: 'فرزند', ...person(ID_CHILD, { birthDate: '1395/01/01' }) },
  ],
  consent: true,
  ...extra,
});

describe('بیمهٔ تکمیلی و امتیاز رضایت: the rules (shared)', () => {
  it('checks national IDs and Sheba numbers, Persian digits included', () => {
    expect(isValidNationalId(ID_SELF)).toBe(true);
    expect(isValidNationalId('۰۰۱۲۳۴۵۶۷۹')).toBe(true);
    expect(isValidNationalId('0012345678')).toBe(false);
    expect(isValidNationalId('1111111111')).toBe(false);
    expect(isValidSheba(SHEBA)).toBe(true);
    expect(isValidSheba('062960000000100324200001')).toBe(true);
    expect(isValidSheba('IR062960000000100324200002')).toBe(false);
    expect(normalizeSheba('ir06 2960 0000 0010 0324 2000 01')).toBe(SHEBA);
  });
  it('sends insurance to HR only, and keeps the plans HR sets', () => {
    expect(pathFor('insurance', orgStructure({ hrManagerIds: ['h'] }), 'فروش', { 'فروش': 'head' })).toEqual(['hr']);
    expect(hrSettings({}).insurancePlans).toEqual([]);
    expect(hrSettings({ insurancePlans: [' طرح ۱ ', 'طرح ۱', '', 'طرح ۲'] }).insurancePlans).toEqual(['طرح ۱', 'طرح ۲']);
  });
  it('tallies ratings and closes them after the window', () => {
    expect(tallyRatings([5, 4, 3, 5])).toMatchObject({ count: 4, average: 4.3, satisfied: 75, scores: { 5: 2, 4: 1, 3: 1, 2: 0, 1: 0 } });
    expect(tallyRatings([])).toMatchObject({ count: 0, average: null, satisfied: null });
    const now = new Date('2026-12-09T10:00:00Z');
    expect(ratingOpen('done', new Date('2026-12-01T10:00:00Z'), now)).toBe(true);
    expect(ratingOpen('done', new Date('2026-10-01T10:00:00Z'), now)).toBe(false);
    expect(ratingOpen('cancelled', now, now)).toBe(false);
  });
});

describe('بیمهٔ تکمیلی (F-HR-032) and the satisfaction rating', () => {
  let admin: Agent;
  let hrExpert: Person;
  let hrManager: Person;
  let seller: Person;
  let salesHead: Person;
  let other: Person;

  const orgBody = (plans: string[] = ['طرح ۱', 'طرح ۲']) => ({
    org: { deputies: [], hrManagerIds: [hrManager.id], financeManagerIds: [], paymentIds: [], ceoIds: [] },
    hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3, insurancePlans: plans },
  });

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const role = (await admin.post('/api/roles').send({ name: 'کارشناس اداری', description: '', permissions: ['hr.manage'] }).expect(201)).body;
    hrExpert = await createEmployee(admin, { username: 'ins.expert', department: 'd', role: role.id });
    hrManager = await createEmployee(admin, { username: 'ins.manager', department: 'd' });
    seller = await createEmployee(admin, { username: 'ins.seller', department: 'فروش' });
    salesHead = await createEmployee(admin, { username: 'ins.head', department: 'فروش' });
    other = await createEmployee(admin, { username: 'ins.other', department: 'فروش' });
    await admin.put(`/api/department_pages/${encodeURIComponent('فروش')}`).send({ headId: salesHead.id, about: '' }).expect(200);
    await hrExpert.agent.put('/api/hr/settings').send(orgBody()).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hrExpert, hrManager, seller, salesHead, other].map((p) => p.id) }).expect(200);
  });
  afterAll(() => pool.end());

  it('keeps the insurance plans in the settings and offers them on the form', async () => {
    expect((await hrExpert.agent.get('/api/hr/settings').expect(200)).body.hr.insurancePlans).toEqual(['طرح ۱', 'طرح ۲']);
    const summary = (await seller.agent.get('/api/hr/summary').expect(200)).body;
    expect(summary.insurancePlans).toEqual(['طرح ۱', 'طرح ۲']);
    expect(summary.forms.insurance.blocked).toBeNull();
    const preview = (await seller.agent.get('/api/hr/preview?form=insurance').expect(200)).body.steps;
    expect(preview.map((s: { step: string }) => s.step)).toEqual(['hr']);
    expect(preview[0].approvers[0].id).toBe(hrManager.id);
  });

  it('checks every field: national IDs, Sheba, the plans, no one twice, the authorisation', async () => {
    const bad = async (body: Record<string, unknown>, text: string) => {
      const res = await seller.agent.post('/api/hr/requests').send(insurance(body)).expect(400);
      expect(res.body.error).toContain(text);
    };
    await bad({ nationalId: '0012345678' }, 'کد ملی');
    await bad({ sheba: 'IR062960000000100324200002' }, 'شبا');
    await bad({ plan: 'طرح طلایی' }, 'طرح');
    await bad({ consent: false }, 'وکالت');
    await bad({ dependents: [{ name: 'تکراری', relation: 'فرزند', ...person(ID_SELF) }] }, 'دو بار');
    await bad(
      {
        dependents: [
          { name: 'پدر یک', relation: 'پدر', ...person(ID_SPOUSE) },
          { name: 'پدر دو', relation: 'پدر', ...person(ID_CHILD) },
        ],
      },
      'پدر',
    );
  });

  let insuranceId: string;
  it('a colleague enrols their family; it goes to HR, and the unit head does not read it', async () => {
    const created = (await seller.agent.post('/api/hr/requests').send(insurance()).expect(201)).body;
    insuranceId = created.id;
    expect(created).toMatchObject({ form: 'insurance', status: 'pending', currentStep: 'hr', amount: 0, formCode: 'F-HR-032' });
    const row = (await db.select().from(hrRequests).where(eq(hrRequests.id, insuranceId)))[0];
    const data = row.data as Record<string, unknown>;
    // Persian digits are kept as Latin, and the authorisation's time is recorded.
    expect(data.accountNumber).toBe('123456789');
    expect(data.consentAt).toEqual(expect.any(String));
    expect((data.dependents as unknown[]).length).toBe(2);
    await salesHead.agent.get(`/api/hr/requests/${insuranceId}`).expect(404);
    await other.agent.get(`/api/hr/requests/${insuranceId}`).expect(404);
    // One form at a time.
    const again = await seller.agent.post('/api/hr/requests').send(insurance()).expect(400);
    expect(again.body.error).toContain('بیمهٔ تکمیلی قبلی');
    expect((await seller.agent.get('/api/hr/summary').expect(200)).body.forms.insurance.blocked).toContain('بیمهٔ تکمیلی قبلی');
  });

  it('opening it is recorded for HR to read, once a visit; lists leave the national IDs out', async () => {
    const listed = (await hrManager.agent.get('/api/hr/requests').expect(200)).body.requests.find((r: { id: string }) => r.id === insuranceId);
    expect(listed.data).toEqual({ dependents: [{}, {}] });
    // The colleague's own opening is not recorded, and they are not shown the list.
    const own = (await seller.agent.get(`/api/hr/requests/${insuranceId}`).expect(200)).body;
    expect(own.data.nationalId).toBe(ID_SELF);
    expect(own.views).toBeNull();
    expect(await db.select().from(hrRequestViews)).toHaveLength(0);

    await hrManager.agent.get(`/api/hr/requests/${insuranceId}`).expect(200);
    const again = (await hrManager.agent.get(`/api/hr/requests/${insuranceId}`).expect(200)).body;
    expect(again.data.nationalId).toBe(ID_SELF);
    expect(again.views).toEqual([expect.objectContaining({ name: expect.any(String), at: expect.any(String) })]);

    // Coming back after the visit is a new line.
    await db.update(hrRequestViews).set({ lastAt: new Date(Date.now() - 60 * 60_000) });
    expect((await hrManager.agent.get(`/api/hr/requests/${insuranceId}`).expect(200)).body.views).toHaveLength(2);
  });

  it('cannot be rated while it is on its way', async () => {
    expect((await seller.agent.get(`/api/hr/requests/${insuranceId}/rating`).expect(200)).body).toEqual({ canRate: false, rating: null });
    await seller.agent.put(`/api/hr/requests/${insuranceId}/rating`).send({ score: 5 }).expect(400);
  });

  it('HR returns it for a fix; the colleague corrects it and HR registers it', async () => {
    await hrManager.agent.post(`/api/hr/requests/${insuranceId}/decision`).send({ decision: 'return', comment: 'طرح فرزند را ببینید' }).expect(200);
    const fixed = insurance({ dependents: [{ name: 'فرزند نمونه', relation: 'فرزند', ...person(ID_CHILD, { plan: 'طرح ۱' }) }], comment: 'همسر بیمهٔ خودش را دارد' });
    await seller.agent.put(`/api/hr/requests/${insuranceId}`).send(fixed).expect(200);
    const done = (await hrManager.agent.post(`/api/hr/requests/${insuranceId}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(done.status).toBe('done');
  });

  it('the colleague rates it with one tap, adds a comment, and only they can', async () => {
    expect((await seller.agent.get('/api/hr/ratings/mine').expect(200)).body).toEqual({ scores: {}, pending: [insuranceId] });
    await hrManager.agent.put(`/api/hr/requests/${insuranceId}/rating`).send({ score: 1 }).expect(403);
    await seller.agent.put(`/api/hr/requests/${insuranceId}/rating`).send({ score: 6 }).expect(400);
    const first = (await seller.agent.put(`/api/hr/requests/${insuranceId}/rating`).send({ score: 4 }).expect(200)).body;
    expect(first).toMatchObject({ canRate: true, rating: { score: 4, comment: '' } });
    await seller.agent.put(`/api/hr/requests/${insuranceId}/rating`).send({ score: 5, comment: 'سریع و بی‌دردسر' }).expect(200);
    expect((await db.select().from(hrRatings)).length).toBe(1);
    expect((await seller.agent.get('/api/hr/ratings/mine').expect(200)).body).toEqual({ scores: { [insuranceId]: 5 }, pending: [] });
  });

  it('HR reads the ratings together, without names; others cannot', async () => {
    await seller.agent.get('/api/hr/ratings').expect(404);
    const report = (await hrManager.agent.get('/api/hr/ratings').expect(200)).body;
    expect(report.total).toMatchObject({ count: 1, average: 5, satisfied: 100 });
    expect(report.byForm).toEqual([{ form: 'insurance', tally: expect.objectContaining({ count: 1 }) }]);
    expect(report.comments).toEqual([{ score: 5, comment: 'سریع و بی‌دردسر', form: 'insurance', month: expect.stringMatching(/^\d{4}\/\d{2}$/) }]);
    expect(JSON.stringify(report)).not.toContain(seller.id);
    expect((await hrExpert.agent.get('/api/hr/ratings').expect(200)).body.total.count).toBe(1);
  });

  it('closes the rating after the window', async () => {
    await db.update(hrRequests).set({ updatedAt: new Date(Date.now() - 40 * 86_400_000) }).where(eq(hrRequests.id, insuranceId));
    expect((await seller.agent.get(`/api/hr/requests/${insuranceId}/rating`).expect(200)).body).toMatchObject({ canRate: false, rating: { score: 5 } });
    await seller.agent.put(`/api/hr/requests/${insuranceId}/rating`).send({ score: 1 }).expect(400);
  });

  it('with no plans set, the plan is typed by hand', async () => {
    await hrExpert.agent.put('/api/hr/settings').send(orgBody([])).expect(200);
    const created = await other.agent.post('/api/hr/requests').send(insurance({ dependents: [], plan: 'طرح پایه' })).expect(201);
    expect(created.body.status).toBe('pending');
    const missing = await salesHead.agent.post('/api/hr/requests').send(insurance({ dependents: [], plan: '' })).expect(400);
    expect(missing.body.error).toContain('طرح');
  });
});

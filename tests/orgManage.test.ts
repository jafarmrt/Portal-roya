import { and, eq, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { meetings, notifications, orgAssignments, settings } from '../server/db/schema';
import { loadOrg } from '../server/org';
import { tellVacancies, vacancies } from '../server/orgVacancies';
import { suggestJob, BUILT_IN_ORG_ROLES } from '../shared/org';
import { type CaseFormDef, CASE_FORMS } from '../shared/hrCases';
import { formRoleIds, pathRoles } from '../shared/orgPaths';
import { formProblems } from '../shared/processForms';
import { toJalali } from '../shared/jalali';
import type { Permission } from '../shared/permissions';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const STORE = 'انبار';
const BRANCH = 'شعبه مشهد';
const today = () => toJalali(new Date());
const inDays = (n: number) => toJalali(new Date(Date.now() + n * 86_400_000));

let admin: Agent;
const people: Record<string, Person> = {};
const id = (name: string) => people[name].id;
const unitId = async (name: string) => (await loadOrg()).unitNamed(name)!.id;
const give = (agent: Agent, body: object) => agent.post('/api/org/assignments').send(body);

beforeAll(async () => {
  await resetDatabase();
  admin = await setupAdmin();
  await admin.put('/api/settings').send({ departments: [SALES, STORE, BRANCH, 'فناوری اطلاعات'] }).expect(200);
  for (const [name, department, position] of [
    ['sara', SALES, 'کارشناس فروش پروژه'],
    ['omid', SALES, 'مدیر فروش'],
    ['reza', STORE, 'انباردار'],
    ['mina', BRANCH, 'کارشناس فروش'],
    ['nima', SALES, 'کارشناس'],
  ] as const) {
    people[name] = await createEmployee(admin, { username: `m.${name}`, department });
    await admin.patch(`/api/employees/${people[name].id}`).send({ position }).expect(200);
  }
});
afterAll(() => pool.end());

describe('giving and taking roles', () => {
  it('is for the admin and HR, and shows in what the colleague is', async () => {
    await give(people.sara.agent, { personIds: [id('sara')], roleId: 'sales-project' }).expect(403);
    await give(admin, { personIds: [id('sara'), id('nima')], roleId: 'sales-project' }).expect(201);
    await give(admin, { personIds: [id('sara')], roleId: 'sales-project' }).expect(409);
    await give(admin, { personIds: [id('sara')], roleId: 'marketing', isPrimary: true }).expect(201);
    const me = await people.sara.agent.get('/api/auth/me').expect(200);
    expect(me.body.user.orgRoles.map((r: { roleId: string; isPrimary: boolean }) => [r.roleId, r.isPrimary])).toEqual([['marketing', true], ['sales-project', false]]);
  });

  it('passes a role with one holder on, today or on a later day', async () => {
    const unit = await unitId(SALES);
    await give(admin, { personIds: [id('omid')], roleId: 'unit-head', unitId: unit }).expect(201);
    await give(admin, { personIds: [id('nima')], roleId: 'unit-head', unitId: unit, fromDate: inDays(3) }).expect(201);
    let org = await loadOrg();
    expect(org.headOf(SALES)).toBe(id('omid'));
    expect(org.assignments.filter((a) => a.roleId === 'unit-head').map((a) => [a.personId, a.toDate])).toEqual([[id('omid'), inDays(2)], [id('nima'), null]]);
    org = await loadOrg(new Date(Date.now() + 3 * 86_400_000));
    expect(org.headOf(SALES)).toBe(id('nima'));
    // Someone else from today: the one waiting to begin gives way as well.
    await give(admin, { personIds: [id('sara')], roleId: 'unit-head', unitId: unit }).expect(201);
    org = await loadOrg(new Date(Date.now() + 5 * 86_400_000));
    expect(org.headOf(SALES)).toBe(id('sara'));
    const history = await admin.get('/api/org/roles/unit-head/history').expect(200);
    expect(history.body.map((h: { name: string }) => h.name)).toHaveLength(1);
  });

  it('refuses a head of the wrong kind of unit, a past start and an unknown day', async () => {
    const branch = await unitId(BRANCH);
    await give(admin, { personIds: [id('mina')], roleId: 'unit-head', unitId: branch }).expect(400);
    await give(admin, { personIds: [id('mina')], roleId: 'branch-manager' }).expect(400);
    await give(admin, { personIds: [id('mina')], roleId: 'staff', fromDate: inDays(-2) }).expect(400);
    await give(admin, { personIds: [id('mina')], roleId: 'staff', toDate: '1405/13/01' }).expect(400);
    await give(admin, { personIds: [id('mina')], roleId: 'branch-manager', unitId: branch }).expect(201);
  });

  it('ends a role now or on a day', async () => {
    const org = (await give(admin, { personIds: [id('reza')], roleId: 'warehouse-keeper' }).expect(201)).body;
    const mine = org.assignments.find((a: { personId: string }) => a.personId === id('reza'));
    await admin.patch(`/api/org/assignments/${mine.id}`).send({ toDate: inDays(-1) }).expect(400);
    await admin.patch(`/api/org/assignments/${mine.id}`).send({ toDate: today() }).expect(200);
    expect((await loadOrg()).holders('warehouse-keeper')).toEqual([id('reza')]);
    expect((await loadOrg(new Date(Date.now() + 86_400_000))).holders('warehouse-keeper')).toEqual([]);
    await admin.delete(`/api/org/assignments/${mine.id}`).expect(200);
    expect((await loadOrg()).holders('warehouse-keeper')).toEqual([]);
    expect(await db.select().from(orgAssignments).where(and(eq(orgAssignments.id, mine.id), isNotNull(orgAssignments.endedAt)))).toHaveLength(1);
  });

  it('lets nobody hand out what they may not do', async () => {
    const role = (await admin.post('/api/org/roles').send({ name: 'مسئول اسناد', description: '', desk: '', permissions: ['documents.manage'] as Permission[], kind: 'job' }).expect(201)).body;
    const level = (await admin.post('/api/roles').send({ name: 'مدیر منابع انسانی', description: '', permissions: ['hr.manage'] }).expect(201)).body;
    const hr = await createEmployee(admin, { username: 'm.hr', role: level.id });
    await give(hr.agent, { personIds: [id('mina')], roleId: role.id }).expect(403);
    await give(hr.agent, { personIds: [hr.id], roleId: 'hr-expert' }).expect(201);
    await hr.agent.patch(`/api/org/roles/${role.id}`).send({ permissions: [] }).expect(403);
    await give(admin, { personIds: [id('mina')], roleId: role.id }).expect(201);
    expect((await people.mina.agent.get('/api/auth/me')).body.user.permissions).toContain('documents.manage');
    await admin.delete(`/api/org/roles/${role.id}`).expect(409);
  });

  it('keeps the roles the portal needs, and drops one nothing uses', async () => {
    await admin.delete('/api/org/roles/hr-manager').expect(400);
    await admin.post('/api/org/roles').send({ name: 'مدیر واحد', description: '', desk: '', permissions: [], kind: 'job' }).expect(409);
    const role = (await admin.post('/api/org/roles').send({ name: 'راننده', description: '', desk: '', permissions: [], kind: 'job' }).expect(201)).body;
    await admin.delete(`/api/org/roles/${role.id}`).expect(200);
    expect((await loadOrg()).roles.has(role.id)).toBe(false);
  });
});

describe('units', () => {
  it('groups units under a deputyship and never in a circle', async () => {
    const made = (await admin.post('/api/org/units').send({ name: 'معاونت بازرگانی', kind: 'deputyship', listed: false }).expect(201)).body;
    const deputyship = made.units.find((u: { name: string }) => u.name === 'معاونت بازرگانی');
    await admin.patch(`/api/org/units/${await unitId(SALES)}`).send({ parentId: deputyship.id }).expect(200);
    await give(admin, { personIds: [id('nima')], roleId: 'deputy', unitId: deputyship.id }).expect(201);
    expect((await loadOrg()).deputyships()).toMatchObject([{ title: 'معاونت بازرگانی', personId: id('nima'), departments: [SALES] }]);
    await admin.patch(`/api/org/units/${deputyship.id}`).send({ parentId: await unitId(SALES) }).expect(400);
    await admin.patch(`/api/org/units/${deputyship.id}`).send({ kind: 'unit' }).expect(400);
    await admin.patch(`/api/org/units/${await unitId(SALES)}`).send({ name: 'فروش و بازاریابی' }).expect(400);
    await people.sara.agent.patch(`/api/org/units/${deputyship.id}`).send({ name: 'الف' }).expect(403);
    await admin.delete(`/api/org/units/${deputyship.id}`).expect(200);
    const org = await loadOrg();
    expect(org.deputyships()).toEqual([]);
    expect(org.unitNamed(SALES)!.parentId).toBeNull();
    expect(org.holders('deputy')).toEqual([]);
  });

  it('keeps the head when a unit becomes a branch', async () => {
    const unit = await unitId(SALES);
    await admin.patch(`/api/org/units/${unit}`).send({ kind: 'branch' }).expect(200);
    let org = await loadOrg();
    expect(org.headOf(SALES)).toBe(id('sara'));
    expect(org.holders('branch-manager', unit)).toEqual([id('sara')]);
    await admin.patch(`/api/org/units/${unit}`).send({ kind: 'unit' }).expect(200);
    org = await loadOrg();
    expect(org.holders('unit-head', unit)).toEqual([id('sara')]);
  });
});

describe('content for a role', () => {
  it('reaches its holders in every unit, and nobody else', async () => {
    const news = { title: 'فهرست قیمت پروژه‌ها', content: 'متن', summary: 'خلاصه', category: 'عمومی', targetRoles: ['sales-project'] };
    const made = (await admin.post('/api/news').send(news).expect(201)).body;
    const sees = async (p: Person) => (await p.agent.get('/api/news').expect(200)).body.items.some((n: { id: string }) => n.id === made.id);
    expect([await sees(people.sara), await sees(people.nima), await sees(people.mina)]).toEqual([true, true, false]);
    const told = await db.select().from(notifications).where(eq(notifications.linkId, made.id));
    expect(told.map((n) => n.userId).sort()).toEqual([id('sara'), id('nima')].sort());
    const receipts = await admin.get(`/api/news/${made.id}/receipts`).expect(200);
    expect(JSON.stringify(receipts.body)).toContain(id('nima'));
    // Someone who gets the role later sees it then; a role content is for does not go away.
    await give(admin, { personIds: [id('mina')], roleId: 'sales-project' }).expect(201);
    expect(await sees(people.mina)).toBe(true);
    for (const a of (await loadOrg()).assignments.filter((x) => x.roleId === 'sales-project')) await admin.delete(`/api/org/assignments/${a.id}`).expect(200);
    expect(await sees(people.sara)).toBe(false);
    await admin.delete('/api/org/roles/sales-project').expect(409);
    await admin.post('/api/news').send({ ...news, targetRoles: ['no-such-role'] }).expect(400);
  });
});

describe('roles in an approval path', () => {
  const step = (who: string) => ({ ...CASE_FORMS.training, steps: [{ key: 'one', label: 'تأیید', signer: 'مسئول', who: [who], decisions: ['approve', 'reject'] }] }) as CaseFormDef;
  it('may be any role of the company, by its id', async () => {
    const offered = pathRoles((await loadOrg()).roles.values());
    const ids = offered.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(['sales-project', 'finance-expert', 'high-chair']));
    // Those the path has words of its own for, and those held per unit, are not offered twice.
    for (const id of ['hr-manager', 'treasury', 'unit-head', 'deputy']) expect(ids).not.toContain(id);
    const problems = (who: string) => formProblems(step(who), { roles: offered, departments: [SALES] }).filter((p) => p.at.startsWith('step'));
    expect(problems('role:finance-expert')).toEqual([]);
    expect(problems('role:gone')).not.toEqual([]);
    expect(formRoleIds(step('role:finance-expert'))).toEqual(['finance-expert']);
  });
});

describe('the review list', () => {
  it('suggests a job from the title, never one that decides', () => {
    const roles = BUILT_IN_ORG_ROLES.map((r) => ({ ...r, permissions: [] }));
    const guess = (position: string, department = '') => suggestJob(position, department, roles);
    expect(guess('کارشناس فروش پروژه')).toBe('sales-project');
    expect(guess('کارشناس فروش', BRANCH)).toBe('sales-branch');
    expect(guess('کارشناس فروش')).toBeNull();
    expect(guess('حسابدار')).toBe('finance-expert');
    expect(guess('انباردار')).toBe('warehouse-keeper');
    expect(guess('کارشناس', 'منابع انسانی')).toBe('hr-expert');
    expect(guess('کارشناس خدمات پس از فروش')).toBe('after-sales');
    expect(guess('مدیر مالی')).toBeNull();
    expect(guess('منشی')).toBeNull();
  });

  it('lists who has no job and which roles in a path are empty', async () => {
    await people.sara.agent.get('/api/org/review').expect(403);
    const review = (await admin.get('/api/org/review').expect(200)).body;
    expect(review.people.find((p: { id: string }) => p.id === id('reza'))).toMatchObject({ suggestion: 'warehouse-keeper' });
    expect(review.people.some((p: { id: string }) => p.id === id('sara'))).toBe(false);
    const keys = review.vacant.map((v: { key: string }) => v.key);
    expect(keys).toEqual(expect.arrayContaining(['hr-manager', 'finance-manager', `unit-head:${await unitId(STORE)}`]));
    expect(keys).not.toContain(`unit-head:${await unitId(SALES)}`);
  });

  it('says which unit an unknown name means', async () => {
    await db.insert(meetings).values({ id: 'm-old', kind: 'internal', year: 1405, title: 'جلسه', hostDepartment: 'واحد فروش قدیم' });
    const names = async () => (await admin.get('/api/org/review').expect(200)).body.names;
    expect(await names()).toEqual([{ name: 'واحد فروش قدیم', count: 1 }]);
    await admin.post('/api/org/review/names').send({ name: 'واحد فروش قدیم', unit: SALES }).expect(200);
    expect(await names()).toEqual([]);
    expect((await loadOrg()).unitNamed('واحد فروش قدیم')?.name).toBe(SALES);
    expect((await db.select().from(meetings))[0].hostDepartment).toBe(SALES);
    await admin.post('/api/org/review/names').send({ name: 'نام دیگر', unit: 'واحدی که نیست' }).expect(400);
  });
});

describe('empty roles in an approval path', () => {
  const at = (hour: number) => {
    const d = new Date();
    d.setHours(hour, 0, 0, 0);
    return d;
  };

  it('are told to the admins once, the same day, and again when they empty again', async () => {
    const adminId = (await admin.get('/api/auth/me').expect(200)).body.user.id;
    const count = async () => (await db.select().from(notifications).where(and(eq(notifications.userId, adminId), eq(notifications.type, 'system')))).length;
    const before = await count();
    expect(await tellVacancies(at(3))).toEqual([]);
    const first = await tellVacancies(at(9));
    expect(first.map((v) => v.key)).toContain('hr-manager');
    expect(await count()).toBe(before + 1);
    expect(await tellVacancies(at(10))).toEqual([]);

    await give(admin, { personIds: [id('omid')], roleId: 'hr-manager' }).expect(201);
    expect((await vacancies(await loadOrg())).some((v) => v.roleId === 'hr-manager')).toBe(false);
    await tellVacancies(at(10));
    // The holder leaves with no successor: the role is empty although it is still theirs.
    await admin.patch(`/api/employees/${id('omid')}`).send({ isActive: false, handoverTo: null }).expect(200);
    expect((await tellVacancies(at(11))).map((v) => v.key)).toEqual(['hr-manager']);
    expect(await count()).toBe(before + 2);
    const [row] = await db.select({ told: settings.orgVacantTold }).from(settings);
    expect(row.told).toContain('hr-manager');
    expect(JSON.stringify((await people.sara.agent.get('/api/settings')).body)).not.toContain('orgVacantTold');
  });
});

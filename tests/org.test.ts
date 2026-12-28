import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { departmentPages, employees, hrCases, orgAssignments, orgRoles, orgUnits, processRoles, settings } from '../server/db/schema';
import { renameDepartment, requireDepartment } from '../server/departments';
import { adoptOrg, loadOrg, saveHolders } from '../server/org';
import { loadEngine } from '../server/processEngine';
import { idsWithPermission } from '../server/roles';
import { accessOf as recruitmentAccess, loadRecruitmentSettings } from '../server/routes/recruitment';
import { withPermissions } from '../server/auth';
import { headRoleOf, sortHeld } from '../shared/org';
import { caseRoles } from '../shared/hrCases';
import { orgStructure } from '../shared/hrServices';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const DESIGN = 'طراحی';
const BRANCH = 'شعبه مشهد';

afterAll(() => pool.end());

describe('taking over the approvers and unit heads of the older settings', () => {
  let admin: Agent;
  const people: Record<string, Person> = {};

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    await admin.put('/api/settings').send({ departments: [SALES, DESIGN, 'فناوری اطلاعات', BRANCH, 'معاونت مالی'] }).expect(200);
    for (const name of ['deputy', 'finance', 'hr', 'ceo', 'pay', 'store', 'chair', 'member', 'made', 'head', 'branch', 'gone']) people[name] = await createEmployee(admin, { username: `a.${name}` });
    // Someone who left stays in the lists, as before.
    await admin.patch(`/api/employees/${people.gone.id}`).send({ isActive: false }).expect(200);
  });

  const id = (name: string) => people[name].id;

  it('gives each of them the role, so every step stays with the same people', async () => {
    const structure = {
      deputies: [
        { id: 'fin', title: 'معاونت مالی', personId: id('finance'), departments: ['معاونت مالی'] },
        { id: 'sales', title: 'معاونت فروش', personId: id('deputy'), departments: [SALES, BRANCH] },
        { id: 'empty', title: 'معاونت خالی', personId: null, departments: [DESIGN] },
      ],
      hrManagerIds: [id('hr'), id('gone'), 'emp-nobody'],
      financeManagerIds: [id('finance')],
      paymentIds: [id('pay')],
      ceoIds: [id('ceo')],
    };
    const roles = { warehouseIds: [id('store')], committeeIds: [id('member'), id('chair')] };
    const committees = { technical: { chairId: id('chair'), secretaryId: null, memberIds: [id('member')] }, high: { chairId: id('ceo'), secretaryId: id('chair'), memberIds: [] } };
    await db
      .update(settings)
      .set({ orgAdoption: null, orgStructure: structure, hrCaseRoles: roles, recruitment: { committees, itPersonId: id('store') } })
      .where(eq(settings.id, 'global'));
    await db.insert(processRoles).values({ id: 'role-made', label: 'مسئول خرید', personIds: [id('made')] });
    await db.insert(departmentPages).values([
      { department: SALES, headId: id('head') },
      { department: BRANCH, headId: id('branch') },
    ]);

    const adoption = await adoptOrg();
    expect(adoption?.missing).toEqual([{ roleId: 'hr-manager', unit: '', personId: 'emp-nobody' }]);

    const engine = await loadEngine();
    const before = orgStructure(structure);
    expect(engine.org.hrManagerIds).toEqual([id('hr'), id('gone')]);
    expect(engine.org).toMatchObject({ financeManagerIds: before.financeManagerIds, paymentIds: before.paymentIds, ceoIds: before.ceoIds });
    for (const d of before.deputies) {
      expect(engine.org.deputies.find((x) => x.title === d.title)).toMatchObject({ personId: d.personId, departments: d.departments });
    }
    expect(engine.org.deputies.find((d) => d.title === 'معاونت فروش')?.id).toBe('sales');
    expect(engine.roles).toEqual(caseRoles(roles));
    expect(engine.heads).toEqual(new Map([[SALES, id('head')], [BRANCH, id('branch')]]));
    expect(engine.forms.roles.get('role-made')).toEqual({ id: 'role-made', label: 'مسئول خرید', personIds: [id('made')] });
    const recruitment = await loadRecruitmentSettings();
    expect(recruitment.committees).toEqual(committees);
    expect(recruitment.itPersonId).toBe(id('store'));

    // The head of a branch is its «مدیر شعبه».
    const org = await loadOrg();
    expect(org.heldBy(id('branch'))).toMatchObject([{ roleId: 'branch-manager', unitName: BRANCH, isPrimary: true, desk: 'branch' }]);
    // A deputyship named like a unit of the list is that unit, not a second one.
    expect([...org.units.values()].filter((u) => u.name === 'معاونت مالی')).toHaveLength(1);
  });

  it('does so once: what was changed since is not brought back', async () => {
    await saveHolders(null, { 'finance-manager': [id('pay')] });
    expect(await adoptOrg()).toBeNull();
    expect((await loadOrg()).holders('finance-manager')).toEqual([id('pay')]);
  });
});

describe('units and roles', () => {
  let admin: Agent;
  let head: Person;
  let deputy: Person;
  let hr: Person;
  let clerk: Person;
  const structure = (over: object = {}) => ({
    org: { deputies: [{ id: 'dep-1', title: 'معاونت بازرگانی', personId: deputy.id, departments: [SALES, DESIGN] }], hrManagerIds: [hr.id], financeManagerIds: [hr.id], paymentIds: [hr.id], ceoIds: [], ...over },
    hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 0 },
  });

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    head = await createEmployee(admin, { username: 'o.head', department: SALES });
    deputy = await createEmployee(admin, { username: 'o.deputy', department: DESIGN });
    hr = await createEmployee(admin, { username: 'o.hr', department: 'd' });
    clerk = await createEmployee(admin, { username: 'o.clerk', department: SALES });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [head.id, deputy.id, hr.id, clerk.id] }).expect(200);
    await admin.put('/api/hr/settings').send(structure()).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
  });

  it('shows everyone signed in the units, the roles and who holds them', async () => {
    const body = (await clerk.agent.get('/api/org').expect(200)).body;
    expect(body.canManage).toEqual({ units: false, roles: false, assign: false });
    const unit = body.units.find((u: { name: string }) => u.name === SALES);
    expect(unit.parentId).toBe('dep-1');
    expect(body.assignments).toContainEqual(expect.objectContaining({ personId: head.id, roleId: 'unit-head', unitId: unit.id, current: true }));
    const me = (await head.agent.get('/api/auth/me').expect(200)).body.user;
    expect(me.orgRoles).toMatchObject([{ roleId: 'unit-head', unitName: SALES, isPrimary: true, desk: 'management' }]);
  });

  it('a request keeps its approvers when its unit is renamed, even one that still has the old name', async () => {
    const sent = (await head.agent.post('/api/hr/cases').send({ form: 'training', data: { department: SALES, items: [{ title: 'اکسل', reason: 'نیاز' }] } }).expect(201)).body;
    const unitId = (await loadOrg()).unitNamed(SALES)!.id;
    await renameDepartment(SALES, 'فروش و بازاریابی');
    await db.update(hrCases).set({ department: SALES }).where(eq(hrCases.id, sent.id));
    const org = await loadOrg();
    expect(org.unitNamed(SALES)).toMatchObject({ id: unitId, name: 'فروش و بازاریابی', aliases: [SALES] });
    const engine = await loadEngine();
    expect(engine.heads.get('فروش و بازاریابی')).toBe(head.id);
    expect(engine.org.deputies[0].departments).toEqual(['فروش و بازاریابی', DESIGN]);
    const { approversOf } = await import('../server/processEngine');
    const shape = { form: 'training', formVersion: 1, department: SALES, subjectId: null, requesterId: null, data: {} };
    expect(approversOf(engine, shape, ['unitHead'])).toEqual([head.id]);
    expect(approversOf(engine, shape, ['deputy'])).toEqual([deputy.id]);
    // The old name written in a file or by the directory still finds the unit.
    expect(await requireDepartment(SALES)).toBe('فروش و بازاریابی');
    await renameDepartment('فروش و بازاریابی', SALES);
    expect((await loadOrg()).unitNamed(SALES)).toMatchObject({ id: unitId, name: SALES });
  });

  it('merges a unit into another: the one that stays keeps its head, and the old name leads to it', async () => {
    await admin.put('/api/settings').send({ departments: [SALES, DESIGN, 'فناوری اطلاعات', 'تولید', 'd', 'کارگاه'] }).expect(200);
    const maker = await createEmployee(admin, { username: 'o.maker', department: 'کارگاه' });
    await admin.put(`/api/department_pages/${encodeURIComponent('کارگاه')}`).send({ headId: maker.id, about: '' }).expect(200);
    await renameDepartment('کارگاه', 'تولید');
    expect((await loadOrg()).headOf('کارگاه')).toBe(maker.id);
    await admin.put('/api/settings').send({ departments: [SALES, DESIGN, 'فناوری اطلاعات', 'تولید', 'd', 'کارگاه'] }).expect(200);
    // Written in the list again, it is a unit of its own.
    const org = await loadOrg();
    expect(org.unitNamed('کارگاه')?.name).toBe('کارگاه');
    expect(org.headOf('تولید')).toBe(maker.id);
    expect(org.headOf('کارگاه')).toBeNull();
    const second = await createEmployee(admin, { username: 'o.second', department: 'کارگاه' });
    await admin.put(`/api/department_pages/${encodeURIComponent('کارگاه')}`).send({ headId: second.id, about: '' }).expect(200);
    await renameDepartment('کارگاه', 'تولید');
    expect((await loadOrg()).headOf('تولید')).toBe(maker.id);
  });

  it('keeps who held a role before, and hands open work to the new holder at once', async () => {
    await admin.put('/api/hr/settings').send(structure({ financeManagerIds: [deputy.id] })).expect(200);
    const rows = await db.select().from(orgAssignments).where(eq(orgAssignments.roleId, 'finance-manager'));
    expect(rows.map((r) => [r.personId, Boolean(r.endedAt)])).toEqual([[hr.id, true], [deputy.id, false]]);
    expect((await loadEngine()).org.financeManagerIds).toEqual([deputy.id]);
  });

  it('counts a role only between its days', async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000);
    await db.insert(orgAssignments).values([
      { personId: clerk.id, roleId: 'marketing', fromDate: '1400/01/01', toDate: '1400/02/01' },
      { personId: clerk.id, roleId: 'after-sales', fromDate: '1500/01/01' },
      { personId: clerk.id, roleId: 'sales-project', fromDate: '1400/01/01' },
    ]);
    expect((await loadOrg()).heldBy(clerk.id).map((r) => r.roleId)).toEqual(['sales-project']);
    expect((await clerk.agent.get('/api/org')).body.assignments.some((a: { roleId: string }) => a.roleId === 'after-sales')).toBe(false);
    expect((await admin.get('/api/org')).body.assignments.some((a: { roleId: string }) => a.roleId === 'after-sales')).toBe(true);
    expect((await loadOrg(day(1))).heldBy(clerk.id)).toHaveLength(1);
  });

  it('adds what a role allows to the access level, and guards such a colleague’s account', async () => {
    expect((await clerk.agent.get('/api/auth/me')).body.user.permissions).toEqual([]);
    await db.update(orgRoles).set({ permissions: ['reports.view', 'settings.manage'] }).where(eq(orgRoles.id, 'sales-project'));
    expect((await clerk.agent.get('/api/auth/me')).body.user.permissions).toEqual(['reports.view', 'settings.manage']);
    expect(await idsWithPermission('reports.view')).toContain(clerk.id);
    // Whoever manages staff may not take over the account of someone who can do more than they can.
    const staff = (await admin.post('/api/roles').send({ name: 'مسئول کارکنان', permissions: ['users.manage', 'hr.manage'] }).expect(201)).body;
    const manager = await createEmployee(admin, { username: 'o.staff', department: 'd', role: staff.id });
    await manager.agent.post(`/api/employees/${clerk.id}/reset-password`).expect(403);
    await manager.agent.post(`/api/employees/${deputy.id}/reset-password`).expect(200);
    // Nor hand out through a role what they may not do themselves.
    await db.update(orgRoles).set({ permissions: ['settings.manage'] }).where(eq(orgRoles.id, 'finance-manager'));
    const refused = await manager.agent.put('/api/hr/settings').send(structure({ financeManagerIds: [head.id] })).expect(403);
    expect(refused.body.error).toContain('مدیر مالی');
    await db.update(orgRoles).set({ permissions: [] });
  });

  it('puts a deputyship away when it is taken off, and its units are under none', async () => {
    await admin.put('/api/hr/settings').send(structure({ deputies: [] })).expect(200);
    const [row] = await db.select().from(orgUnits).where(eq(orgUnits.id, 'dep-1'));
    expect(row.archivedAt).not.toBeNull();
    expect((await loadOrg()).unitNamed(SALES)?.parentId).toBeNull();
    const [person] = await db.select().from(employees).where(eq(employees.id, deputy.id));
    expect((await recruitmentAccess(await withPermissions(person))).deputyOf).toEqual([]);
    // And it comes back as itself.
    await admin.put('/api/hr/settings').send(structure()).expect(200);
    expect((await loadOrg()).units.get('dep-1')?.kind).toBe('deputyship');
    expect((await db.execute<{ n: number }>(sql`select count(*)::int as n from org_units where name = 'معاونت بازرگانی'`)).rows[0].n).toBe(1);
  });
});

describe('the rules of roles', () => {
  it('a branch is headed by its «مدیر شعبه»', () => {
    expect(headRoleOf({ kind: 'branch' })).toBe('branch-manager');
    expect(headRoleOf({ kind: 'unit' })).toBe('unit-head');
  });
  it('takes the marked job as the main one, else the first in the list’s order; a duty is never it', () => {
    const held = (roleId: string, position: number, over = {}) => ({ roleId, name: roleId, kind: 'job' as const, desk: '' as const, unitId: null, unitName: '', isPrimary: false, position, ...over });
    expect(sortHeld([held('pay', 0, { kind: 'duty' }), held('b', 5), held('a', 2)]).map((r) => [r.roleId, r.isPrimary])).toEqual([['a', true], ['pay', false], ['b', false]]);
    expect(sortHeld([held('a', 2), held('b', 5, { isPrimary: true })])[0].roleId).toBe('b');
  });
});

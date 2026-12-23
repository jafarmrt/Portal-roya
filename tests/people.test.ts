import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { notifications } from '../server/db/schema';
import { toJalali } from '../shared/jalali';
import { app, createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;

interface Profile {
  id: string;
  username: string;
  hasAccount: boolean;
  role: string;
}

const worker = { firstName: 'حسن', lastName: 'کارگر', position: 'اپراتور تولید', department: 'تولید', extension: '310' };

afterAll(() => pool.end());

async function notificationCount(userId: string) {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(notifications).where(eq(notifications.userId, userId));
  return row.count;
}

describe('people without a portal account', () => {
  let admin: Agent;
  let workerId: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
  });

  it('adds someone to the phone book without a username, password or role', async () => {
    const res = await admin.post('/api/employees').send({ ...worker, hasAccount: false, role: 'manager' }).expect(201);
    expect(res.body.temporaryPassword).toBeNull();
    expect(res.body.employee).toMatchObject({ hasAccount: false, username: '', role: 'employee' });
    workerId = res.body.employee.id;

    const colleague = await createEmployee(admin, { username: 'sara' });
    const list = (await colleague.agent.get('/api/employees').expect(200)).body as Profile[];
    expect(list.find((e) => e.id === workerId)).toMatchObject({ hasAccount: false, username: '' });
  });

  it('leaves the hire date empty unless the person is introduced as a new colleague', async () => {
    const today = toJalali(new Date());
    const veteran = (await admin.post('/api/employees').send({ ...worker, firstName: 'قدیمی', hasAccount: false }).expect(201)).body.employee;
    expect(veteran.hireDate).toBe('');
    const newcomer = (await admin.post('/api/employees').send({ ...worker, firstName: 'تازه', hasAccount: false, isNewColleague: true }).expect(201)).body.employee;
    expect(newcomer.hireDate).toBe(today);
    // User managers are told whose hire date is the day they were added, to check it.
    expect(newcomer.hireDateIsEntryDay).toBe(true);
    const sara = await createEmployee(admin, { username: 'hire.sara' });
    const seen = ((await sara.agent.get('/api/employees').expect(200)).body as { id: string; hireDateIsEntryDay?: boolean }[]).find((e) => e.id === newcomer.id)!;
    expect(seen).not.toHaveProperty('hireDateIsEntryDay');
    await admin.patch(`/api/employees/${newcomer.id}`).send({ hireDate: '1398/02/01' }).expect(200);
    const fixed = ((await admin.get('/api/employees').expect(200)).body as { id: string; hireDateIsEntryDay: boolean }[]).find((e) => e.id === newcomer.id)!;
    expect(fixed.hireDateIsEntryDay).toBe(false);
  });

  it('keeps roles and password resets for people with an account', async () => {
    await admin.patch(`/api/employees/${workerId}`).send({ role: 'manager' }).expect(400);
    await admin.post(`/api/employees/${workerId}/reset-password`).expect(400);
    await admin.patch(`/api/employees/${workerId}`).send({ extension: '311' }).expect(200);
  });

  it('does not notify people who cannot read notifications', async () => {
    const sara = await createEmployee(admin, { username: 'sara2' });
    await admin.post(`/api/employees/${workerId}/introduce`).send({}).expect(201);
    await sara.agent.post(`/api/employees/${workerId}/birthday_wishes`).send({ message: 'تولدت مبارک' }).expect(201);
    expect(await notificationCount(workerId)).toBe(0);
    // Colleagues with an account still hear about the introduction.
    expect(await notificationCount(sara.id)).toBeGreaterThan(0);
  });

  it('gives portal access later with a temporary password, and takes it away again', async () => {
    await admin.post(`/api/employees/${workerId}/account`).send({ username: 'h.kargar', signIn: 'ldap' }).expect(400);
    const granted = await admin.post(`/api/employees/${workerId}/account`).send({ username: 'H.Kargar', role: 'employee' }).expect(200);
    expect(granted.body.employee).toMatchObject({ hasAccount: true, username: 'h.kargar' });
    await admin.post(`/api/employees/${workerId}/account`).send({ username: 'h.kargar' }).expect(409);

    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ username: 'h.kargar', password: granted.body.temporaryPassword }).expect(200);
    await agent.get('/api/auth/me').expect(200);

    const revoked = await admin.delete(`/api/employees/${workerId}/account`).expect(200);
    expect(revoked.body).toMatchObject({ hasAccount: false, role: 'employee', isActive: true });
    // The open session ends and the old password no longer works, but the person stays listed.
    await agent.get('/api/auth/me').expect(401);
    await request(app).post('/api/auth/login').send({ username: 'h.kargar', password: granted.body.temporaryPassword }).expect(401);
    const list = (await admin.get('/api/employees').expect(200)).body as Profile[];
    expect(list.find((e) => e.id === workerId)?.hasAccount).toBe(false);

    // The kept username can be given back to the same person.
    await admin.post(`/api/employees/${workerId}/account`).send({ username: 'h.kargar' }).expect(200);
  });

  it('refuses to take access from yourself, but another admin may', async () => {
    const me = (await admin.get('/api/auth/me').expect(200)).body.user as Profile;
    await admin.delete(`/api/employees/${me.id}/account`).expect(400);

    const other = await createEmployee(admin, { username: 'second.admin', role: 'admin' });
    await other.agent.delete(`/api/employees/${me.id}/account`).expect(200);
    await admin.get('/api/auth/me').expect(401);
    const first = (await other.agent.get('/api/employees').expect(200)).body as Profile[];
    expect(first.find((e) => e.id === me.id)?.hasAccount).toBe(false);
  });

  it('only lets user managers change access', async () => {
    const plain = await createEmployee(await loginAs('second.admin'), { username: 'plain' });
    await plain.agent.post(`/api/employees/${workerId}/account`).send({ username: 'x.y.z' }).expect(403);
    await plain.agent.delete(`/api/employees/${workerId}/account`).expect(403);
  });

  it('imports rows without a username into the phone book only', async () => {
    const manager = await loginAs('second.admin');
    const rows = [
      { firstName: 'حسن', lastName: 'کارگر', position: 'اپراتور', department: 'تولید' },
      { firstName: 'رضا', lastName: 'نگهبان', position: 'نگهبان', department: 'تولید', role: 'مدیر' },
      { firstName: 'رضا', lastName: 'نگهبان', position: 'نگهبان', department: 'تولید' },
      { firstName: 'نیما', lastName: 'کاربر', username: 'nima', position: 'کارشناس', department: 'فروش' },
    ];
    const csv = 'نام,نام خانوادگی,نام کاربری,سمت,واحد,نقش\n' +
      rows.map((r) => [r.firstName, r.lastName, r.username ?? '', r.position, r.department, r.role ?? ''].join(',')).join('\n');
    const preview = await manager.post('/api/employees/import/preview').attach('file', Buffer.from(csv), 'staff.csv').expect(200);
    expect(preview.body.rows.map((r: { errors: string[] }) => r.errors)).toEqual([[], [], [], []]);
    expect(preview.body.rows[0].warnings.join(' ')).toContain('از قبل در دفتر تلفن');
    expect(preview.body.rows[1].warnings.join(' ')).toContain('سطح دسترسی');
    expect(preview.body.rows[2].warnings.join(' ')).toContain('ردیف 3');

    const res = await manager.post('/api/employees/import').send({ rows: rows.slice(1) }).expect(201);
    expect(res.body.skipped).toEqual([]);
    expect(res.body.created.map((c: { hasAccount: boolean; temporaryPassword: string | null }) => [c.hasAccount, c.temporaryPassword === null]))
      .toEqual([[false, true], [false, true], [true, false]]);
    const nima = res.body.created[2];
    await request(app).post('/api/auth/login').send({ username: 'nima', password: nima.temporaryPassword }).expect(200);
  });
});

async function loginAs(username: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ username, password: `${username}-Pass-123` }).expect(200);
  return agent;
}

describe('updating people from Excel', () => {
  let admin: Agent;
  let hasanId: string;
  let saraId: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    hasanId = (await admin.post('/api/employees').send({ ...worker, hasAccount: false }).expect(201)).body.employee.id;
    saraId = (await createEmployee(admin, { username: 'sara' })).id;
  });

  const run = (rows: Record<string, string>[]) => admin.post('/api/employees/import').send({ rows }).expect(201);

  it('previews changes for rows matched by id or username', async () => {
    const csv = `شناسه,نام کاربری,موبایل,سمت\n${hasanId},,09130000000,\n,sara,,سرپرست فروش\n`;
    const res = await admin.post('/api/employees/import/preview').attach('file', Buffer.from(csv), 'staff.csv').expect(200);
    expect(res.body.rows.map((r: { action: string }) => r.action)).toEqual(['update', 'update']);
    expect(res.body.rows[0].changes.join(' ')).toContain('09130000000');
    expect(res.body.rows[1].changes.join(' ')).toContain('سرپرست فروش');
  });

  it('changes only the filled cells and gives an account to someone without one', async () => {
    const res = await run([{ id: hasanId, username: 'H.Kargar', mobile: '9130000000', role: 'مدیر' }]);
    expect(res.body.created).toEqual([]);
    expect(res.body.updated[0]).toMatchObject({ id: hasanId, hasAccount: true, username: 'h.kargar' });
    await request(app).post('/api/auth/login').send({ username: 'h.kargar', password: res.body.updated[0].temporaryPassword }).expect(200);

    const list = (await admin.get('/api/employees').expect(200)).body as (Profile & { mobile: string; position: string; extension: string })[];
    const hasan = list.find((e) => e.id === hasanId)!;
    expect(hasan).toMatchObject({ mobile: '09130000000', role: 'manager', position: worker.position, extension: worker.extension });
  });

  it('leaves unchanged rows alone and refuses unsafe changes', async () => {
    const same = await run([{ id: saraId, username: 'sara' }]);
    expect(same.body).toMatchObject({ updated: [], unchanged: 1, skipped: [] });

    const bad = await run([
      { id: 'emp-unknown', mobile: '09120000000' },
      { id: saraId, username: 'someone.else' },
      { id: hasanId, username: 'sara' },
      { id: saraId, extension: '200' },
      { id: saraId, extension: '201' },
    ]);
    expect(bad.body.updated.map((u: { id: string }) => u.id)).toEqual([saraId]);
    const errors = bad.body.skipped.map((s: { errors: string[] }) => s.errors.join(' '));
    expect(errors[0]).toContain('پیدا نشد');
    expect(errors[1]).toContain('عوض نمی‌شود');
    expect(errors[2]).toContain('عوض نمی‌شود');
    expect(errors[3]).toContain('ردیف 4');
  });

  it('does not change an admin role from Excel', async () => {
    const me = (await admin.get('/api/auth/me').expect(200)).body.user as Profile;
    const res = await run([{ id: me.id, role: 'کارشناس' }]);
    expect(res.body.skipped[0].errors.join(' ')).toContain('ادمین');
  });
});

describe('colleagues without a unit or position yet', () => {
  let admin: Agent;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
  });

  it('imports accounts without them, to be chosen at first sign-in, but not phone-book-only rows', async () => {
    const res = await admin
      .post('/api/employees/import')
      .send({
        rows: [
          { firstName: 'مینا', lastName: 'نو', username: 'mina.new', position: '', department: '' },
          { firstName: 'رضا', lastName: 'دفتری', position: '', department: '' },
        ],
      })
      .expect(201);
    expect(res.body.created).toHaveLength(1);
    expect(res.body.created[0]).toMatchObject({ username: 'mina.new', position: '', department: '' });
    expect(res.body.skipped[0].errors.join(' ')).toContain('سمت');

    // A local account goes through the password change first, then picks its unit and position.
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ username: 'mina.new', password: res.body.created[0].temporaryPassword }).expect(200);
    const changed = await agent
      .post('/api/auth/change-password')
      .send({ currentPassword: res.body.created[0].temporaryPassword, newPassword: 'Mina-pass-12345' })
      .expect(200);
    expect(changed.body.user).toMatchObject({ needsProfile: true });
    // Names and birthday are not asked of a local account; only what is missing.
    const done = await agent.post('/api/auth/profile').send({ department: 'طراحی', position: 'طراح' }).expect(200);
    expect(done.body.user).toMatchObject({ firstName: 'مینا', department: 'طراحی', position: 'طراح', needsProfile: false });
  });

  it('moves the old «نامشخص» placeholder out of the unit list and off people on upgrade', async () => {
    const person = await admin.post('/api/employees').send({ ...worker, hasAccount: false }).expect(201);
    const id = person.body.employee.id;
    await admin.put('/api/settings').send({ departments: ['فناوری اطلاعات', 'فروش', 'طراحی', 'تولید', 'نامشخص'] }).expect(200);
    await pool.query(`UPDATE employees SET department = 'نامشخص', position = 'نامشخص' WHERE id = $1`, [id]);

    for (const statement of readFileSync('drizzle/0028_unset_department.sql', 'utf8').split('--> statement-breakpoint')) {
      await pool.query(statement);
    }
    expect((await admin.get('/api/settings').expect(200)).body.departments).not.toContain('نامشخص');
    const moved = (await admin.get('/api/employees').expect(200)).body.find((e: { id: string }) => e.id === id);
    expect(moved).toMatchObject({ department: '', position: '' });
  });

  it('keeps «نامشخص» as a unit when news is addressed to it', async () => {
    await admin.put('/api/settings').send({ departments: ['فناوری اطلاعات', 'فروش', 'طراحی', 'تولید', 'نامشخص'] }).expect(200);
    await admin
      .post('/api/news')
      .send({ title: 'برای واحد', summary: 'خلاصه', content: 'متن', category: 'اخبار', targetDepartments: ['نامشخص'] })
      .expect(201);
    for (const statement of readFileSync('drizzle/0028_unset_department.sql', 'utf8').split('--> statement-breakpoint')) {
      await pool.query(statement);
    }
    expect((await admin.get('/api/settings').expect(200)).body.departments).toContain('نامشخص');
  });
});

describe('unit heads from staff management', () => {
  let admin: Agent;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
  });

  const headOf = async (department: string) =>
    ((await admin.get('/api/department_pages').expect(200)).body as { department: string; headId: string | null }[]).find((p) => p.department === department)
      ?.headId ?? null;

  it('makes a colleague the head of their unit, replacing the previous head, and records it', async () => {
    const first = await createEmployee(admin, { username: 'head.one', department: 'فروش' });
    const second = await createEmployee(admin, { username: 'head.two', department: 'فروش' });
    await admin.patch(`/api/employees/${first.id}`).send({ isUnitHead: true }).expect(200);
    expect(await headOf('فروش')).toBe(first.id);
    await admin.patch(`/api/employees/${second.id}`).send({ isUnitHead: true }).expect(200);
    expect(await headOf('فروش')).toBe(second.id);
    await admin.patch(`/api/employees/${second.id}`).send({ isUnitHead: false }).expect(200);
    expect(await headOf('فروش')).toBeNull();

    const history = JSON.stringify((await admin.get('/api/audit-log').expect(200)).body);
    expect(history).toContain('مسئول واحد: همکار head.two');
    expect(history).toContain('مسئول واحد: بدون مسئول');
    // It is a staff-management change, not something colleagues set on their own profile.
    await first.agent.patch(`/api/employees/${first.id}`).send({ isUnitHead: true }).expect(403);
  });

  it('ends the headship when the head moves to another unit, leaves or loses the account', async () => {
    const head = await createEmployee(admin, { username: 'head.mover', department: 'طراحی' });
    await admin.patch(`/api/employees/${head.id}`).send({ isUnitHead: true }).expect(200);
    await admin.patch(`/api/employees/${head.id}`).send({ department: 'تولید' }).expect(200);
    expect(await headOf('طراحی')).toBeNull();

    // Moving with the box ticked makes them head of the new unit instead.
    await admin.patch(`/api/employees/${head.id}`).send({ department: 'طراحی', isUnitHead: true }).expect(200);
    expect(await headOf('طراحی')).toBe(head.id);
    await admin.delete(`/api/employees/${head.id}/account`).send({ handoverTo: null }).expect(200);
    expect(await headOf('طراحی')).toBeNull();

    const phoneBookOnly = await admin.post('/api/employees').send({ ...worker, hasAccount: false }).expect(201);
    await admin.patch(`/api/employees/${phoneBookOnly.body.employee.id}`).send({ isUnitHead: true }).expect(400);

    const leaver = await createEmployee(admin, { username: 'head.leaver', department: 'تولید' });
    await admin.patch(`/api/employees/${leaver.id}`).send({ isUnitHead: true }).expect(200);
    await admin.patch(`/api/employees/${leaver.id}`).send({ isActive: false, handoverTo: null }).expect(200);
    expect(await headOf('تولید')).toBeNull();
  });
});

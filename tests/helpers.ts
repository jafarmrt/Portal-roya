import { isDayOff } from '../server/dayWeek';
import { type Engine, stepsFor } from '../server/processEngine';
import { CODED_FORMS, type CodedFormId } from '../shared/codedForms';
import { caseRoles } from '../shared/hrCases';
import type { OrgStructure } from '../shared/hrServices';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { createApp } from '../server/app';
import { db, runMigrations } from '../server/db/index';
import { ensureRoles } from '../server/roles';

export const app = createApp();

export const ADMIN = { username: 'admin', password: 'Admin-pass-123' };

export const TEST_DEPARTMENTS = ['فناوری اطلاعات', 'فروش', 'طراحی', 'تولید', 'd'];

/** Brings the test database to the latest schema and empties every table. */
export async function resetDatabase() {
  await runMigrations();
  const { rows } = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  if (rows.length > 0) {
    await db.execute(sql.raw(`truncate ${rows.map((r) => `"${r.tablename}"`).join(', ')} restart identity cascade`));
  }
  await ensureRoles();
}

/** Runs first-time setup and returns an agent logged in as the first admin. */
export async function setupAdmin() {
  const agent = request.agent(app);
  const res = await agent.post('/api/system/setup').send({
    ...ADMIN,
    firstName: 'مدیر',
    lastName: 'سیستم',
    position: 'مدیر فناوری',
    department: 'فناوری اطلاعات',
  });
  if (res.status !== 201 && res.status !== 200) throw new Error(`setup failed: ${res.status} ${JSON.stringify(res.body)}`);
  // Colleagues may only be put in departments from the list, so the tests' departments are added to it.
  await agent.put('/api/settings').send({ departments: TEST_DEPARTMENTS }).expect(200);
  return agent;
}

/**
 * Meeting reminders go out on every day, so a test that runs on a Friday or a holiday (or moves the clock onto
 * one) does not see them held back. Holidays have their own test.
 */
export async function remindOnHolidays(admin: request.Agent) {
  const current = (await admin.get('/api/meetings/settings').expect(200)).body.settings;
  await admin.put('/api/meetings/settings').send({ ...current, skipHolidays: false }).expect(200);
}

/** Creates an employee through the API and returns a logged-in agent that already chose a password. */
export async function createEmployee(
  admin: ReturnType<typeof request.agent>,
  data: { username: string; department?: string; role?: string },
) {
  const created = await admin.post('/api/employees').send({
    username: data.username,
    firstName: 'همکار',
    lastName: data.username,
    position: 'کارشناس',
    department: data.department ?? 'فروش',
    role: data.role ?? 'employee',
  });
  if (created.status !== 201) throw new Error(`create failed: ${created.status} ${JSON.stringify(created.body)}`);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ username: data.username, password: created.body.temporaryPassword }).expect(200);
  const password = `${data.username}-Pass-123`;
  await agent.post('/api/auth/change-password').send({ currentPassword: created.body.temporaryPassword, newPassword: password }).expect(200);
  return { agent, id: created.body.employee?.id ?? created.body.id, password };
}

/** The steps a request of a unit goes through on the first version of its form, everyone in the structure being active. */
export function pathFor(form: CodedFormId, org: OrgStructure, department: string, heads: Record<string, string>) {
  const ids = [...Object.values(heads), ...org.deputies.map((d) => d.personId), ...org.hrManagerIds, ...org.financeManagerIds, ...org.paymentIds, ...org.ceoIds];
  const engine: Engine = {
    forms: { roles: new Map(), of: () => CODED_FORMS[form] },
    org,
    roles: caseRoles({}),
    people: new Map(ids.filter((id) => id !== null).map((id) => [id, { id }])) as unknown as Engine['people'],
    heads: new Map(Object.entries(heads)),
    substitutes: new Map(),
  };
  return stepsFor(engine, { form, formVersion: 1, department, subjectId: 'someone', requesterId: 'someone', data: {} });
}

/** Ten in the morning of the n-th working day after today, whatever day the tests run on. */
export async function workMorning(n: number) {
  const at = new Date();
  at.setHours(10, 0, 0, 0);
  for (let left = n; left > 0; ) {
    at.setDate(at.getDate() + 1);
    if (!(await isDayOff(at))) left--;
  }
  return at;
}

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// SQL Server is replaced by a fake whose view returns `sqlServer.rows`.
const sqlServer = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  down: false,
  queries: [] as string[],
  options: [] as Record<string, unknown>[],
}));

vi.mock('mssql', () => {
  class ConnectionPool {
    constructor(options: Record<string, unknown>) {
      sqlServer.options.push(options);
    }
    async connect() {
      if (sqlServer.down) throw new Error('Failed to connect to 192.168.0.13:1433 in 15000ms');
      return this;
    }
    request() {
      return {
        query: async (text: string) => {
          sqlServer.queries.push(text);
          return { recordset: sqlServer.rows };
        },
      };
    }
    async close() {}
  }
  return { default: { ConnectionPool } };
});

const { pool } = await import('../server/db/index');
const { config } = await import('../server/config');
const { matchPeople, processRahkaranSync, toJalaliDay, toPeople } = await import('../server/rahkaran');
const { createEmployee, resetDatabase, setupAdmin } = await import('./helpers');
type Agent = ReturnType<typeof import('supertest').agent>;

const RAHKARAN = {
  server: '192.168.0.13',
  instance: '',
  port: undefined as number | undefined,
  database: 'RoyaTarh_sg3',
  user: 'portaluser',
  password: 'secret',
  view: 'dbo.ZVwEmployeeInfoForPortal',
  encrypt: true,
  trustServerCertificate: true,
  syncHour: 4,
  timeoutMs: 15000,
};

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

function row(overrides: Record<string, unknown>) {
  return {
    partyId: 10,
    employeeCode: '1161',
    domainUserName: 'm.nasiri',
    firstName: 'میثم',
    lastName: 'نصیری',
    mobile: '09123853809',
    email: 'M.Nasiri@Royaco.com',
    birthDate: utc('1983-06-24'),
    hireDate: utc('2006-06-25'),
    ...overrides,
  };
}

let admin: Agent;

beforeAll(async () => {
  config.rahkaran = { ...RAHKARAN };
});

afterAll(async () => {
  config.rahkaran = null;
  await pool.end();
});

beforeEach(async () => {
  config.rahkaran = { ...RAHKARAN };
  sqlServer.rows = [];
  sqlServer.down = false;
  sqlServer.queries = [];
  sqlServer.options = [];
  await resetDatabase();
  admin = await setupAdmin();
});

async function employee(agent: Agent, id: string) {
  const res = await agent.get('/api/employees').expect(200);
  return res.body.find((e: { id: string }) => e.id === id);
}

describe('cleaning the view', () => {
  it('turns Rahkaran dates into Jalali days and drops placeholders', () => {
    const now = new Date('2026-12-02T08:00:00Z');
    expect(toJalaliDay(utc('2006-06-25'), now)).toBe('1385/04/04');
    expect(toJalaliDay(utc('1983-06-24'), now)).toBe('1362/04/03');
    expect(toJalaliDay(utc('1900-01-01'), now)).toBe('');
    expect(toJalaliDay(utc('2027-01-01'), now)).toBe('');
    expect(toJalaliDay(null, now)).toBe('');
    expect(toJalaliDay('not a date', now)).toBe('');
  });

  it('writes names the Persian way and usernames like the portal does', () => {
    const [person] = toPeople([row({ firstName: ' علي  رضا ', lastName: 'كريمي', domainUserName: 'ROYA\\R.Karimi', mobile: '۰۹۱۲ ۱۲۳ ۴۵۶۷' })]);
    expect(person.firstName).toBe('علی رضا');
    expect(person.lastName).toBe('کریمی');
    expect(person.domainUserName).toBe('r.karimi');
    expect(person.mobile).toBe('09121234567');
  });

  it('leaves out rows without a usable PartyID and repeats of one', () => {
    const people = toPeople([row({ partyId: null }), row({ partyId: 'x' }), row({ partyId: 0 }), row({ partyId: 7 }), row({ partyId: 7, firstName: 'دوم' })]);
    expect(people.map((p) => p.partyId)).toEqual([7]);
    expect(people[0].firstName).toBe('میثم');
  });

  it('does not match on a username or e-mail that two Rahkaran people share', () => {
    const people = toPeople([row({ partyId: 1, domainUserName: 'ali' }), row({ partyId: 2, domainUserName: 'ali', email: 'x@royaco.com' })]);
    const emp = { id: 'e1', username: 'ali', email: '' } as never;
    expect(matchPeople([emp], people)).toEqual([]);
  });
});

describe('Rahkaran sync', () => {
  it('is off until RAHKARAN_SQL_SERVER is set', async () => {
    config.rahkaran = null;
    const status = await admin.get('/api/rahkaran/status').expect(200);
    expect(status.body.enabled).toBe(false);
    const res = await admin.post('/api/rahkaran/sync').expect(400);
    expect(res.body.error).toContain('RAHKARAN_SQL_SERVER');
  });

  it('is only for those who manage staff', async () => {
    const { agent } = await createEmployee(admin, { username: 'sara' });
    await agent.get('/api/rahkaran/status').expect(403);
    await agent.post('/api/rahkaran/sync').expect(403);
  });

  it('reads only the needed columns of the configured view, with the certificate trusted', async () => {
    await admin.post('/api/rahkaran/sync').expect(200);
    expect(sqlServer.queries[0]).toMatch(/FROM \[dbo\]\.\[ZVwEmployeeInfoForPortal\]$/);
    expect(sqlServer.queries[0]).toContain('[partyid] AS [partyId]');
    expect(sqlServer.queries[0]).toContain('[employmentdate] AS [hireDate]');
    expect(sqlServer.queries[0]).not.toContain('*');
    expect(sqlServer.options[0]).toMatchObject({ server: '192.168.0.13', database: 'RoyaTarh_sg3', user: 'portaluser', options: { encrypt: true, trustServerCertificate: true } });
  });

  it('links colleagues by Windows username, else e-mail, and takes over their details', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    const sara = await admin.post('/api/employees').send({ username: 'sara', email: 'S.Ahmadi@Royaco.com', mobile: '09120000000', firstName: 'سارا', lastName: 'احمدی', position: 'کارشناس', department: 'فروش' }).expect(201);
    sqlServer.rows = [
      row({ firstName: 'ميثم' }),
      row({ partyId: 11, employeeCode: '1154', domainUserName: '', firstName: 'سارا', lastName: 'احمدی‌نژاد', email: 's.ahmadi@royaco.com', mobile: '09121111111', hireDate: utc('2001-11-22') }),
      row({ partyId: 12, employeeCode: '1236', domainUserName: '', firstName: 'محمدعلی', lastName: 'جعفری', email: '' }),
    ];
    const res = await admin.post('/api/rahkaran/sync').expect(200);
    expect(res.body.counts).toMatchObject({ people: 3, linked: 2, updated: 0, linkedTotal: 2, unlinkedPeople: 1 });

    const linked = await employee(admin, nasiri.id);
    expect(linked).toMatchObject({
      firstName: 'میثم',
      lastName: 'نصیری',
      rahkaranPartyId: 10,
      employeeCode: '1161',
      hireDate: '1385/04/04',
      birthDate: '1362/04/03',
      mobile: '09123853809',
      email: 'M.Nasiri@Royaco.com',
      rahkaranFields: ['firstName', 'lastName', 'hireDate'],
    });
    // The mobile and e-mail the portal already had stay.
    const byEmail = await employee(admin, sara.body.employee.id);
    expect(byEmail).toMatchObject({ rahkaranPartyId: 11, lastName: 'احمدی‌نژاد', mobile: '09120000000', email: 'S.Ahmadi@Royaco.com', hireDate: '1380/09/01' });

    const status = await admin.get('/api/rahkaran/status').expect(200);
    expect(status.body).toMatchObject({ enabled: true, linkedCount: 2, lastRun: { ok: true, manual: true } });
    expect(status.body.unlinkedPeople).toEqual([{ partyId: 12, employeeCode: '1236', name: 'محمدعلی جعفری', domainUserName: '' }]);
    // The admin, who is not in Rahkaran, is left for a manager.
    expect(status.body.unlinkedEmployees.map((e: { username: string }) => e.username)).toEqual(['admin']);
    const log = await admin.get('/api/audit-log').expect(200);
    expect(JSON.stringify(log.body)).toContain('به راهکاران وصل شد');
  });

  it('keeps Rahkaran as the source of the name and hire date, and the colleague of the rest', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({})];
    await admin.post('/api/rahkaran/sync').expect(200);

    // The colleague cannot rename themselves, but keeps their birthday and mobile current.
    const renamed = await nasiri.agent.patch(`/api/employees/${nasiri.id}`).send({ firstName: 'میثم‌الله' }).expect(400);
    expect(renamed.body.error).toContain('راهکاران');
    await admin.patch(`/api/employees/${nasiri.id}`).send({ hireDate: '1390/01/01' }).expect(400);
    await nasiri.agent.patch(`/api/employees/${nasiri.id}`).send({ firstName: 'میثم', birthDate: '1362/05/01', mobile: '09350000000' }).expect(200);

    // The next sync brings Rahkaran's changes to its own fields only.
    sqlServer.rows = [row({ lastName: 'نصیری‌فر', mobile: '09129999999', birthDate: utc('1980-01-01') })];
    const res = await admin.post('/api/rahkaran/sync').expect(200);
    expect(res.body.counts).toMatchObject({ linked: 0, updated: 1 });
    expect(await employee(admin, nasiri.id)).toMatchObject({ lastName: 'نصیری‌فر', mobile: '09350000000', birthDate: '1362/05/01' });

    // A third run with nothing new changes nothing.
    const again = await admin.post('/api/rahkaran/sync').expect(200);
    expect(again.body.counts).toMatchObject({ linked: 0, updated: 0 });
  });

  it('does not lock a field Rahkaran has no value for', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({ hireDate: null })];
    await admin.post('/api/rahkaran/sync').expect(200);
    expect((await employee(admin, nasiri.id)).rahkaranFields).toEqual(['firstName', 'lastName']);
    await admin.patch(`/api/employees/${nasiri.id}`).send({ hireDate: '1390/01/01' }).expect(200);
  });

  it('unlocks the name and hire date while the connection is turned off', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({})];
    await admin.post('/api/rahkaran/sync').expect(200);
    config.rahkaran = null;
    expect((await employee(admin, nasiri.id)).rahkaranFields).toEqual([]);
    await nasiri.agent.patch(`/api/employees/${nasiri.id}`).send({ firstName: 'میثم‌الله' }).expect(200);
  });

  it('shows the link only to the colleague and to user managers', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    const other = await createEmployee(admin, { username: 'sara' });
    sqlServer.rows = [row({})];
    await admin.post('/api/rahkaran/sync').expect(200);
    expect((await employee(nasiri.agent, nasiri.id)).employeeCode).toBe('1161');
    expect(await employee(other.agent, nasiri.id)).not.toHaveProperty('employeeCode');
  });

  it('lets a manager link and unlink by hand', async () => {
    const book = await admin.post('/api/employees').send({ hasAccount: false, firstName: 'محمد', lastName: 'جعفری', position: 'تکنسین', department: 'تولید' }).expect(201);
    const other = await createEmployee(admin, { username: 'sara' });
    sqlServer.rows = [row({ partyId: 12, employeeCode: '1236', domainUserName: '', email: '', firstName: 'محمدعلی', lastName: 'جعفری' })];
    await admin.post('/api/rahkaran/sync').expect(200);

    const id = book.body.employee.id;
    const res = await admin.put(`/api/rahkaran/links/${id}`).send({ partyId: 12 }).expect(200);
    expect(res.body.employee).toMatchObject({ firstName: 'محمدعلی', employeeCode: '1236', rahkaranPartyId: 12 });
    expect(res.body.status.unlinkedPeople).toEqual([]);

    const taken = await admin.put(`/api/rahkaran/links/${other.id}`).send({ partyId: 12 }).expect(409);
    expect(taken.body.error).toContain('محمدعلی جعفری');
    await admin.put(`/api/rahkaran/links/${other.id}`).send({ partyId: 99 }).expect(404);
    await other.agent.put(`/api/rahkaran/links/${other.id}`).send({ partyId: 12 }).expect(403);

    const unlinked = await admin.put(`/api/rahkaran/links/${id}`).send({ partyId: null }).expect(200);
    expect(unlinked.body.employee).toMatchObject({ rahkaranPartyId: null, employeeCode: '', rahkaranFields: [], firstName: 'محمدعلی' });
    await admin.patch(`/api/employees/${id}`).send({ firstName: 'محمد' }).expect(200);
  });

  it('keeps the link of someone Rahkaran no longer lists, and reports them', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({})];
    await admin.post('/api/rahkaran/sync').expect(200);
    sqlServer.rows = [row({ partyId: 20, domainUserName: 'someone.else', email: '' })];
    const res = await admin.post('/api/rahkaran/sync').expect(200);
    expect(res.body.counts.missing).toBe(1);
    expect(res.body.status.missing).toEqual([{ id: nasiri.id, name: 'میثم نصیری', partyId: 10, isActive: true }]);
    expect((await employee(admin, nasiri.id)).rahkaranPartyId).toBe(10);
  });

  it('records a failed connection without changing anyone', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.down = true;
    const res = await admin.post('/api/rahkaran/sync').expect(502);
    expect(res.body.error).toContain('راهکاران');
    const status = await admin.get('/api/rahkaran/status').expect(200);
    expect(status.body.lastRun).toMatchObject({ ok: false });
    expect(status.body.lastRun.error).toContain('Failed to connect');
    expect(status.body.lastSuccessAt).toBeNull();
    expect((await employee(admin, nasiri.id)).rahkaranPartyId).toBeNull();
  });

  it('runs on its own once a day from the sync hour, and again an hour after a failure', async () => {
    sqlServer.rows = [row({})];
    const day = (h: number, m = 0) => new Date(2026, 11, 2, h, m);
    expect(await processRahkaranSync(day(3, 59))).toBe(false);
    expect(await processRahkaranSync(day(4))).toBe(true);
    expect(await processRahkaranSync(day(4, 1))).toBe(false);
    expect(await processRahkaranSync(day(23))).toBe(false);

    // The run is recorded with the real clock, so a failure is "today" for the scheduler's clock too.
    sqlServer.down = true;
    const now = new Date();
    const later = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    later.setHours(Math.max(later.getHours(), 4));
    await admin.post('/api/rahkaran/sync').expect(502);
    expect(await processRahkaranSync(later)).toBe(true);
  });
});

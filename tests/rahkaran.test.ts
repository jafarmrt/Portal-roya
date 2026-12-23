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

// Active Directory is replaced too, for the colleagues who sign in with Windows for the first time.
const directory = vi.hoisted(() => ({ enabled: false }));

vi.mock('../server/ldap', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server/ldap')>();
  return {
    ...actual,
    isDirectoryEnabled: () => directory.enabled,
    authenticateWithDirectory: async (username: string) => ({
      username,
      dn: `CN=${username},OU=Staff,DC=roya,DC=local`,
      firstName: 'English',
      lastName: 'Name',
      email: `${username}@roya.local`,
      position: 'کارشناس',
      department: 'فروش',
      extension: '',
      mobile: '',
      isAdmin: null,
    }),
  };
});

const { pool } = await import('../server/db/index');
const { idsWithPermission } = await import('../server/roles');
const { config } = await import('../server/config');
const { matchPeople, processRahkaranSync, toJalaliDay, toPeople } = await import('../server/rahkaran');
const { app, createEmployee, resetDatabase, setupAdmin } = await import('./helpers');
const request = (await import('supertest')).default;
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
  salesViews: [] as string[],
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
  directory.enabled = false;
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
    sqlServer.rows = [row({})];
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
    sqlServer.rows = [row({ partyId: 20, employeeCode: '2000', domainUserName: 'someone.else', email: '' })];
    const res = await admin.post('/api/rahkaran/sync').expect(200);
    expect(res.body.counts.missing).toBe(1);
    expect(res.body.status.missing).toMatchObject([{ id: nasiri.id, name: 'میثم نصیری', partyId: 10, isActive: true, outlook: 'leaving', daysLeft: 3 }]);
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
    // Runs are recorded with the real clock, so the scheduler's clock has to be on the same day.
    const today = new Date();
    const day = (h: number, m = 0) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m);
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

describe('colleagues Rahkaran no longer lists', () => {
  /** Rahkaran's other staff, so that one person leaving is a small part of the list. */
  const others = Array.from({ length: 40 }, (_, i) => row({ partyId: 1000 + i, employeeCode: `9${i}`, domainUserName: `other${i}`, email: '' }));
  const sync = async () => (await admin.post('/api/rahkaran/sync').expect(200)).body;
  /** Makes everything recorded so far look `days` older. */
  const pass = async (days: number) => {
    await pool.query(`update employees set rahkaran_missing_since = rahkaran_missing_since - make_interval(days => $1)`, [days]);
    await pool.query(`update rahkaran_syncs set started_at = started_at - make_interval(days => $1)`, [days]);
  };
  const bell = async () => (await pool.query(`select message from notifications where link_tab = 'people' order by created_at`)).rows.map((r) => r.message as string);
  const staff = (usernames: string[]) => usernames.map((u, i) => row({ partyId: 10 + i, employeeCode: `1${i}`, domainUserName: u, firstName: 'همکار', lastName: u, email: '' }));

  it('deactivates them after the notice period, having told the managers first', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    const me = (await admin.get('/api/auth/me').expect(200)).body;
    await admin.patch(`/api/employees/${(me.user ?? me).id}`).send({ directManagerId: nasiri.id }).expect(200);
    sqlServer.rows = [row({}), ...others];
    await sync();
    sqlServer.rows = others;
    expect((await sync()).counts).toMatchObject({ missing: 1, deactivated: 0 });
    expect(await bell()).toEqual([expect.stringContaining('۳ روز دیگر غیرفعال می‌شود: میثم نصیری')]);

    // However often it runs on the first days, nobody is deactivated and nothing is said again.
    await sync();
    await pass(2);
    expect((await sync()).counts.deactivated).toBe(0);
    expect(await bell()).toHaveLength(1);
    await nasiri.agent.get('/api/auth/me').expect(200);

    await pass(1);
    const done = await sync();
    expect(done.counts.deactivated).toBe(1);
    expect(done.status.missing).toMatchObject([{ id: nasiri.id, isActive: false, outlook: 'deactivated' }]);
    expect((await employee(admin, nasiri.id)).isActive).toBe(false);
    await nasiri.agent.patch(`/api/employees/${nasiri.id}`).send({ bio: 'x' }).expect(401);
    expect((await bell())[1]).toContain('غیرفعال شد: میثم نصیری');
    // Nobody could be asked for a successor, so what was left open is said.
    expect((await bell())[1]).toContain('جانشین می‌خواهد. میثم نصیری: مدیر مستقیم همکاران');
    expect(JSON.stringify((await admin.get('/api/audit-log').expect(200)).body)).toContain('۳ روز در فهرست راهکاران نبود');

    // Listed again: the managers are told, and decide.
    sqlServer.rows = [row({}), ...others];
    await sync();
    expect((await bell())[2]).toContain('دوباره در فهرست راهکاران است');
    expect((await employee(admin, nasiri.id)).isActive).toBe(false);
  });

  it('starts over when they are back in the list in between', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({}), ...others];
    await sync();
    sqlServer.rows = others;
    await sync();
    await pass(10);
    sqlServer.rows = [row({}), ...others];
    await sync();
    sqlServer.rows = others;
    expect((await sync()).counts.deactivated).toBe(0);
    expect((await employee(admin, nasiri.id)).isActive).toBe(true);
  });

  it('does not take a failed or empty reading for people leaving', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({})];
    await sync();
    sqlServer.rows = [];
    for (let day = 0; day < 6; day++) {
      await admin.post('/api/rahkaran/sync').expect(502);
      await pass(1);
    }
    sqlServer.down = true;
    await admin.post('/api/rahkaran/sync').expect(502);
    const status = (await admin.get('/api/rahkaran/status').expect(200)).body;
    // The last good list stays.
    expect(status.missing).toEqual([]);
    expect(status.lastRun.ok).toBe(false);
    expect((await employee(admin, nasiri.id)).isActive).toBe(true);
    expect(await bell()).toEqual([]);
  });

  it('does not deactivate anyone on a much shorter list, however long it stays so within two weeks', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({}), ...others];
    await sync();
    sqlServer.rows = others.slice(0, 20);
    for (let day = 0; day < 6; day++) {
      const res = await sync();
      expect(res.counts.deactivated).toBe(0);
      expect(res.status.lastRun.hold).toBe('shorter');
      await pass(1);
    }
    expect((await employee(admin, nasiri.id)).isActive).toBe(true);
    // Said once, not every day.
    expect(await bell()).toEqual([expect.stringContaining('کوتاه‌تر')]);
  });

  it('does not deactivate anyone when more colleagues are missing than the limit', async () => {
    const usernames = ['a.one', 'b.two', 'c.three'];
    for (const username of usernames) await createEmployee(admin, { username });
    await admin.put('/api/rahkaran/settings').send({ autoDeactivate: true, graceDays: 1, maxPeople: 2, maxDropPercent: 10 }).expect(200);
    sqlServer.rows = [...staff(usernames), ...others];
    await sync();
    sqlServer.rows = others;
    await sync();
    await pass(5);
    const res = await sync();
    expect(res.status.lastRun.hold).toBe('many');
    expect(res.counts).toMatchObject({ missing: 3, deactivated: 0 });

    // One of them back: within the limit, and the notice period starts now.
    sqlServer.rows = [staff(usernames)[0], ...others];
    expect((await sync()).counts.deactivated).toBe(0);
    await pass(1);
    expect((await sync()).counts.deactivated).toBe(2);
  });

  it('leaves alone admins, those kept active and those listed under another PartyID', async () => {
    const [kept, anew] = [await createEmployee(admin, { username: 'k.kept' }), await createEmployee(admin, { username: 'n.anew' })];
    sqlServer.rows = [...staff(['admin', 'k.kept', 'n.anew']), ...others];
    await sync();
    sqlServer.rows = [row({ partyId: 77, employeeCode: '555', domainUserName: 'ROYA\\n.anew', email: '' }), ...others];
    await sync();
    await admin.put(`/api/rahkaran/keep-active/${kept.id}`).send({ keep: true }).expect(200);
    await pass(5);
    const res = await sync();
    expect(res.counts.deactivated).toBe(0);
    const outlooks = Object.fromEntries(res.status.missing.map((m: { id: string; outlook: string }) => [m.id, m.outlook]));
    expect(outlooks).toMatchObject({ [kept.id]: 'kept', [anew.id]: 'anew' });
    expect(Object.values(outlooks)).toContain('admin');
    expect(await idsWithPermission('users.manage')).toHaveLength(1);

    await admin.put(`/api/rahkaran/keep-active/${kept.id}`).send({ keep: false }).expect(200);
    expect((await sync()).counts.deactivated).toBe(0);
    await pass(3);
    expect((await sync()).counts.deactivated).toBe(1);
  });

  it('keeps someone a manager switches on again', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({}), ...others];
    await sync();
    sqlServer.rows = others;
    await sync();
    await pass(3);
    await sync();
    await admin.patch(`/api/employees/${nasiri.id}`).send({ isActive: true }).expect(200);
    await pass(9);
    const res = await sync();
    expect(res.counts.deactivated).toBe(0);
    expect(res.status.missing).toMatchObject([{ isActive: true, outlook: 'kept' }]);
  });

  it('can be switched off, and gives the full notice period once on again', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({}), ...others];
    await sync();
    sqlServer.rows = others;
    await sync();
    const rules = { autoDeactivate: true, graceDays: 2, maxPeople: 5, maxDropPercent: 10 };
    await admin.put('/api/rahkaran/settings').send({ ...rules, autoDeactivate: false }).expect(200);
    await pass(9);
    expect((await sync()).counts.deactivated).toBe(0);
    await admin.put('/api/rahkaran/settings').send(rules).expect(200);
    expect((await sync()).counts.deactivated).toBe(0);
    await pass(2);
    expect((await sync()).counts.deactivated).toBe(1);

    await admin.put('/api/rahkaran/settings').send({ ...rules, graceDays: 0 }).expect(400);
    const { agent } = await createEmployee(admin, { username: 'sara' });
    await agent.put('/api/rahkaran/settings').send(rules).expect(403);
    await agent.put(`/api/rahkaran/keep-active/${nasiri.id}`).send({ keep: true }).expect(403);
    expect((await agent.get('/api/settings').expect(200)).body).not.toHaveProperty('rahkaran');
  });
});

describe('other ways a linked name could change', () => {
  /** Signs in with Windows for the first time; returns the agent and the user the portal answered with. */
  async function signInWithWindows(username: string) {
    directory.enabled = true;
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({ username, password: 'windows-password' }).expect(200);
    return { agent, user: res.body.user };
  }

  it('links a colleague at their first Windows sign-in, so they are not asked for their name', async () => {
    sqlServer.rows = [row({ domainUserName: 'ROYA\\M.Nasiri' })];
    await admin.post('/api/rahkaran/sync').expect(200);
    const { user } = await signInWithWindows('m.nasiri');
    expect(user).toMatchObject({ firstName: 'میثم', lastName: 'نصیری', birthDate: '1362/04/03', hireDate: '1385/04/04', employeeCode: '1161', rahkaranPartyId: 10, needsProfile: false });
    const log = await admin.get('/api/audit-log').expect(200);
    expect(JSON.stringify(log.body)).toContain('در اولین ورود با اکتیو دایرکتوری (m.nasiri) به میثم نصیری');
  });

  it('keeps the Rahkaran name when the first-sign-in form still asks for the birthday', async () => {
    sqlServer.rows = [row({ birthDate: null })];
    await admin.post('/api/rahkaran/sync').expect(200);
    const { agent, user } = await signInWithWindows('m.nasiri');
    expect(user).toMatchObject({ firstName: 'میثم', needsProfile: true });
    const done = await agent.post('/api/auth/profile').send({ firstName: 'علی', lastName: 'رضایی', birthDate: '1362/05/01' }).expect(200);
    expect(done.body.user).toMatchObject({ firstName: 'میثم', lastName: 'نصیری', birthDate: '1362/05/01', needsProfile: false });
  });

  it('leaves the link to the sync when the phone book already has someone with that name', async () => {
    const book = await admin.post('/api/employees').send({ hasAccount: false, firstName: 'میثم', lastName: 'نصیری', position: 'تکنسین', department: 'تولید' }).expect(201);
    sqlServer.rows = [row({ email: '' })];
    await admin.post('/api/rahkaran/sync').expect(200);
    const { agent, user } = await signInWithWindows('m.nasiri');
    expect(user).toMatchObject({ rahkaranPartyId: null, needsProfile: true });

    // The colleague says the phone-book entry is them; the next sync links the entry by the username it took.
    const profile = { firstName: 'میثم', lastName: 'نصیری', birthDate: '1362/04/03' };
    const asked = await agent.post('/api/auth/profile').send(profile).expect(200);
    expect(asked.body.matches.map((m: { id: string }) => m.id)).toEqual([book.body.employee.id]);
    await agent.post('/api/auth/profile').send({ ...profile, claim: book.body.employee.id }).expect(200);
    const res = await admin.post('/api/rahkaran/sync').expect(200);
    expect(res.body.counts.linked).toBe(1);
    expect(await employee(admin, book.body.employee.id)).toMatchObject({ username: 'm.nasiri', rahkaranPartyId: 10, position: 'تکنسین' });
  });

  it('keeps a linked phone-book entry linked when a colleague claims it', async () => {
    const book = await admin.post('/api/employees').send({ hasAccount: false, firstName: 'محمد', lastName: 'جعفری', position: 'تکنسین', department: 'تولید' }).expect(201);
    sqlServer.rows = [row({ partyId: 12, employeeCode: '1236', domainUserName: '', email: '', firstName: 'محمدعلی', lastName: 'جعفری' })];
    await admin.post('/api/rahkaran/sync').expect(200);
    await admin.put(`/api/rahkaran/links/${book.body.employee.id}`).send({ partyId: 12 }).expect(200);

    const { agent } = await signInWithWindows('m.jafari');
    const profile = { firstName: 'محمدعلی', lastName: 'جعفری', birthDate: '1360/01/01' };
    await agent.post('/api/auth/profile').send({ ...profile, claim: book.body.employee.id }).expect(200);
    expect(await employee(admin, book.body.employee.id)).toMatchObject({ username: 'm.jafari', rahkaranPartyId: 12, employeeCode: '1236', firstName: 'محمدعلی' });
  });

  it('skips the Rahkaran fields of a linked colleague in the Excel import, and changes the rest', async () => {
    const nasiri = await createEmployee(admin, { username: 'm.nasiri' });
    sqlServer.rows = [row({})];
    await admin.post('/api/rahkaran/sync').expect(200);
    const res = await admin
      .post('/api/employees/import')
      .send({ rows: [{ id: nasiri.id, firstName: 'میثم‌الله', lastName: 'نصیری', hireDate: '1390/01/01', mobile: '09351111111' }] })
      .expect(201);
    expect(res.body.updated).toHaveLength(1);
    expect(res.body.updated[0].changes.join(' ')).not.toContain('نام');
    expect(await employee(admin, nasiri.id)).toMatchObject({ firstName: 'میثم', hireDate: '1385/04/04', mobile: '09351111111' });

    // Once the connection is off, the import may change them again.
    config.rahkaran = null;
    await admin.post('/api/employees/import').send({ rows: [{ id: nasiri.id, firstName: 'میثم‌الله' }] }).expect(201);
    expect((await employee(admin, nasiri.id)).firstName).toBe('میثم‌الله');
  });
});

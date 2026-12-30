import { createServer, type IncomingMessage, type Server } from 'http';
import type { AddressInfo } from 'net';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { crmSettings, DEFAULT_CRM_SETTINGS, type FollowUpAnswer, type FollowUpSummary, proposeSource } from '../shared/crm';
import { config } from '../server/config';
import { sampleFollowUps } from '../server/crm/sample';
import { crmFields, crmRecords, forgetCrmSession } from '../server/crm/sarv';
import { describeCrm } from '../server/crm/describe';
import { crmDay, crmSyncDue, syncCrm, toItem } from '../server/crm/sync';
import { db, pool } from '../server/db/index';
import { auditLog, crmItems, crmSyncs, employees, settings } from '../server/db/schema';
import { setHead } from '../server/org';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

const PASSWORD = 'crm-secret-1';
/** 24 Azar 1405, at noon. */
const NOW = new Date('2026-12-15T12:00:00+03:30');

// A CRM that answers as the public documentation describes it.
const crm = {
  server: null as Server | null,
  calls: [] as { http: string; method: string; module: string; body: Record<string, unknown> }[],
  token: 't1',
  tasks: [] as Record<string, unknown>[],
  leads: [] as Record<string, unknown>[],
  /** The most it gives at a time, whatever is asked. */
  page: 1000,
  down: false,
  /** Modules this account is not let in to. */
  closed: [] as string[],
};
const FIELDS = {
  id: { name: 'id', type: 'id', required: true, label: 'شناسه', options: [] },
  name: { name: 'name', type: 'name', label: 'موضوع', options: [] },
  date_due: { name: 'date_due', type: 'datetime', label: 'مهلت', options: [] },
  date_entered: { name: 'date_entered', type: 'datetime', label: 'ایجاد', options: [] },
  assigned_user_id: { name: 'assigned_user_id', type: 'relate', label: 'مسئول', options: [] },
  assigned_user_name: { name: 'assigned_user_name', type: 'relate', label: 'نام مسئول', options: [] },
  parent_name: { name: 'parent_name', type: 'parent', label: 'مربوط به', options: [] },
  status: { name: 'status', type: 'enum', label: 'وضعیت', options: { '': '', 'Not Started': 'شروع نشده', Completed: 'انجام شد' } },
};
const bodyOf = async (req: IncomingMessage) => {
  let text = '';
  for await (const part of req) text += part;
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
};

let admin: Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;
let people: Record<'seller' | 'other' | 'boss', Person>;

const SOURCE = { on: true, subject: 'name', date: 'date_due', owner: 'assigned_user_id', ownerName: 'assigned_user_name', customer: 'parent_name', status: 'status', closed: ['Completed'] };
const task = (id: string, over: Record<string, unknown> = {}) => ({ id, name: `کار ${id}`, date_due: '2026-12-15T09:30:00+03:30', assigned_user_id: 'u1', assigned_user_name: 'همکار c.seller', parent_name: 'مشتری', status: 'Not Started', secret_note: 'x', ...over });

beforeAll(async () => {
  crm.server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url!, 'http://crm');
      const [method, module] = [url.searchParams.get('method') ?? '', url.searchParams.get('module') ?? ''];
      const body = await bodyOf(req);
      crm.calls.push({ http: req.method!, method, module, body });
      const say = (status: number, message: string, data: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status, message, data }));
      };
      if (crm.down) return void res.end('<html>maintenance</html>');
      if (method === 'Login') {
        // md5('crm-secret-1')
        const right = body.password === (await import('crypto')).createHash('md5').update(PASSWORD).digest('hex') && body.utype === 'roya';
        return right ? say(200, '', { token: crm.token }) : say(401, 'Invalid login', []);
      }
      if (req.headers.authorization !== `Bearer ${crm.token}`) return say(401, 'Invalid Session ID', []);
      // Refusals may repeat what was sent; none of it may reach a log or a screen.
      if (crm.closed.includes(module)) return say(401, `unauthorized ${crm.token}`, []);
      if (method === 'GetModuleFields') return say(200, '', FIELDS);
      const all = module === 'Tasks' ? crm.tasks : module === 'Leads' ? crm.leads : [];
      const page = all.slice(Number(body.offset), Number(body.offset) + Math.min(Number(body.limit), crm.page));
      return page.length ? say(200, '', page) : say(404, 'No Records', []);
    })();
  });
  await new Promise<void>((done) => crm.server!.listen(0, '127.0.0.1', done));
  await resetDatabase();
  admin = await setupAdmin();
  people = {} as typeof people;
  for (const name of ['seller', 'other', 'boss'] as const) people[name] = await createEmployee(admin, { username: `c.${name}` });
  await db.update(employees).set({ directManagerId: people.boss.id }).where(eq(employees.id, people.seller.id));
});
const setUp = () => {
  config.crm = { url: `http://127.0.0.1:${(crm.server!.address() as AddressInfo).port}/API.php`, utype: 'roya', user: 'portal', password: PASSWORD };
};
beforeEach(async () => {
  Object.assign(crm, { calls: [], token: 't1', tasks: [], leads: [], page: 1000, down: false, closed: [] });
  forgetCrmSession();
  setUp();
  await db.delete(crmItems);
  await db.delete(crmSyncs);
  await db.update(settings).set({ crm: { sources: { ...DEFAULT_CRM_SETTINGS.sources, Tasks: SOURCE }, links: { u1: people.seller.id } } });
  await admin.put('/api/settings/features/crmFollowUps').send({ state: 'on' }).expect(200);
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  config.crm = null;
});
afterAll(async () => {
  await new Promise((done) => crm.server!.close(done));
  await pool.end();
});

const summary = async (p: { agent: Person['agent'] }) => (await p.agent.get('/api/crm/summary').expect(200)).body as FollowUpAnswer;
const shown = async (p: { agent: Person['agent'] }) => {
  const answer = await summary(p);
  if (answer.hidden) throw new Error(`hidden: ${answer.reason}`);
  return answer as FollowUpSummary;
};

describe('the web service', () => {
  it('signs in with the hashed password once and only ever reads', async () => {
    crm.tasks = [task('1')];
    await crmFields('Tasks');
    await crmRecords('Tasks', { fields: ['name'], date: 'date_due', from: '2026-12-01', to: '2026-12-20' });
    expect(crm.calls.map((c) => c.method)).toEqual(['Login', 'GetModuleFields', 'Retrieve', 'Retrieve']);
    expect(JSON.stringify(crm.calls)).not.toContain(PASSWORD);
    expect(crm.calls[2].body).toMatchObject({ query: "tasks.date_due >= '2026-12-01 00:00:00' AND tasks.date_due <= '2026-12-20 23:59:59'", selected_fields: ['id', 'name'] });
  });

  it('signs in again when the CRM has ended the session, and only once', async () => {
    await crmFields('Tasks');
    crm.token = 't2';
    vi.setSystemTime(NOW.getTime() + 5 * 60_000);
    await crmFields('Tasks');
    expect(crm.calls.filter((c) => c.method === 'Login')).toHaveLength(2);
    config.crm!.password = 'wrong';
    forgetCrmSession();
    crm.calls = [];
    await expect(crmFields('Tasks')).rejects.toThrow('Login failed: Invalid login (401)');
    expect(crm.calls).toHaveLength(1);
  });

  it('does not sign in again for a module that is closed to the account', async () => {
    crm.closed = ['Tasks'];
    await expect(crmFields('Tasks')).rejects.toThrow('Fields of Tasks: unauthorized *** (401)');
    await expect(crmFields('Tasks')).rejects.toThrow('(401)');
    expect(crm.calls.filter((c) => c.method === 'Login')).toHaveLength(1);
  });

  it('asks on until a server that gives a few at a time has no more', async () => {
    crm.page = 2;
    crm.tasks = ['1', '2', '3', '4', '5'].map((id) => task(id));
    expect(await crmRecords('Tasks', { fields: ['name'], date: 'date_due', from: '2026-12-01', to: '2026-12-20' })).toHaveLength(5);
  });

  it('lets no field name but a plain one into the query, and tells a page from an answer', async () => {
    await expect(crmRecords('Tasks', { fields: [], date: "x' OR 1=1", from: '2026-12-01', to: '2026-12-20' })).rejects.toThrow(/plain names/);
    crm.down = true;
    await expect(crmFields('Tasks')).rejects.toThrow(/did not answer with JSON/);
    expect(crm.calls).toHaveLength(1);
  });
});

describe('reading records', () => {
  it('turns the CRM’s dates into days and times here', () => {
    expect(crmDay('2026-12-15T09:30:00+03:30')).toEqual({ day: '1405/09/24', time: '09:30' });
    expect(crmDay('2026-12-15T22:00:00Z')).toEqual({ day: '1405/09/25', time: '01:30' });
    expect(crmDay('2026-12-15 09:30:00')).toEqual({ day: '1405/09/24', time: '09:30' });
    expect(crmDay('2026-12-15')).toEqual({ day: '1405/09/24', time: '' });
    for (const none of ['', null, '0000-00-00', 'فردا']) expect(crmDay(none)).toBeNull();
  });

  it('keeps the chosen fields of open records only', () => {
    expect(toItem('Tasks', SOURCE, task('1', { name: ' كار ' }))).toEqual({ module: 'Tasks', recordId: '1', subject: 'کار', customer: 'مشتری', ownerId: 'u1', ownerName: 'همکار c.seller', day: '1405/09/24', time: '09:30' });
    expect(toItem('Tasks', SOURCE, task('1', { name: 'قیمت <b>۲ &lt; ۳</b>', parent_name: '<a href="tel:1">شرکت &quot;الف&quot; &amp; ب</a>' }))).toMatchObject({ subject: 'قیمت ۲ < ۳', customer: 'شرکت "الف" & ب' });
    expect(toItem('Tasks', SOURCE, task('1', { status: 'Completed' }))).toBeNull();
    expect(toItem('Tasks', SOURCE, task('1', { assigned_user_id: '' }))).toBeNull();
    expect(toItem('Tasks', { ...SOURCE, status: '' }, task('1', { status: 'Completed' }))).not.toBeNull();
  });

  it('lists late ones, then today, then the newest leads, then the days ahead', () => {
    const { items } = sampleFollowUps(NOW) as FollowUpSummary;
    expect(items.map((i) => i.group)).toEqual(['overdue', 'overdue', 'today', 'today', 'today', 'lead', 'lead', 'ahead']);
    expect(items.slice(0, 7).map((i) => `${i.day.slice(8)} ${i.time}`.trim())).toEqual(['21', '23 16:00', '24 10:30', '24 14:00', '24', '24 09:05', '23 11:15']);
  });

  it('proposes fields only from those the CRM lists', async () => {
    const fields = await crmFields('Tasks');
    expect(proposeSource('Tasks', fields)).toEqual(SOURCE);
    expect(proposeSource('Calls', fields)).toMatchObject({ date: '', subject: 'name' });
    expect(crmSettings({ sources: { Tasks: SOURCE } as never }).sources.Leads.on).toBe(false);
  });

  it('proposes the right ones of the fields the real CRM lists', () => {
    const listed = (names: string, statuses: string[]) =>
      names.split(' ').map((name) => ({ name, label: '', type: '', options: name === 'status' ? statuses.map((value) => ({ value, label: value })) : [] }));
    const who = { owner: 'assigned_user_id', ownerName: 'assigned_user_name', status: 'status' };
    const common = 'id date_entered created_by assigned_user_id assigned_user_name name status date_start parent_name contact_name';
    expect(proposeSource('Tasks', listed(`${common} date_due_flag date_due time_due`, ['Not Started', 'Pending Input', 'In Progress', 'Deferred', 'Completed', 'Cancel']))).toEqual({ on: true, subject: 'name', date: 'date_due', customer: 'parent_name', ...who, closed: ['Completed', 'Cancel'] });
    for (const module of ['Calls', 'Meetings'] as const) {
      expect(proposeSource(module, listed(`${common} date_end`, ['Planned', 'Not Held', 'Held']))).toEqual({ on: true, subject: 'name', date: 'date_start', customer: 'parent_name', ...who, closed: ['Not Held', 'Held'] });
    }
    expect(proposeSource('Leads', listed('id date_entered assigned_user_id assigned_user_name name full_name status account_name', ['New', 'In Process', 'Converted', 'Dead']))).toEqual({ on: true, subject: 'name', date: 'date_entered', customer: 'account_name', ...who, closed: ['Converted', 'Dead'] });
  });

  it('shows each person their own, late ones first, and their manager only how many', async () => {
    crm.tasks = [
      task('late', { date_due: '2026-12-10' }),
      task('today'),
      task('next', { date_due: '2026-12-17T10:00:00+03:30' }),
      task('far', { date_due: '2027-02-01' }),
      task('done', { status: 'Completed' }),
      task('theirs', { assigned_user_id: 'u2', assigned_user_name: 'نفر دیگر', name: 'محرمانه' }),
    ];
    await syncCrm(null, { now: NOW });
    const mine = await shown(people.seller);
    expect(mine.items.map((i) => [i.group, i.subject, i.time])).toEqual([['overdue', 'کار late', ''], ['today', 'کار today', '09:30'], ['ahead', 'کار next', '10:00']]);
    expect(mine).toMatchObject({ linked: true, counts: { overdue: 1, today: 1, ahead: 1, lead: 0 }, team: [] });
    const boss = await shown(people.boss);
    expect(boss).toMatchObject({ linked: false, items: [] });
    expect(boss.team).toEqual([{ employeeId: people.seller.id, name: 'همکار c.seller', counts: { overdue: 1, today: 1, ahead: 1, lead: 0 } }]);
    expect(JSON.stringify(boss)).not.toContain('کار late');
    expect(await shown(people.other)).toMatchObject({ linked: false, items: [], team: [] });
    // With no direct manager, the head of the unit is the manager.
    await db.update(employees).set({ directManagerId: null }).where(eq(employees.id, people.seller.id));
    const [{ department }] = await db.select({ department: employees.department }).from(employees).where(eq(employees.id, people.seller.id));
    await db.transaction((tx) => setHead(tx, null, department, people.other.id));
    expect((await shown(people.other)).team.map((t) => t.employeeId)).toEqual([people.seller.id]);
    expect((await shown(people.boss)).team).toEqual([]);
    await db.transaction((tx) => setHead(tx, null, department, null));
    await db.update(employees).set({ directManagerId: people.boss.id }).where(eq(employees.id, people.seller.id));
    // Nothing but the chosen fields was copied.
    expect(JSON.stringify(await db.select().from(crmItems))).not.toContain('secret_note');
  });

  it('keeps the last list when the CRM fails, and hides it when it is old', async () => {
    crm.tasks = [task('1')];
    await syncCrm(null, { now: NOW });
    crm.down = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await admin.post('/api/crm/sync').send({}).expect(502);
    expect((await shown(people.seller)).items).toHaveLength(1);
    const status = (await admin.get('/api/crm/status').expect(200)).body;
    expect(status.runs.map((r: { ok: boolean }) => r.ok)).toEqual([false, true]);
    expect(JSON.stringify(status)).not.toContain(PASSWORD);
    vi.setSystemTime(NOW.getTime() + 25 * 3600_000);
    expect(await summary(people.seller)).toEqual({ hidden: true, reason: 'stale' });
  });

  it('says so when the chosen field holds no date, instead of an empty list', async () => {
    crm.tasks = [task('1', { date_due: 'soon' })];
    await expect(syncCrm(null, { now: NOW })).rejects.toThrow(/date_due/);
  });

  it('knows when a reading is due', async () => {
    const at = (hour: number, minute = 0) => new Date(`2026-12-15T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+03:30`);
    const rules = crmSettings({});
    expect(await crmSyncDue(at(6), rules)).toBe(false);
    expect(await crmSyncDue(at(8), rules)).toBe(true);
    await db.insert(crmSyncs).values({ startedAt: at(8), ok: false, error: 'x' });
    expect(await crmSyncDue(at(8, 20), rules)).toBe(false);
    expect(await crmSyncDue(at(8, 30), rules)).toBe(true);
    expect(await crmSyncDue(at(20), rules)).toBe(false);
  });
});

describe('its settings', () => {
  const save = async (changes: Record<string, unknown>, agent = admin) => {
    const now = (await admin.get('/api/settings/centre').expect(200)).body.values;
    return (await agent.put('/api/settings/centre').send({ changes: Object.entries(changes).map(([key, value]) => ({ key, value, was: now[key] })) })).body;
  };

  it('lists the CRM’s users with a colleague of the same name as a proposal, never linked by itself', async () => {
    await save({ 'crm.links': {} });
    crm.tasks = [task('1'), task('2', { assigned_user_id: 'u9', assigned_user_name: 'ناشناس' })];
    const status = (await admin.post('/api/crm/sync').send({}).expect(200)).body;
    expect(status.owners).toEqual(expect.arrayContaining([{ id: 'u1', name: 'همکار c.seller', items: 1, proposal: people.seller.id }, { id: 'u9', name: 'ناشناس', items: 1, proposal: null }]));
    expect(await shown(people.seller)).toMatchObject({ linked: false, items: [] });
    expect((await save({ 'crm.links': { u1: people.seller.id, u9: 'nobody' } })).failed).toEqual([]);
    expect((await shown(people.seller)).items).toHaveLength(1);
    const row = (await db.select().from(auditLog)).filter((a) => a.settingKey === 'crm.links').at(-1);
    expect(row?.detail).toBe('اضافه: همکار c.seller');
  });

  it('is for whoever keeps the settings, and refuses what cannot work', async () => {
    await people.boss.agent.get('/api/crm/status').expect(403);
    await people.boss.agent.get('/api/crm/fields/Tasks').expect(403);
    await admin.get('/api/crm/fields/Users').expect(404);
    expect((await admin.get('/api/crm/fields/Tasks').expect(200)).body).toHaveLength(8);
    expect((await save({ 'crm.recordUrl': 'https://crm.example/view' })).failed[0].message).toContain('{id}');
    expect((await save({ 'crm.recordUrl': 'javascript:{id}' })).failed).toHaveLength(1);
    expect((await save({ 'crm.sources': { ...DEFAULT_CRM_SETTINGS.sources, Tasks: { ...SOURCE, date: 'a b' } } })).failed).toHaveLength(1);
    await save({ 'crm.recordUrl': 'https://crm.example/?m={module}&r={id}' });
    crm.tasks = [task('a b')];
    await syncCrm(null, { now: NOW });
    expect((await shown(people.seller)).items[0].url).toBe('https://crm.example/?m=Tasks&r=a%20b');
    config.crm = null;
    await admin.post('/api/crm/sync').send({}).expect(400);
  });

  it('lists the fields for the command line without a record', async () => {
    crm.tasks = [task('1')];
    const got = await describeCrm();
    expect(JSON.stringify(got)).toContain('شروع نشده');
    expect(got).toMatchObject({ ok: true, access: { Tasks: { fields: 'OK (8)', records: 'OK' }, Leads: { records: 'OK' } } });
    expect(JSON.stringify(got)).not.toContain('مشتری');
    // Records are only asked for by an empty id, which none has.
    expect(crm.calls.filter((c) => c.method === 'Retrieve').map((c) => c.body.query)).toContain("tasks.id = ''");
    expect(crm.calls.filter((c) => c.method === 'Retrieve').every((c) => String(c.body.query).endsWith(".id = ''"))).toBe(true);
  });

  it('tells on the command line which modules the account may read, and signs in once', async () => {
    crm.closed = ['Calls'];
    expect(await describeCrm()).toMatchObject({ ok: true, access: { Tasks: { records: 'OK' }, Calls: { fields: 'Fields of Calls: unauthorized *** (401)', records: 'Reading Calls: unauthorized *** (401)' } } });
    crm.closed = ['Tasks', 'Calls', 'Meetings', 'Leads'];
    crm.calls = [];
    expect((await describeCrm()).ok).toBe(false);
    expect(crm.calls.filter((c) => c.method === 'Login')).toHaveLength(1);
    config.crm!.password = 'wrong';
    crm.calls = [];
    await expect(describeCrm()).rejects.toThrow('Login failed: Invalid login (401)');
    expect(crm.calls).toHaveLength(1);
  });

  it('shows made-up records to an administrator only, in preview, until the CRM is set up', async () => {
    config.crm = null;
    expect(await summary({ agent: admin })).toEqual({ hidden: true, reason: 'none' });
    await admin.put('/api/settings/features/crmFollowUps').send({ state: 'preview' }).expect(200);
    expect(await shown({ agent: admin })).toMatchObject({ source: 'sample' });
    expect(await summary(people.seller)).toEqual({ hidden: true, reason: 'none' });
    setUp();
    expect(await summary({ agent: admin })).toEqual({ hidden: true, reason: 'none' });
  });
});

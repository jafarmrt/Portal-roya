import type request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { config } from '../server/config';
import { db } from '../server/db/index';
import { hrRequests } from '../server/db/schema';
import { clearServerErrors, noteServerError, serverErrors } from '../server/errorLog';
import { jobStatuses, registerJobs, runJobs } from '../server/jobs';
import { ensureSettings } from '../server/settings';
import { FEATURES } from '../shared/features';
import { isOffered, mayChangeScope, SETTING_FIELDS, SETTINGS_PAGES, scopeOf, settingField, settingsVisible, visiblePages } from '../shared/settingsCentre';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = request.Agent;
let admin: Agent;
let hr: Agent;
let plain: Agent;
let hrId: string;

interface Entry {
  id: number;
  title: string;
  detail: string;
  settingKey: string | null;
  isUndo: boolean;
  undone: { by: string } | null;
  canUndo: boolean;
}

const values = async (agent: Agent) => (await agent.get('/api/settings/centre').expect(200)).body.values as Record<string, unknown>;
const save = async (agent: Agent, changes: Record<string, unknown>, announce?: object) => {
  const now = await values(agent);
  return agent.put('/api/settings/centre').send({ changes: Object.entries(changes).map(([key, value]) => ({ key, value, was: now[key] })), announce });
};
const history = async (agent: Agent, query = '') => (await agent.get(`/api/settings/history${query}`).expect(200)).body.items as Entry[];

beforeAll(async () => {
  await resetDatabase();
  admin = await setupAdmin();
  const role = await admin.post('/api/roles').send({ name: 'مدیر منابع انسانی', description: '', permissions: ['hr.manage', 'recruitment.manage'] }).expect(201);
  const person = await createEmployee(admin, { username: 'hr1', role: role.body.id });
  hr = person.agent;
  hrId = person.id;
  plain = (await createEmployee(admin, { username: 'plain' })).agent;
});

describe('the list of settings', () => {
  it('names every setting once, on a page whose people may change it', () => {
    expect(new Set(SETTING_FIELDS.map((f) => f.key)).size).toBe(SETTING_FIELDS.length);
    for (const page of SETTINGS_PAGES) {
      for (const need of page.needs) {
        const viewer = { isAdmin: false, can: (p: string) => p === need };
        for (const f of SETTING_FIELDS.filter((x) => x.page === page.id)) expect(mayChangeScope(scopeOf(f.key), viewer), `${need} → ${f.key}`).toBe(true);
      }
    }
  });

  it('has every value the server gives, and gives every one it has', async () => {
    const given = Object.keys(await values(admin)).filter((k) => !/^(role|orgRole)\./.test(k));
    const listed = SETTING_FIELDS.map((f) => f.key);
    expect(listed.filter((k) => !given.includes(k))).toEqual([]);
    // What has no control of its own on a page is known here, so a new setting is not forgotten.
    expect(given.filter((k) => !settingField(k))).toEqual([]);
    expect(FEATURES.length).toBeGreaterThan(0);
  });

  it('offers the home page by role only where it was left on, so that it can be switched off', () => {
    const hidden = (state: 'off' | 'preview' | 'on') => SETTING_FIELDS.map((f) => f.key).filter((k) => !isOffered(k, state));
    expect(hidden('off').sort()).toEqual(['feature.roleHome', 'portal.homeFixed', 'portal.homeLayouts', 'portal.homeRows']);
    expect(hidden('preview')).toEqual([]);
    expect(hidden('on')).toEqual([]);
  });

  it('opens only for whoever may change something', () => {
    const none = { isAdmin: false, can: () => false };
    expect(settingsVisible(none)).toBe(false);
    const hrOnly = { isAdmin: false, can: (p: string) => p === 'hr.manage' };
    expect(visiblePages(hrOnly).map((p) => p.id)).toEqual(['units', 'roles', 'substitutes', 'advance']);
    expect(visiblePages({ isAdmin: true, can: () => true })).toHaveLength(SETTINGS_PAGES.length);
  });
});

describe('reading and saving', () => {
  it('shows each person only what they may change', async () => {
    await plain.get('/api/settings/centre').expect(403);
    await plain.get('/api/settings/history').expect(403);
    const scopes = new Set(Object.keys(await values(hr)).map(scopeOf));
    expect([...scopes].sort()).toEqual(['hr', 'recruitment']);
  });

  it('refuses a setting of someone else’s part, and saves nothing of that request', async () => {
    const was = (await values(hr))['hr.maxPerMonth'];
    const res = await hr.put('/api/settings/centre').send({
      changes: [
        { key: 'hr.maxPerMonth', value: 3, was },
        { key: 'portal.guestAccess', value: false, was: true },
      ],
    });
    expect(res.status).toBe(403);
    expect((await values(hr))['hr.maxPerMonth']).not.toBe(3);
    await admin.put('/api/settings/centre').send({ changes: [{ key: 'nothing.here', value: 1, was: 0 }] }).expect(400);
  });

  it('saves changes of several parts together and tells what one part refused', async () => {
    const res = await save(admin, { 'portal.sessionDays': 45, 'recruitment.remindAfterDays': 4, 'meetings.remindHour': 99 });
    expect(res.status).toBe(200);
    expect(res.body.saved.sort()).toEqual(['portal.sessionDays', 'recruitment.remindAfterDays']);
    expect(res.body.failed).toHaveLength(1);
    expect(res.body.failed[0].keys).toEqual(['meetings.remindHour']);
    expect(res.body.values['portal.sessionDays']).toBe(45);
    // One field of a part does not touch the others of it.
    const row = await ensureSettings();
    expect(row.sessionDays).toBe(45);
    expect((await values(admin))['recruitment.linkDays']).toBeTypeOf('number');
  });

  it('does not write over what someone else changed meanwhile', async () => {
    await save(admin, { 'hr.probationMonths': 2 });
    const res = await hr.put('/api/settings/centre').send({ changes: [{ key: 'hr.probationMonths', value: 5, was: 1 }] }).expect(200);
    expect(res.body.saved).toEqual([]);
    expect(res.body.failed[0].keys).toEqual(['hr.probationMonths']);
    expect(res.body.values['hr.probationMonths']).toBe(2);
  });

  it('changes an access level, and never what the administrator may do', async () => {
    const before = (await values(admin))['role.employee'] as { name: string; permissions: string[] };
    await save(admin, { 'role.employee': { ...before, permissions: ['reports.view'] } });
    expect(((await values(admin))['role.employee'] as { permissions: string[] }).permissions).toEqual(['reports.view']);
    await plain.get('/api/settings/centre').expect(403);
    await hr.put('/api/settings/centre').send({ changes: [{ key: 'role.employee', value: before, was: before }] }).expect(403);
    await save(admin, { 'role.employee': before });
  });
});

describe('what a change touches', () => {
  const impact = async (key: string, was: unknown, value: unknown) => (await admin.post('/api/settings/centre/impact').send({ changes: [{ key, was, value }] }).expect(200)).body.lines as string[];

  it('counts the open work of a part being switched off', async () => {
    const [line] = await impact('feature.polls', 'on', 'off');
    expect(line).toContain('دیگر نمی‌بینند');
    expect(await impact('feature.polls', 'off', 'on')).toEqual([]);
  });

  it('says how many people a level has and what they get', async () => {
    const [line] = await impact('role.employee', { name: 'همکار', permissions: [] }, { name: 'همکار', permissions: ['reports.view'] });
    expect(line).toMatch(/^۱ همکار/);
    expect(line).toContain('مشاهدهٔ گزارش‌ها');
  });

  it('runs for every part that can be switched off, and counts who holds a role', async () => {
    for (const f of SETTING_FIELDS.filter((x) => x.key.startsWith('feature.'))) expect(await impact(f.key, 'on', 'preview'), f.key).toHaveLength(1);
    expect((await impact('orgRole.finance-manager', { name: 'مدیر مالی', permissions: [] }, { name: 'مدیر مالی', permissions: ['reports.view'] }))[0]).toMatch(/^[۰-۹]+ همکار با نقش «مدیر مالی»/);
    expect(await impact('orgRole.finance-manager', { name: 'مدیر مالی', permissions: [] }, { name: 'مالی', permissions: [] })).toEqual([]);
    expect(await db.select().from(hrRequests)).toEqual([]);
  });

  it('is asked only by who may change it', async () => {
    await hr.post('/api/settings/centre/impact').send({ changes: [{ key: 'feature.polls', was: 'on', value: 'off' }] }).expect(403);
  });
});

describe('the history', () => {
  it('writes who changed what, from what to what, and shows each person their own part', async () => {
    await save(admin, { 'portal.foundingMessage': 'سالگرد مبارک' });
    await admin.post('/api/org/assignments').send({ personIds: [hrId], roleId: 'hr-manager' }).expect(201);
    const [message, manager] = [(await history(admin, '?key=portal.foundingMessage'))[0], (await history(hr, '?key=holder.hr-manager'))[0]];
    expect(message.detail).toContain('سالگرد مبارک');
    expect(manager.detail).toContain('همکار hr1'.replace('1', '۱'));
    expect((await history(hr)).every((e) => e.settingKey && ['hr', 'recruitment', 'holder'].includes(scopeOf(e.settingKey)))).toBe(true);
    await hr.post(`/api/settings/history/${message.id}/undo`).send({}).expect(404);
  });

  it('puts back who held a role, who heads a unit and what a unit is under', async () => {
    const org = async () => (await admin.get('/api/org').expect(200)).body as { units: { id: string; name: string; parentId: string | null; kind: string }[]; assignments: { id: number; roleId: string; personId: string; unitId: string | null }[] };
    const undoLast = async (key: string, by = admin) => {
      const [entry] = await history(admin, `?key=${encodeURIComponent(key)}`);
      expect(entry, key).toMatchObject({ canUndo: true });
      return by.post(`/api/settings/history/${entry.id}/undo`).send({});
    };
    const holders = async (roleId: string, unitId: string | null = null) => (await org()).assignments.filter((a) => a.roleId === roleId && a.unitId === unitId).map((a) => a.personId);

    await admin.post('/api/org/assignments').send({ personIds: [hrId], roleId: 'treasury' }).expect(201);
    expect(await holders('treasury')).toEqual([hrId]);
    expect((await undoLast('holder.treasury', hr)).status).toBe(200);
    expect(await holders('treasury')).toEqual([]);

    // Taken away by hand, then put back.
    await admin.post('/api/org/assignments').send({ personIds: [hrId], roleId: 'treasury' }).expect(201);
    await admin.delete(`/api/org/assignments/${(await org()).assignments.find((a) => a.roleId === 'treasury')!.id}`).expect(200);
    await undoLast('holder.treasury');
    expect(await holders('treasury')).toEqual([hrId]);

    const made = (await admin.post('/api/org/units').send({ name: 'معاونت سابقه', kind: 'deputyship', listed: false }).expect(201)).body as Awaited<ReturnType<typeof org>>;
    const deputyship = made.units.find((u) => u.name === 'معاونت سابقه')!;
    const unit = made.units.find((u) => u.kind === 'unit')!;
    await admin.post('/api/org/assignments').send({ personIds: [hrId], roleId: 'unit-head', unitId: unit.id }).expect(201);
    await admin.patch(`/api/org/units/${unit.id}`).send({ parentId: deputyship.id }).expect(200);
    // Where a unit stands is for whoever manages the settings.
    expect((await undoLast(`unit.${unit.id}`, hr)).status).toBe(404);
    expect((await undoLast(`unit.${unit.id}`)).status).toBe(200);
    expect((await org()).units.find((u) => u.id === unit.id)!.parentId).toBe(unit.parentId);
    expect((await undoLast(`holder.head@${unit.id}`)).status).toBe(200);
    expect(await holders('unit-head', unit.id)).toEqual([]);
  });

  it('gives permissions through a role, from the table and back from the history', async () => {
    const key = 'orgRole.treasury';
    const before = (await values(admin))[key] as { permissions: string[] };
    await hr.put('/api/settings/centre').send({ changes: [{ key, value: before, was: before }] }).expect(403);
    await save(admin, { [key]: { ...before, permissions: ['reports.view'] } });
    expect(((await values(admin))[key] as { permissions: string[] }).permissions).toEqual(['reports.view']);
    const [entry] = await history(admin, `?key=${key}`);
    expect(entry.detail).toContain('داده شد: مشاهدهٔ گزارش‌ها');
    await admin.post(`/api/settings/history/${entry.id}/undo`).send({}).expect(200);
    expect(((await values(admin))[key] as { permissions: string[] }).permissions).toEqual([]);
  });

  it('puts an old value back, once, and writes that too', async () => {
    await save(admin, { 'hr.maxPerMonth': 1 });
    await save(admin, { 'hr.maxPerMonth': 2 });
    const [entry] = await history(hr, '?key=hr.maxPerMonth');
    expect(entry.canUndo).toBe(true);
    const res = await hr.post(`/api/settings/history/${entry.id}/undo`).send({}).expect(200);
    expect(res.body.values['hr.maxPerMonth']).toBe(1);
    const [undo, undone] = await history(hr, '?key=hr.maxPerMonth');
    expect(undo.isUndo).toBe(true);
    expect(undone.undone?.by).toBe('همکار hr1');
    expect(undone.canUndo).toBe(false);
    await hr.post(`/api/settings/history/${entry.id}/undo`).send({}).expect(409);
  });

  it('asks first when the setting was changed again since', async () => {
    await save(admin, { 'meetings.approvalDays': 3 });
    const [entry] = await history(admin, '?key=meetings.approvalDays');
    await save(admin, { 'meetings.approvalDays': 7 });
    const refused = await admin.post(`/api/settings/history/${entry.id}/undo`).send({}).expect(409);
    expect(refused.body.code).toBe('changed-since');
    await admin.post(`/api/settings/history/${entry.id}/undo`).send({ force: true }).expect(200);
  });

  it('takes a rename of a unit back, with everyone in it', async () => {
    await admin.post('/api/settings/departments/rename').send({ from: 'فروش', to: 'فروش مسکونی' }).expect(200);
    const [entry] = await history(admin, '?key=rename.departments');
    expect(entry.canUndo).toBe(true);
    await admin.post(`/api/settings/history/${entry.id}/undo`).send({}).expect(200);
    expect((await ensureSettings()).departments).toContain('فروش');
    const people = (await admin.get('/api/employees').expect(200)).body as { username: string; department: string }[];
    expect(people.find((p) => p.username === 'plain')?.department).toBe('فروش');
  });

  it('goes back page by page', async () => {
    const all = await history(admin);
    const older = await history(admin, `?before=${all[0].id}`);
    expect(older[0].id).toBeLessThan(all[0].id);
  });
});

describe('connections, jobs and errors', () => {
  it('shows the state of each connection without anything secret', async () => {
    await hr.get('/api/settings/connections').expect(403);
    const list = (await admin.get('/api/settings/connections').expect(200)).body as { id: string; state: string }[];
    expect(list.map((c) => c.id)).toEqual(['rahkaran', 'sales', 'crm', 'directory', 'mail', 'push', 'ocr']);
    expect(list.find((c) => c.id === 'rahkaran')?.state).toBe('off');
    expect(JSON.stringify(list)).not.toContain(config.sessionSecret);
    await admin.post('/api/settings/connections/nothing/test').expect(404);
    const res = await admin.post('/api/settings/connections/rahkaran/test');
    expect(res.body.ok ?? false).toBe(false);
    const health = (await admin.get('/api/settings/health').expect(200)).body;
    expect(health.server).toMatch(/^(ok|warning)$/);
    expect((await hr.get('/api/settings/health').expect(200)).body).toEqual({ connectionErrors: 0, server: null });
  });

  it('keeps how the last run of each job went', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let broken = true;
    registerJobs([
      { id: 'good', label: 'سالم', when: 'هر دقیقه', run: async () => undefined },
      { id: 'bad', label: 'خراب', when: 'هر دقیقه', run: async () => { if (broken) throw new Error('نشد'); } },
    ]);
    await runJobs();
    expect(jobStatuses().map((j) => [j.id, j.failing])).toEqual([['good', false], ['bad', true]]);
    broken = false;
    await runJobs();
    const bad = jobStatuses()[1];
    expect(bad.failing).toBe(false);
    expect(bad.lastError?.message).toBe('نشد');
    expect((await admin.get('/api/settings/jobs').expect(200)).body).toHaveLength(2);
    registerJobs([]);
    quiet.mockRestore();
  });

  it('keeps the server’s errors without passwords or the values of a query', async () => {
    clearServerErrors();
    noteServerError(['Mail error:', new Error(`cannot reach smtp://portal:hunter22@mail:25 with ${config.sessionSecret}`)]);
    noteServerError([Object.assign(new Error('Failed query: select * from employees where phone = 0912'), { cause: new Error('relation is missing') })]);
    noteServerError([Object.assign(new Error('Failed query: select * from employees where phone = 0913'), { cause: new Error('relation is missing') })]);
    const list = serverErrors();
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ message: 'relation is missing', count: 2 });
    expect(list[1].message).not.toContain('hunter22');
    expect(list[1].message).not.toContain(config.sessionSecret);
    await hr.get('/api/settings/errors').expect(403);
    expect((await admin.get('/api/settings/errors').expect(200)).body).toHaveLength(2);
    expect((await admin.delete('/api/settings/errors').expect(200)).body).toEqual([]);
  });

  it('lists the forms with the roles that sign them', async () => {
    await plain.get('/api/settings/forms').expect(403);
    const forms = (await hr.get('/api/settings/forms').expect(200)).body as { id: string; roles: string[]; steps: { signer: string }[] }[];
    expect(forms.length).toBeGreaterThan(3);
    expect(forms.some((f) => f.roles.includes('finance-manager'))).toBe(true);
    const known = ((await hr.get('/api/org').expect(200)).body.roles as { id: string }[]).map((r) => r.id);
    for (const f of forms) for (const id of f.roles) expect(known, id).toContain(id);
  });
});

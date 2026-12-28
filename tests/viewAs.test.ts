import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { FEATURES } from '../shared/features';
import { ADMIN, app, createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;

describe('an administrator looking at the portal as an ordinary colleague', () => {
  let admin: Agent;
  let colleague: Awaited<ReturnType<typeof createEmployee>>;
  const features = async (agent: request.Agent) => (await agent.get('/api/settings').expect(200)).body.features;
  const me = async (agent: request.Agent) => (await agent.get('/api/auth/me').expect(200)).body.user;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    colleague = await createEmployee(admin, { username: 'view.colleague' });
  });
  afterAll(() => pool.end());

  it('gives them the parts and the access of a colleague, and themselves back again', async () => {
    const before = await me(admin);
    expect(before).toMatchObject({ role: 'admin', asColleague: false });
    const own = await features(admin);
    expect(own.tasks).toBe('preview');

    await admin.post('/api/auth/view').send({ as: 'colleague' }).expect(200);
    const seen = await me(admin);
    expect(seen).toMatchObject({ id: before.id, role: 'employee', permissions: [], asColleague: true });
    expect(await features(admin)).toEqual(await features(colleague.agent));
    await admin.get('/api/tasks').expect(200, { mine: [], given: [], recipients: [] });
    await admin.get('/api/settings/features').expect(403);
    await admin.put('/api/settings').send({ departments: ['x'] }).expect(403);

    await admin.post('/api/auth/view').send({ as: 'self' }).expect(200);
    expect(await me(admin)).toMatchObject({ role: 'admin', asColleague: false });
    expect(await features(admin)).toEqual(own);
  });

  it('leaves them out of the pilot group even when they are named in it or everyone is', async () => {
    const { id } = await me(admin);
    await admin.put('/api/settings/pilot').send({ roles: ['employee'], userIds: [id] }).expect(200);
    await admin.post('/api/auth/view').send({ as: 'colleague' }).expect(200);
    const seen = await features(admin);
    for (const f of FEATURES.filter((x) => x.defaultState === 'preview')) expect(seen, f.key).not.toHaveProperty(f.key);
    await admin.post('/api/auth/view').send({ as: 'self' }).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [] }).expect(200);
  });

  it('is for administrators, only on this browser, and ends with a new sign-in', async () => {
    await colleague.agent.post('/api/auth/view').send({ as: 'colleague' }).expect(403);
    // A cookie of one's own making takes nothing away from a colleague and gives nothing either.
    expect((await request(app).get('/api/auth/me').set('Cookie', 'roya_view=colleague')).status).toBe(401);

    const other = request.agent(app);
    await other.post('/api/auth/login').send(ADMIN).expect(200);
    await admin.post('/api/auth/view').send({ as: 'colleague' }).expect(200);
    expect((await me(other)).role).toBe('admin');
    await admin.post('/api/auth/login').send(ADMIN).expect(200);
    expect((await me(admin)).role).toBe('admin');
  });

  it('changes nothing about their account', async () => {
    await admin.post('/api/auth/view').send({ as: 'colleague' }).expect(200);
    const { id } = await me(admin);
    await admin.post('/api/auth/view').send({ as: 'self' }).expect(200);
    const people = (await admin.get('/api/employees').expect(200)).body;
    expect((people.employees ?? people).find((e: { id: string }) => e.id === id).role).toBe('admin');
  });
});

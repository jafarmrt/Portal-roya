import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { db, pool } from '../server/db/index';
import { settings, staffingRequests } from '../server/db/schema';
import { adoptOrg } from '../server/org';
import { branchTitle, buildOrg, searchPeople, unitsLedBy } from '../shared/orgChart';
import { app, createEmployee, resetDatabase, setupAdmin } from './helpers';

const person = (id: string, managerId: string | null, extra: Partial<{ position: string; department: string; firstName: string }> = {}) => ({
  id,
  firstName: extra.firstName ?? id,
  lastName: 'نمونه',
  position: extra.position ?? 'کارشناس',
  department: extra.department ?? 'فروش',
  directManagerId: managerId,
});

describe('the org chart tree (shared)', () => {
  const people = [
    person('chair', null, { position: 'رئیس هیئت‌مدیره', department: 'مدیریت' }),
    person('ceo', 'chair', { position: 'مدیرعامل', department: 'مدیریت' }),
    person('sales', 'ceo', { position: 'معاون فروش' }),
    person('rep1', 'sales'),
    person('rep2', null), // reports to the head of «فروش» through the unit
    person('it', 'ceo', { department: 'فناوری اطلاعات' }),
    person('blank', 'ceo', { position: '' }),
    person('alone', null, { department: 'طراحی' }),
    person('loopA', 'loopB'),
    person('loopB', 'loopA'),
  ];
  const heads = new Map([['فروش', 'sales']]);
  const org = buildOrg(people, heads, ['ceo']);

  it('puts the top with the most people under them at the top, and the unit head over those without a manager', () => {
    expect(org.root?.id).toBe('chair');
    expect(org.reportsOf('sales').map((p) => p.id).sort()).toEqual(['rep1', 'rep2']);
    expect(org.sizeOf('chair')).toBe(5);
    expect(org.chainOf('rep2').map((p) => p.id)).toEqual(['rep2', 'sales', 'ceo', 'chair']);
  });

  it('lists managers first among a person’s reports', () => {
    expect(org.reportsOf('ceo').map((p) => p.id)).toEqual(['sales', 'it']);
  });

  it('keeps people without a position or unit out of the tree, and lists lone tops apart', () => {
    expect(org.incomplete.map((p) => p.id)).toEqual(['blank']);
    expect(org.loose.map((p) => p.id)).toEqual(['alone']);
  });

  it('breaks a reporting cycle instead of losing its people', () => {
    expect(org.otherRoots.map((p) => p.id)).toHaveLength(1);
    expect(['loopA', 'loopB']).toContain(org.otherRoots[0].id);
  });

  it('names a branch by its deputyship, else the unit', () => {
    const deputies = [{ id: 'd', title: 'معاونت فروش و بازاریابی', personId: 'sales', departments: ['فروش', 'بازاریابی'] }];
    expect(branchTitle(org.byId.get('sales')!, deputies)).toBe('معاونت فروش و بازاریابی');
    expect(branchTitle(org.byId.get('it')!, deputies)).toBe('فناوری اطلاعات');
    expect([...unitsLedBy('sales', heads, deputies)].sort()).toEqual(['بازاریابی', 'فروش']);
  });

  it('finds people by every word, with Arabic letters and half-spaces read as Persian', () => {
    expect(searchPeople(people, 'معاون فروش').map((p) => p.id)).toEqual(['sales']);
    expect(searchPeople(people, 'رئيس هيئت').map((p) => p.id)).toEqual(['chair']);
    expect(searchPeople(people, '  ')).toEqual([]);
  });
});

describe('GET /api/orgchart', () => {
  let admin: Awaited<ReturnType<typeof setupAdmin>>;
  let deputy: Awaited<ReturnType<typeof createEmployee>>;
  let colleague: Awaited<ReturnType<typeof createEmployee>>;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    deputy = await createEmployee(admin, { username: 'org.deputy' });
    colleague = await createEmployee(admin, { username: 'org.colleague' });
    await db
      .update(settings)
      .set({
        // As a portal from before the organisation's roles has it; the first start takes it over.
        orgAdoption: null,
        recruitment: {
          deputies: [
            { id: 'sales', title: 'معاونت فروش', personId: deputy.id, departments: ['فروش'] },
            { id: 'empty', title: 'معاونت خالی', personId: null, departments: [] },
          ],
          finalApproverIds: [deputy.id],
        },
      })
      .where(eq(settings.id, 'global'));
    await adoptOrg();
    const base = { requesterName: 'x', requestDate: '1405/09/01', headcount: 2, reason: 'محرمانه', proposedGrade: 2 as const, formCode: 'F-HR-010', formRevision: '01' };
    await db.insert(staffingRequests).values([
      { ...base, id: 'r1', number: '1405/001', department: 'فروش', jobTitle: 'کارشناس فروش', status: 'approved' },
      { ...base, id: 'r2', number: '1405/002', department: 'فروش', jobTitle: 'در گردش', status: 'pending' },
    ]);
  });
  afterAll(() => pool.end());

  it('gives the deputyships with someone in them, and no seats while recruitment is hidden', async () => {
    const body = (await colleague.agent.get('/api/orgchart').expect(200)).body;
    expect(body.deputies).toEqual([{ id: 'sales', title: 'معاونت فروش', personId: deputy.id, departments: ['فروش'] }]);
    expect(body.leaderIds).toEqual([deputy.id]);
    expect(body.vacancies).toEqual([]);
  });

  it('shows every colleague the open seats of approved requests, by title only', async () => {
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [colleague.id] }).expect(200);
    const body = (await colleague.agent.get('/api/orgchart').expect(200)).body;
    expect(body.vacancies).toEqual([{ id: 'r1', department: 'فروش', jobTitle: 'کارشناس فروش', open: 2 }]);
    expect(JSON.stringify(body)).not.toContain('محرمانه');
  });

  it('tells a visitor nothing while the directory is closed to guests', async () => {
    const body = (await request(app).get('/api/orgchart').expect(200)).body;
    expect(body).toEqual({ deputies: [], leaderIds: [], vacancies: [] });
  });
});

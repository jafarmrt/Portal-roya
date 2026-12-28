import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { hrBatches, hrRequests } from '../server/db/schema';
import { FINISHED_PAGE } from '../shared/hrServices';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Person = Awaited<ReturnType<typeof createEmployee>>;
interface Listed {
  requests: { id: string; status: string }[];
  older: number;
}

const FINISHED = 1200;

describe('the lists of requests, past a thousand of them', () => {
  let hrManager: Person;
  let colleague: Person;
  let other: Person;
  const read = async (p: Person, query = '') => (await p.agent.get(`/api/hr/requests${query}`).expect(200)).body as Listed;

  beforeAll(async () => {
    await resetDatabase();
    const admin = await setupAdmin();
    hrManager = await createEmployee(admin, { username: 'list.hr', department: 'd' });
    colleague = await createEmployee(admin, { username: 'list.one', department: 'فروش' });
    other = await createEmployee(admin, { username: 'list.two', department: 'فروش' });
    await admin.put('/api/settings/features/hrServices').send({ state: 'on' }).expect(200);
    await admin.put('/api/hr/settings').send({ org: { hrManagerIds: [hrManager.id] } }).expect(200);
    const row = (i: number, p: Person, name: string, status: 'pending' | 'done') => ({
      id: `r${i}`,
      form: 'mission' as const,
      number: `1404/${String(i).padStart(4, '0')}`,
      requesterId: p.id,
      requesterName: name,
      subjectId: p.id,
      subjectName: name,
      department: 'فروش',
      requestDate: '1404/01/01',
      data: { destination: i === 3 ? 'كاشان' : 'یزد', purpose: 'بازدید', fromDate: '1404/01/01', toDate: '1404/01/02', costs: [] },
      status,
      steps: ['hr'],
      stepIndex: status === 'done' ? 1 : 0,
      formCode: 'F-HR-009',
      formRevision: '05',
      createdAt: new Date(Date.UTC(2025, 0, 1, 0, i)),
    });
    // The oldest: one still waiting, one of the colleague's own, one to be searched for; then a thousand and more after them.
    await db.insert(hrRequests).values([
      row(1, other, 'همکار دیگر', 'pending'),
      row(2, colleague, 'همکار اول', 'done'),
      ...Array.from({ length: FINISHED }, (_, i) => row(i + 3, other, 'همکار دیگر', 'done' as const)),
    ]);
    await db.insert(hrBatches).values(Array.from({ length: 40 }, (_, i) => ({ id: `b${i}`, number: `1404/01-${i + 1}`, listDate: '1404/01/15', status: 'closed' as const, preparedByName: 'x' })));
  });
  afterAll(() => pool.end());

  it('a request still waiting is listed however many came after it; the finished ones come by pages', async () => {
    const all = await read(hrManager);
    expect(all.requests.some((r) => r.id === 'r1')).toBe(true);
    expect(all.requests).toHaveLength(FINISHED_PAGE + 1);
    expect(all.older).toBe(FINISHED + 1 - FINISHED_PAGE);
    const more = await read(hrManager, '?finished=5000');
    expect(more).toMatchObject({ older: 0 });
    expect(more.requests).toHaveLength(FINISHED + 2);
  });

  it('a search looks through all of them, however the word is typed', async () => {
    const found = await read(hrManager, `?q=${encodeURIComponent('کاشان')}`);
    expect(found.requests.filter((r) => r.status === 'done').map((r) => r.id)).toEqual(['r3']);
    expect((await read(hrManager, `?q=${encodeURIComponent('۱۴۰۴/۰۰۰۴')}`)).requests.map((r) => r.id)).toContain('r4');
  });

  it('a colleague has all of their own, and nobody else’s', async () => {
    expect((await read(colleague)).requests.map((r) => r.id)).toEqual(['r2']);
    expect((await read(other)).requests).toHaveLength(FINISHED + 1);
  });

  it('every advance list is there, the old ones too', async () => {
    expect((await hrManager.agent.get('/api/hr/advances').expect(200)).body.batches).toHaveLength(40);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { allDesks, DEFAULT_DESKS, desksOf, parseDeskLink } from '../shared/desks';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

afterAll(() => pool.end());

describe('the desks of the roles', () => {
  it('reads links to pages, places inside them and systems', () => {
    expect(parseDeskLink('page:documents')).toMatchObject({ kind: 'page', module: 'documents', focus: '' });
    expect(parseDeskLink('page:hr/list')).toMatchObject({ module: 'hr', focus: 'list', label: 'فهرست مساعده' });
    expect(parseDeskLink('system:crm:1')).toEqual({ kind: 'system', id: 'crm:1' });
    for (const bad of ['page:nothing', 'page:hr/settings', 'page:dashboard', 'page:search', 'system:', 'documents', '']) expect(parseDeskLink(bad)).toBeNull();
    for (const link of Object.values(DEFAULT_DESKS).flat()) expect(parseDeskLink(link)).not.toBeNull();
  });

  it('shows each desk of a person once, the one of the main role first', () => {
    const role = (desk: Parameters<typeof desksOf>[0][number]['desk'], isPrimary = false) => ({ desk, isPrimary });
    expect(desksOf([role(''), role('finance'), role('sales', true), role('finance')])).toEqual(['sales', 'finance']);
    expect(desksOf([role('')])).toEqual([]);
  });

  describe('arranged by the administrator', () => {
    let admin: Awaited<ReturnType<typeof setupAdmin>>;
    let colleague: Awaited<ReturnType<typeof createEmployee>>;
    beforeAll(async () => {
      await resetDatabase();
      admin = await setupAdmin();
      colleague = await createEmployee(admin, { username: 'a.desk' });
      await admin.put('/api/settings/features/myWork').send({ state: 'on' }).expect(200);
    });

    it('changes one desk and leaves the others', async () => {
      expect((await colleague.agent.get('/api/settings').expect(200)).body.desks).toEqual(allDesks(null));
      await admin.put('/api/settings').send({ desks: { sales: ['system:1', 'page:documents', 'page:documents'] } }).expect(200);
      await admin.put('/api/settings').send({ desks: { finance: [] } }).expect(200);
      expect((await colleague.agent.get('/api/settings').expect(200)).body.desks).toEqual({ ...DEFAULT_DESKS, sales: ['system:1', 'page:documents'], finance: [] });
    });

    it('takes only known desks and pages, from who manages the settings', async () => {
      await admin.put('/api/settings').send({ desks: { sales: ['page:nothing'] } }).expect(400);
      await admin.put('/api/settings').send({ desks: { kitchen: [] } }).expect(400);
      await colleague.agent.put('/api/settings').send({ desks: { sales: [] } }).expect(403);
    });
  });
});

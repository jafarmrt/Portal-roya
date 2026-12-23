import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { allDesks, allExtras, changedExtras, DEFAULT_DESKS, DEFAULT_EXTRAS, desksOf, heldLinks, parseDeskLink, shelfNames } from '../shared/desks';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

afterAll(() => pool.end());

describe('the desks of the roles', () => {
  it('reads links to pages, places inside them and systems', () => {
    expect(parseDeskLink('page:documents')).toMatchObject({ kind: 'page', module: 'documents', focus: '' });
    expect(parseDeskLink('page:hr/list')).toMatchObject({ module: 'hr', focus: 'list', label: 'فهرست مساعده' });
    expect(parseDeskLink('system:crm:1')).toEqual({ kind: 'system', id: 'crm:1' });
    expect(parseDeskLink('page:hr/new-mission')).toMatchObject({ module: 'hr', focus: 'new-mission' });
    expect(parseDeskLink('docs:لیست قیمت')).toEqual({ kind: 'docs', category: 'لیست قیمت', label: 'لیست قیمت' });
    for (const bad of ['docs:', 'docs: لیست', `docs:${'آ'.repeat(61)}`, 'page:desk', 'page:nothing', 'page:hr/settings', 'page:dashboard', 'page:search', 'system:', 'documents', '']) expect(parseDeskLink(bad)).toBeNull();
    for (const link of [...Object.values(DEFAULT_DESKS), ...Object.values(DEFAULT_EXTRAS)].flat()) expect(parseDeskLink(link)).not.toBeNull();
  });

  it('shows each desk of a person once, the one of the main role first', () => {
    const role = (desk: Parameters<typeof desksOf>[0][number]['desk'], isPrimary = false) => ({ desk, isPrimary });
    expect(desksOf([role(''), role('finance'), role('sales', true), role('finance')])).toEqual(['sales', 'finance']);
    expect(desksOf([role('')])).toEqual([]);
  });

  it('adds what a role has of its own after its desk, each link once', () => {
    const roles = [
      { roleId: 'finance-expert', desk: 'finance' as const, isPrimary: false },
      { roleId: 'sales-project', desk: 'sales' as const, isPrimary: true },
    ];
    const held = heldLinks({ sales: ['docs:لیست قیمت'], finance: ['page:hr/list', 'docs:لیست قیمت'] }, { 'sales-project': ['docs:نمونه پروژه‌ها', 'docs:لیست قیمت'] }, roles);
    expect(held).toEqual([
      { link: 'docs:لیست قیمت', desk: 'sales' },
      { link: 'docs:نمونه پروژه‌ها', desk: 'sales' },
      { link: 'page:hr/list', desk: 'finance' },
    ]);
    // The four sales lines share one desk and differ in what is added.
    const shelves = (roleId: string) => heldLinks(null, null, [{ roleId, desk: 'sales', isPrimary: true }]).map((h) => h.link);
    expect(shelves('sales-agency')).toEqual([...DEFAULT_DESKS.sales, 'docs:فهرست نمایندگان']);
    expect(shelves('sales-branch')).toEqual(DEFAULT_DESKS.sales);
    expect(shelfNames(null, null)).toContain('نمونه پروژه‌ها');
  });

  it('keeps only the extras that differ from the start, and an emptied one stays empty', () => {
    expect(changedExtras({ ...DEFAULT_EXTRAS })).toEqual({});
    const { 'sales-agency': _gone, ...rest } = DEFAULT_EXTRAS;
    expect(changedExtras(rest)).toEqual({ 'sales-agency': [] });
    expect(allExtras({ 'sales-agency': [] })).toEqual(rest);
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

    it('gives single roles links of their own', async () => {
      const extras = { ...DEFAULT_EXTRAS, 'sales-branch': ['docs:گزارش شعبه'] };
      await admin.put('/api/settings').send({ deskExtras: extras }).expect(200);
      expect((await colleague.agent.get('/api/settings').expect(200)).body.deskExtras).toEqual(extras);
      await admin.put('/api/settings').send({ deskExtras: { 'sales-branch': ['page:nothing'] } }).expect(400);
      await colleague.agent.put('/api/settings').send({ deskExtras: {} }).expect(403);
      await admin.put('/api/settings').send({ deskExtras: DEFAULT_EXTRAS }).expect(200);
    });

    it('takes only known desks and pages, from who manages the settings', async () => {
      await admin.put('/api/settings').send({ desks: { sales: ['page:nothing'] } }).expect(400);
      await admin.put('/api/settings').send({ desks: { kitchen: [] } }).expect(400);
      await colleague.agent.put('/api/settings').send({ desks: { sales: [] } }).expect(403);
    });
  });
});

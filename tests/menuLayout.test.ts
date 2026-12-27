import type request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addGroup,
  cleanLayout,
  editEntry,
  hiddenInMenu,
  isGroup,
  layoutChange,
  layoutProblem,
  MENU_PAGES,
  MENU_TEMPLATES,
  type MenuLayout,
  moveEntry,
  pagesOf,
  placePage,
  removeGroup,
  shownMenu,
  unplacedPages,
} from '../shared/menuLayout';
import { featureState } from '../shared/features';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

const template = (id: string) => MENU_TEMPLATES.find((t) => t.id === id)!.layout;
const classic = template('classic');
const grouped = template('grouped');
const ids = (layout: MenuLayout) => layout.entries.map((e) => (isGroup(e) ? `${e.group}(${e.pages.map((p) => p.page).join()})` : e.page));

describe('a layout of the menu', () => {
  it('starts from two menus that hold every page once', () => {
    for (const { layout } of MENU_TEMPLATES) {
      expect(pagesOf(layout).map((p) => p.page).sort()).toEqual([...MENU_PAGES].sort());
      expect(cleanLayout(layout, true)).toEqual(layout);
      expect(layoutProblem(layout)).toBeNull();
    }
  });

  it('leaves out what it does not know and what is there twice', () => {
    const clean = cleanLayout({ entries: [{ page: 'dashboard' }, { page: 'dashboard' }, { page: 'gone' }, { page: 'search' }, { page: 'admin' }, { group: 'x', name: ' ابزار ', pages: [{ page: 'news', name: ' خبرها ' }, { page: 'polls', name: 'نظرسنجی‌ها' }] }] });
    expect(clean.entries).toEqual([{ page: 'dashboard' }, { page: 'admin' }, { group: 'x', name: 'ابزار', pages: [{ page: 'news', name: 'خبرها' }, { page: 'polls' }] }]);
  });

  it('never hides the way home and the way back to the settings', () => {
    const clean = cleanLayout({ entries: [{ page: 'dashboard', hidden: true }, { group: 'manage', name: 'مدیریت', hidden: true, pages: [{ page: 'admin', hidden: true }] }, { page: 'news', hidden: true }] });
    expect(hiddenInMenu(clean, 'dashboard')).toBe(false);
    expect(hiddenInMenu(clean, 'admin')).toBe(false);
    expect(hiddenInMenu(clean, 'news')).toBe(true);
    expect(hiddenInMenu(cleanLayout({ entries: [] }), 'admin')).toBe(false);
  });

  it('keeps a page of a later version out of the menu until it is placed', () => {
    const older: MenuLayout = { entries: classic.entries.filter((e) => isGroup(e) || e.page !== 'polls') };
    expect(unplacedPages(cleanLayout(older))).toEqual(['polls']);
    expect(shownMenu(cleanLayout(older), () => true).some((e) => !isGroup(e) && e.page === 'polls')).toBe(false);
    // Published again without a place for it, it is one of the hidden ones; given a place, it stands before «مدیریت».
    expect(unplacedPages(cleanLayout(older, true))).toEqual([]);
    expect(hiddenInMenu(cleanLayout(older, true), 'polls')).toBe(true);
    expect(ids(placePage(older, 'polls', null)).at(-2)).toBe('polls');
  });

  it('shows each person what they are offered, without empty groups', () => {
    const menu = shownMenu(grouped, (id) => ['dashboard', 'news', 'documents'].includes(id));
    expect(ids({ entries: menu })).toEqual(['dashboard', 'org(news)', 'knowledge(documents)']);
    expect(shownMenu(editEntry(grouped, 'group:org', { hidden: true }), (id) => id === 'news')).toEqual([]);
  });

  it('is rearranged one step at a time', () => {
    const start: MenuLayout = { entries: [{ page: 'dashboard' }, { group: 'a', name: 'الف', pages: [{ page: 'news' }, { page: 'polls' }] }, { page: 'admin' }] };
    expect(ids(moveEntry(start, 'group:a', 1))).toEqual(['dashboard', 'admin', 'a(news,polls)']);
    expect(ids(moveEntry(start, 'page:polls', -1))).toEqual(['dashboard', 'a(polls,news)', 'admin']);
    expect(ids(moveEntry(start, 'page:dashboard', -1))).toEqual(ids(start));
    expect(ids(placePage(start, 'news', null))).toEqual(['dashboard', 'a(polls)', 'news', 'admin']);
    expect(ids(placePage(start, 'dashboard', 'a'))).toEqual(['a(news,polls,dashboard)', 'admin']);
    expect(ids(removeGroup(start, 'a'))).toEqual(['dashboard', 'news', 'polls', 'admin']);
    expect(ids(addGroup(addGroup(start, 'ب'), 'پ'))).toEqual(['dashboard', 'a(news,polls)', 'admin', 'g1()', 'g2()']);
    expect(ids(addGroup(classic, 'ب')).slice(-2)[0]).toBe('g1()');
    expect(editEntry(editEntry(start, 'page:news', { name: 'خبر', hidden: true }), 'page:news', { name: undefined, hidden: false })).toEqual(start);
  });

  it('says what changed', () => {
    const next = editEntry(editEntry(classic, 'page:polls', { hidden: true }), 'page:news', { name: 'خبرها' });
    expect(layoutChange(classic, next)).toBe('پنهان: «نظرسنجی‌ها»؛ نام: «اخبار و اطلاعیه‌ها» ← «خبرها»');
    expect(layoutChange(classic, moveEntry(classic, 'page:news', 1))).toBe('ترتیب و جای گزینه‌ها');
  });
});

describe('publishing the menu', () => {
  let admin: request.Agent;
  let sara: request.Agent;
  const menuOf = async (agent: request.Agent) => (await agent.get('/api/settings').expect(200)).body.menu as MenuLayout | null;
  const saved = async () => (await admin.get('/api/settings/centre').expect(200)).body.values['portal.menu'] as MenuLayout | null;
  const publish = async (value: unknown) => {
    const was = await saved();
    return admin.put('/api/settings/centre').send({ changes: [{ key: 'portal.menu', value, was }] }).expect(200);
  };

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sara = (await createEmployee(admin, { username: 'sara' })).agent;
  });

  it('changes nothing by itself: no menu is published and the older home page stays', async () => {
    expect(await menuOf(sara)).toBeNull();
    expect(await saved()).toBeNull();
    expect((await admin.get('/api/settings').expect(200)).body.features.roleHome).toBeUndefined();
    // Whoever chose a state for the new home page before keeps it.
    expect(featureState({ states: { roleHome: 'preview' } }, 'roleHome')).toBe('preview');
  });

  it('gives everyone the published menu without what is hidden, and takes it back from the history', async () => {
    const value = editEntry(classic, 'page:polls', { hidden: true });
    const was = await saved();
    const { lines } = (await admin.post('/api/settings/centre/impact').send({ changes: [{ key: 'portal.menu', value, was }] }).expect(200)).body;
    expect(lines).toHaveLength(1);
    expect(await menuOf(sara)).toBeNull();

    expect((await publish(value)).body.failed).toEqual([]);
    const menu = (await menuOf(sara))!;
    expect(pagesOf(menu).some((p) => p.page === 'polls')).toBe(false);
    expect(menu.entries).toHaveLength(classic.entries.length - 1);

    const [entry] = (await admin.get('/api/settings/history?key=portal.menu').expect(200)).body.items;
    expect(entry.detail).toBe('انتشار منوی منوساز');
    await admin.post(`/api/settings/history/${entry.id}/undo`).send({}).expect(200);
    expect(await menuOf(sara)).toBeNull();
  });

  it('refuses a group without a name, and anyone who may not change the settings', async () => {
    const res = await publish({ entries: [{ group: 'a', name: '  ', pages: [{ page: 'news' }] }] });
    expect(res.body.failed[0].message).toContain('نام هر گروه');
    expect(await saved()).toBeNull();
    await sara.put('/api/settings').send({ menu: classic }).expect(403);
  });

  it('shows someone without settings of their own no history of the others', async () => {
    await publish(classic);
    const role = await admin.post('/api/roles').send({ name: 'مسئول رویداد', description: '', permissions: ['events.manage'] }).expect(201);
    const { agent } = await createEmployee(admin, { username: 'events1', role: role.body.id });
    expect((await agent.get('/api/settings/history').expect(200)).body.items).toEqual([]);
  });
});

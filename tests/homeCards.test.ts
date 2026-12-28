import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { allLayouts, changedLayouts, cleanCards, DESK_CARDS, deskCards, DEFAULT_FIXED, DEFAULT_LAYOUTS, EMPTY_HOME, EVERYONE, HOME_CARDS, homeCard, type HomeCardId, homeOf, homeRows, LAYOUT_OWNERS, myHomeFrom, type MyHome, reorder, roleCards } from '../shared/homeCards';
import { BUILT_IN_ORG_ROLES } from '../shared/org';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

afterAll(() => pool.end());

const seller = [{ roleId: 'sales-project', desk: 'sales' }];
const choose = (over: Partial<Parameters<typeof homeOf>[0]> = {}) => homeOf({ layouts: {}, fixed: DEFAULT_FIXED, mine: EMPTY_HOME, roles: seller, offered: () => true, ...over });
const mine = (over: Partial<MyHome>): MyHome => ({ ...EMPTY_HOME, ...over });

describe('the card library of the home pages', () => {
  it('has a start for every desk and for everyone else, made of known cards with work above news', () => {
    expect(Object.keys(DEFAULT_LAYOUTS).sort()).toEqual(LAYOUT_OWNERS.map((o) => o.id).sort());
    for (const cards of Object.values(DEFAULT_LAYOUTS)) {
      expect(cards).toEqual(cleanCards(cards));
      expect(cards.slice(0, 2)).toEqual(['myTasks', 'today']);
    }
    for (const role of BUILT_IN_ORG_ROLES) if (role.desk) expect(DEFAULT_LAYOUTS[role.desk]).toBeDefined();
  });

  it('drops unknown and repeated cards, and never lets news stand above work', () => {
    expect(cleanCards(['news', 'nothing', 'todos', 'news', 'myTasks'])).toEqual(['todos', 'myTasks', 'news']);
  });

  it('gives the desk of the person, a role its own arrangement, and everyone else the common one', () => {
    expect(choose().shown).toEqual(DEFAULT_LAYOUTS.sales);
    expect(choose({ roles: [{ roleId: 'it-expert', desk: '' }] }).shown).toEqual(DEFAULT_LAYOUTS[EVERYONE]);
    const layouts = { 'role:sales-project': cleanCards(['myTasks', 'today', 'calendar']) };
    expect(choose({ layouts }).shown).toEqual(['myTasks', 'today', 'calendar']);
    expect(choose({ layouts, roles: [{ roleId: 'sales-retail', desk: 'sales' }] }).shown).toEqual(DEFAULT_LAYOUTS.sales);
  });

  it('makes «میز من» of work alone: the same start for everyone, then the cards of the roles', () => {
    const cards = deskCards({ roles: seller, offered: () => true });
    expect(cards.slice(0, 5)).toEqual(['myTasks', 'today', 'firstWeek', 'onboarding', 'todos']);
    expect(cards.slice(5, 9)).toEqual(['tools', 'salesTarget', 'followUps', 'yearPath']);
    expect(new Set(cards).size).toBe(cards.length);
    expect(cards.every((id) => homeCard(id).band === 'work')).toBe(true);
    expect(cards).not.toContain('calendar');
    // Whoever heads a unit or has a target has its card, whatever their role; the year of the company is for the desks that hold it.
    const others = deskCards({ roles: [], offered: () => true });
    expect(others).toEqual(expect.arrayContaining([...DESK_CARDS, 'unit', 'salesTarget', 'followUps', 'hr']));
    expect(others).not.toContain('yearPath');
    expect(deskCards({ roles: seller, offered: (id) => id !== 'todos' })).not.toContain('todos');
  });

  it('brings the cards of a second role after those of the main one', () => {
    const layouts = { sales: cleanCards(['myTasks', 'tools', 'news']), management: cleanCards(['myTasks', 'unit', 'birthdays']) };
    const roles = [...seller, { roleId: 'unit-head', desk: 'management' }];
    expect(choose({ layouts, roles }).shown).toEqual(['today', 'myTasks', 'tools', 'unit', 'news', 'birthdays']);
  });

  it('keeps the fixed cards whatever a role or a person takes off, and shows none that is switched off', () => {
    const layouts = { sales: cleanCards(['tools', 'news']) };
    expect(choose({ layouts, mine: mine({ hidden: ['myTasks', 'news'] }) }).shown).toEqual(['myTasks', 'today', 'tools']);
    const off = choose({ offered: (id) => id !== 'today' && id !== 'systems' });
    expect(off.shown).not.toContain('today');
    expect([...off.shown, ...off.others]).not.toContain('systems');
  });

  it('keeps what a person moved, hid and added, and puts a card that came later beside its neighbour', () => {
    const base = roleCards({ layouts: {}, fixed: DEFAULT_FIXED, roles: seller, offered: () => true });
    const wanted: HomeCardId[] = cleanCards(['today', 'myTasks', 'todos', 'unit', ...base.filter((id) => !['calendar', 'thanks'].includes(id))]);
    const saved = myHomeFrom(base, wanted);
    expect(saved).toMatchObject({ hidden: ['calendar', 'thanks'], added: ['unit'] });
    expect(choose({ mine: saved }).shown).toEqual(wanted);
    expect(choose({ mine: saved }).others).toEqual(expect.arrayContaining(['calendar', 'thanks']));
    expect(myHomeFrom(base, base)).toEqual(EMPTY_HOME);
    expect(reorder(['a', 'new', 'b', 'c'], ['c', 'a', 'gone'])).toEqual(['c', 'a', 'new', 'b']);
    expect(reorder(['new', 'a'], ['a'])).toEqual(['new', 'a']);
  });

  it('stores only the arrangements that differ from the start', () => {
    expect(changedLayouts(allLayouts(null))).toEqual({});
    const changed = changedLayouts({ ...allLayouts(null), sales: ['myTasks'] });
    expect(changed).toEqual({ sales: ['myTasks'] });
    expect(allLayouts(changed)).toEqual({ ...DEFAULT_LAYOUTS, sales: ['myTasks'] });
  });

  it('fills every row of a computer screen without a hole and without losing a card', () => {
    expect(homeRows(['myTasks', 'today', 'tools', 'todos', 'hr'])).toEqual([
      [{ id: 'myTasks', span: 4 }, { id: 'today', span: 2 }],
      [{ id: 'tools', span: 2 }, { id: 'todos', span: 2 }, { id: 'hr', span: 2 }],
    ]);
    // A wide card that does not fit waits for the next row; a small one takes its place.
    expect(homeRows(['today', 'tools', 'calendar', 'todos'])).toEqual([
      [{ id: 'today', span: 2 }, { id: 'tools', span: 2 }, { id: 'todos', span: 2 }],
      [{ id: 'calendar', span: 6 }],
    ]);
    const all = HOME_CARDS.map((c) => c.id).filter((id) => homeCard(id).size < 3);
    const rows = homeRows(all);
    expect(rows.flat().map((c) => c.id).sort()).toEqual([...all].sort());
    for (const row of rows) expect(row.reduce((sum, c) => sum + c.span, 0)).toBe(6);
  });
});

describe('the home page of the roles on the server', () => {
  let admin: Awaited<ReturnType<typeof setupAdmin>>;
  let colleague: Awaited<ReturnType<typeof createEmployee>>;
  const homeSeen = async () => (await colleague.agent.get('/api/settings').expect(200)).body.home;
  const save = (home: Partial<MyHome>) => colleague.agent.put('/api/settings/home').send({ ...EMPTY_HOME, ...home });
  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    colleague = await createEmployee(admin, { username: 'a.home' });
  });

  it('is only for those it is switched on for', async () => {
    expect(await homeSeen()).toBeNull();
    await save({ hidden: ['news'] }).expect(404);
    await admin.put('/api/settings/features/roleHome').send({ state: 'on' }).expect(200);
    expect(await homeSeen()).toEqual({ layouts: {}, fixed: DEFAULT_FIXED, rows: 2, mine: EMPTY_HOME });
    // The tools of a desk are its links, with or without the new menu.
    expect((await colleague.agent.get('/api/settings').expect(200)).body.desks.hr.length).toBeGreaterThan(0);
  });

  it('keeps each person their own changes, without unknown cards, until they go back to the role', async () => {
    const saved = (await save({ order: ['today', 'bogus', 'myTasks'], hidden: ['news'], added: ['unit', 'unit'] }).expect(200)).body.home.mine;
    expect(saved).toEqual({ order: ['today', 'myTasks'], hidden: ['news'], added: ['unit'] });
    expect((await homeSeen()).mine).toEqual(saved);
    expect((await admin.get('/api/settings').expect(200)).body.home.mine).toEqual(EMPTY_HOME);
    await save({}).expect(200);
    expect((await homeSeen()).mine).toEqual(EMPTY_HOME);
  });

  it('is arranged in the settings, with the history naming the desk, and put back from it', async () => {
    const was = (await admin.get('/api/settings/centre').expect(200)).body.values['portal.homeLayouts'];
    expect(was).toEqual(DEFAULT_LAYOUTS);
    const value = { ...was, sales: ['news', 'tools', 'bogus'], 'role:sales-retail': ['tools'] };
    const res = (await admin.put('/api/settings/centre').send({ changes: [{ key: 'portal.homeLayouts', value, was }, { key: 'portal.homeRows', value: 3, was: 2 }, { key: 'portal.homeFixed', value: ['myTasks'], was: DEFAULT_FIXED }] }).expect(200)).body;
    expect(res.failed).toEqual([]);
    expect(await homeSeen()).toMatchObject({ layouts: { sales: ['tools', 'news'], 'role:sales-retail': ['tools'] }, rows: 3, fixed: ['myTasks'] });
    const audit = JSON.stringify((await admin.get('/api/audit-log').expect(200)).body);
    expect(audit).toContain('میز فروش');
    await admin.put('/api/settings').send({ homeLayouts: was }).expect(200);
    expect((await homeSeen()).layouts).toEqual({});
  });

  it('refuses an arrangement for no desk, a page without rows, and anyone who does not manage the settings', async () => {
    await admin.put('/api/settings').send({ homeLayouts: { kitchen: ['news'] } }).expect(400);
    await admin.put('/api/settings').send({ homeRows: 0 }).expect(400);
    await colleague.agent.put('/api/settings').send({ homeRows: 4 }).expect(403);
  });
});

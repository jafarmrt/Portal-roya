import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { DASHBOARD_LAYOUT } from '../shared/dashboard';
import { GRID_CARDS, type GridCard, type GridCardId, gridOf, gridPlaces, type GridSize, moveTo } from '../shared/dashboardGrid';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

const START = GRID_CARDS.map(({ id, size }) => ({ id, size }));
const pick = (...cards: [GridCardId, GridSize][]): GridCard[] => cards.map(([id, size]) => ({ id, size }));

/** Which card has each square of the page; fails where two cards lie on each other. */
function squares(cards: GridCard[]) {
  const taken = new Map<string, string>();
  for (const { id, column, span, row, rows } of gridPlaces(cards)) {
    for (let r = row; r < row + rows; r++) {
      for (let c = column; c < column + span; c++) {
        expect(taken.has(`${r}:${c}`), `${id} on ${taken.get(`${r}:${c}`)}`).toBe(false);
        taken.set(`${r}:${c}`, id);
      }
    }
  }
  return taken;
}

describe('the cards by size and row', () => {
  it('has every card of the dashboard', () => {
    const ids = GRID_CARDS.map((c) => c.id as string);
    expect(ids).toEqual([...new Set(ids)]);
    for (const { id } of DASHBOARD_LAYOUT) expect(ids).toContain(id);
  });

  it('leaves no hole and puts no two cards in one place, whatever the sizes', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 500; round++) {
      const cards = START.filter(() => random(3) > 0).map(({ id }) => ({ id, size: (random(3) + 1) as GridSize }));
      const places = gridPlaces(cards);
      expect(places.map((p) => p.id).sort()).toEqual(cards.map((c) => c.id).sort());
      const lines = Math.max(0, ...places.map((p) => p.row + p.rows - 1));
      expect(squares(cards).size).toBe(lines * 6);
      for (const { id, size } of cards) expect(places.find((p) => p.id === id)!.span).toBeGreaterThanOrEqual(size * 2);
    }
  });

  it('gives a card the room that was chosen, and stacks narrow ones beside a wide one', () => {
    const at = (cards: GridCard[]) => Object.fromEntries(gridPlaces(cards).map(({ id, column, span, row, rows }) => [id, [column, span, row, rows]]));
    expect(at(pick(['systems', 3], ['myTasks', 1], ['news', 2], ['todos', 1]))).toEqual({ systems: [1, 6, 1, 1], myTasks: [1, 2, 2, 1], todos: [1, 2, 3, 1], news: [3, 4, 2, 2] });
    // The wide card first: it stands first in the row.
    expect(at(pick(['news', 2], ['myTasks', 1]))).toEqual({ news: [1, 4, 1, 1], myTasks: [5, 2, 1, 1] });
    expect(at(pick(['myTasks', 1], ['todos', 1], ['news', 2]))).toEqual({ myTasks: [1, 2, 1, 1], todos: [1, 2, 2, 1], news: [3, 4, 1, 2] });
    // What is left at the end shares the row.
    expect(at(pick(['news', 2]))).toEqual({ news: [1, 6, 1, 1] });
    expect(at(pick(['thanks', 1], ['online', 1]))).toEqual({ thanks: [1, 3, 1, 1], online: [4, 3, 1, 1] });
  });

  it('lays the person’s arrangement over everyone’s, and that over the built-in one', () => {
    expect(gridOf()).toEqual(START);
    const everyone = gridOf([{ id: 'news', size: 3 }, { id: 'bogus', size: 1 }, { id: 'news', size: 1 }, { id: 'mood', size: 9 }]);
    expect(everyone).toHaveLength(START.length);
    expect(everyone.find((c) => c.id === 'mood')!.size).toBe(1);
    // A card that came with a later version follows the card it stands after at the start.
    const before = START.filter((c) => c.id !== 'hr').reverse();
    const now = gridOf(before).map((c) => c.id);
    expect(now[now.indexOf('news') + 1]).toBe('hr');
    expect(gridOf(before, [{ id: 'mood', size: 3 }]).find((c) => c.id === 'mood')!.size).toBe(3);
  });

  it('puts a dragged card in the place of the one it is dropped on', () => {
    expect(moveTo(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
    expect(moveTo(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
    expect(moveTo(['a', 'b'], 'a', 'x')).toEqual(['a', 'b']);
  });
});

describe('saving the arrangement', () => {
  let admin: request.Agent;
  let sara: request.Agent;
  const gridFor = async (agent: request.Agent) => (await agent.get('/api/settings').expect(200)).body.dashboardGrid;
  const feature = (key: string, state: string) => admin.put(`/api/settings/features/${key}`).send({ state }).expect(200);
  const wide = [{ id: 'todos', size: 3 }, { id: 'bogus', size: 1 }];

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sara = (await createEmployee(admin, { username: 'grid.sara' })).agent;
  });
  afterAll(() => pool.end());

  it('starts switched off, and changes nothing until then', async () => {
    expect(await gridFor(sara)).toBeNull();
    await sara.put('/api/settings/dashboard-grid').send({ cards: wide }).expect(404);
  });

  it('keeps a colleague’s own arrangement for them alone, beside their older order', async () => {
    const order = (await sara.put('/api/settings/dashboard-order').send({ order: ['mood'] }).expect(200)).body.dashboardOrder;
    await feature('cardSizes', 'on');
    expect(await gridFor(sara)).toEqual({ everyone: null, mine: null });
    await sara.put('/api/settings/dashboard-grid').send({ cards: [{ id: 'todos', size: 4 }] }).expect(400);
    const { mine } = (await sara.put('/api/settings/dashboard-grid').send({ cards: wide }).expect(200)).body.dashboardGrid;
    expect(mine).toEqual(gridOf(null, wide));
    expect((await gridFor(admin)).mine).toBeNull();
    await feature('cardSizes', 'off');
    const off = (await sara.get('/api/settings').expect(200)).body;
    expect([off.dashboardGrid, off.dashboardOrder]).toEqual([null, order]);
    await feature('cardSizes', 'on');
    expect((await gridFor(sara)).mine).toEqual(mine);
    // Without «چیدمان داشبورد من» everyone has the common arrangement.
    await feature('dashboardLayout', 'off');
    expect((await gridFor(sara)).mine).toBeNull();
    await sara.put('/api/settings/dashboard-grid').send({ cards: wide }).expect(404);
    await feature('dashboardLayout', 'on');
    await sara.put('/api/settings/dashboard-grid').send({ cards: [] }).expect(200);
    expect((await gridFor(sara)).mine).toBeNull();
  });

  it('lets the administrator set what everyone starts with; the built-in one is not stored', async () => {
    await sara.put('/api/settings').send({ dashboardDefaultGrid: wide }).expect(403);
    await admin.put('/api/settings').send({ dashboardDefaultGrid: wide }).expect(200);
    expect((await gridFor(sara)).everyone).toEqual(gridOf(wide));
    // The same as everyone's is no arrangement of one's own.
    expect((await sara.put('/api/settings/dashboard-grid').send({ cards: gridOf(wide) }).expect(200)).body.dashboardGrid.mine).toBeNull();
    await admin.put('/api/settings').send({ dashboardDefaultGrid: START }).expect(200);
    expect((await gridFor(sara)).everyone).toBeNull();
  });
});

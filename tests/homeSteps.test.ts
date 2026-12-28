import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { settings } from '../server/db/schema';
import { DASHBOARD_LAYOUT, HOME_STEPS } from '../shared/dashboard';
import { type FeatureKey, FEATURES, featureTab, isFeatureKey, isHomeStep } from '../shared/features';
import { HOME_CARDS } from '../shared/homeCards';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

// The home page changes one step at a time: one switch, one thing.

const STEPS = FEATURES.filter((f) => isHomeStep(f.key));

describe('the switches of the home page', () => {
  it('are one for each card, one for the desk page and one for the whole page', () => {
    const cards = Object.values(HOME_STEPS) as FeatureKey[];
    expect(new Set(cards).size).toBe(cards.length);
    expect(STEPS.map((f) => f.key).sort()).toEqual([...cards, 'waitingCard', 'deskPage', 'myDesk', 'cardSizes', 'roleHome'].sort());
    expect(STEPS.every((f) => f.defaultState === 'off')).toBe(true);
    // The one that replaces the page comes last.
    expect(STEPS.at(-1)!.key).toBe('roleHome');
    // Only the desk has a page, so no card brings anything into the menu.
    expect(STEPS.filter((f) => featureTab(f.key)).map((f) => f.key)).toEqual(['deskPage']);
    for (const f of STEPS) if ('needs' in f) expect(isFeatureKey(f.needs)).toBe(true);
  });

  it('name cards that are in the library under the same name', () => {
    for (const id of Object.keys(HOME_STEPS)) {
      expect(DASHBOARD_LAYOUT.find((c) => c.id === id)!.label).toBe(HOME_CARDS.find((c) => c.id === id)!.label);
    }
  });
});

describe('the steps on the server', () => {
  let admin: request.Agent;
  let sara: request.Agent;
  const seen = async () => (await sara.get('/api/settings').expect(200)).body;
  const put = (key: FeatureKey, state: string) => admin.put(`/api/settings/features/${key}`).send({ state }).expect(200);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sara = (await createEmployee(admin, { username: 'steps.sara' })).agent;
  });
  beforeEach(async () => {
    await db.update(settings).set({ features: { myWork: 'off' } }).where(eq(settings.id, 'global'));
  });
  afterAll(() => pool.end());

  it('switch on one thing and nothing beside it', async () => {
    const before = await seen();
    for (const { key } of STEPS) {
      await put(key, 'on');
      const { features } = await seen();
      expect(features, key).toEqual({ ...before.features, [key]: 'on' });
      await put(key, 'off');
    }
  });

  it('let a card read «کار من» without its page and menu', async () => {
    expect((await sara.get('/api/inbox').expect(200)).body.waiting).toEqual([]);
    await sara.get('/api/inbox/unit?unit=x').expect(404);
    await admin.post('/api/news').send({ title: 'بخشنامهٔ گام', summary: 'خلاصه', content: 'متن', category: 'بخشنامه', requiresAck: true }).expect(201);
    for (const key of ['waitingCard', 'unitCard', 'myDesk'] as const) {
      await put(key, 'on');
      expect((await sara.get('/api/inbox').expect(200)).body.waiting.map((i: { title: string }) => i.title)).toEqual(['بخشنامهٔ گام']);
      expect((await seen()).features).not.toHaveProperty('myWork');
      await put(key, 'off');
    }
    expect((await sara.get('/api/inbox').expect(200)).body.waiting).toEqual([]);
  });

  it('send the links of the desks to the tools and to the desk page', async () => {
    expect((await seen()).desks).toEqual({});
    for (const key of ['toolsCard', 'deskPage', 'myDesk'] as const) {
      await put(key, 'on');
      const { desks, home } = await seen();
      expect(desks.sales.length).toBeGreaterThan(0);
      expect(home).toBeNull();
      await put(key, 'off');
    }
  });

  it('keep the desk page for those who chose it when it was part of the role home page', async () => {
    const migrate = async (features: Record<string, 'off' | 'preview' | 'on'>) => {
      await db.update(settings).set({ features }).where(eq(settings.id, 'global'));
      await db.execute(sql.raw(readFileSync('drizzle/0100_home_steps.sql', 'utf8')));
      return (await db.select({ features: settings.features }).from(settings))[0].features;
    };
    expect(await migrate({})).toEqual({});
    expect(await migrate({ roleHome: 'off' })).toEqual({ roleHome: 'off' });
    expect(await migrate({ roleHome: 'preview', polls: 'on' })).toEqual({ roleHome: 'preview', polls: 'on', deskPage: 'preview' });
    expect(await migrate({ roleHome: 'on', deskPage: 'off' })).toEqual({ roleHome: 'on', deskPage: 'off' });
  });
});

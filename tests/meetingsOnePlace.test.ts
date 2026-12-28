import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { toJalali } from '../shared/jalali';
import { resetDatabase, setupAdmin } from './helpers';

const DAY = toJalali(new Date(Date.now() + 5 * 86_400_000));
const event = (type: string, title = 'هماهنگی') => ({ title, date: DAY, type });

describe('«ساختن جلسه فقط در «صورت‌جلسات»»', () => {
  let admin: Awaited<ReturnType<typeof setupAdmin>>;
  let old: string;
  const setState = (key: string, state: string) => admin.put(`/api/settings/features/${key}`).send({ state }).expect(200);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    await setState('meetings', 'on');
    old = (await admin.post('/api/calendar_events').send(event('meeting')).expect(201)).body.id;
    await setState('meetingsOnePlace', 'on');
  });
  afterAll(() => pool.end());

  it('takes no new meeting on the calendar, in either way, and still takes events', async () => {
    const refused = await admin.post('/api/calendar_events').send(event('meeting')).expect(400);
    expect(refused.body.error).toContain('صورت‌جلسات');
    const { id } = (await admin.post('/api/calendar_events').send(event('event')).expect(201)).body;
    await admin.put(`/api/calendar_events/${id}`).send(event('meeting')).expect(400);
  });

  it('leaves the meetings already there as they are, and they can still be edited', async () => {
    const saved = (await admin.put(`/api/calendar_events/${old}`).send(event('meeting', 'هماهنگی ماهانه')).expect(200)).body;
    expect(saved).toMatchObject({ id: old, type: 'meeting', title: 'هماهنگی ماهانه' });
  });

  it('changes nothing for someone who does not see «صورت‌جلسات»', async () => {
    await setState('meetings', 'off');
    await admin.post('/api/calendar_events').send(event('meeting')).expect(201);
  });
});

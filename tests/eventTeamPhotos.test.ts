import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { eventCompetitions, news, specialEvents } from '../server/db/schema';
import { screenView } from '../server/routes/specialEvents';
import { toJalali } from '../shared/jalali';
import { teamKey, teamPhotoOpen, teamPhotos } from '../shared/specialEvents';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);

interface Entry {
  id: string;
  name: string;
  image: string;
  photo: string;
  members: string[];
}
interface View {
  event: { id: string; phase: string; closingNewsId: string | null };
  competitions: { id: string; title: string; kind: string; champion: string | null; entries: Entry[] }[];
  log: { action: string; detail: string }[];
}

describe('«عکس گروه»: the rules of a team photo', () => {
  it('counts a team name the same however it was typed', () => {
    expect(teamKey('انار ها')).toBe(teamKey('انارها'));
    expect(teamKey('انار‌ها!')).toBe(teamKey('انارها'));
    expect(teamKey('هندوانه‌هاي شب')).toBe(teamKey('هندوانه های شب'));
    expect(teamKey('انارها')).not.toBe(teamKey('سیب‌ها'));
  });

  it('is open from signup until the page has closed', () => {
    expect(['signup', 'brackets', 'matchday', 'live', 'memories'].every((p) => teamPhotoOpen(p as never))).toBe(true);
    expect(teamPhotoOpen('ended')).toBe(false);
  });

  it('shows each photo once, with every competition and member of the team', () => {
    const photos = teamPhotos([
      {
        id: 'c1',
        kind: 'team',
        champion: 'e1',
        entries: [
          { id: 'e1', name: 'انارها', photo: '/uploads/a.jpg', members: ['ali', 'sara'] },
          { id: 'e2', name: 'سیب‌ها', photo: '', members: ['reza'] },
        ],
      },
      { id: 'c2', kind: 'team', champion: null, entries: [{ id: 'e3', name: 'انار ها', photo: '/uploads/a.jpg', members: ['ali', 'mina'] }] },
      // A player's entry has no team photo, whatever it carries.
      { id: 'c3', kind: 'individual', champion: null, entries: [{ id: 'e4', name: '', photo: '/uploads/b.jpg', members: ['ali'] }] },
    ]);
    expect(photos).toEqual([{ photo: '/uploads/a.jpg', name: 'انارها', entryIds: ['e1', 'e3'], competitionIds: ['c1', 'c2'], members: ['ali', 'sara', 'mina'], championOf: ['c1'] }]);
  });
});

describe('«رویداد ویژه»: «عکس گروه»', () => {
  let admin: Agent;
  let organizer: Person;
  let ali: Person;
  let sara: Person;
  let reza: Person;
  let mina: Person;
  let eventId: string;
  let pantoId: string;
  let anarId: string;
  let fifaId: string;

  const view = async (agent: Agent | Person['agent']) => (await agent.get('/api/special_events/current').expect(200)).body as View;
  const entryOf = (v: View, competitionId: string, memberId: string) => v.competitions.find((c) => c.id === competitionId)!.entries.find((e) => e.members.includes(memberId))!;
  const competition = { kind: 'team', teamMin: 2, teamMax: 4, capacity: 6, scoring: 'points', tieRule: 'organizer', stagePolicy: 'all', format: 'ranking', rankBy: 'high' };

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'tp.organizer' });
    ali = await createEmployee(admin, { username: 'tp.ali' });
    sara = await createEmployee(admin, { username: 'tp.sara' });
    reza = await createEmployee(admin, { username: 'tp.reza' });
    mina = await createEmployee(admin, { username: 'tp.mina' });
    const created = (await admin.post('/api/special_events').send({ title: 'یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201)).body as View;
    eventId = created.event.id;
    // The colleagues of these tests play several competitions of one event; this event allows it.
    await admin.put(`/api/special_events/${eventId}/limits`).send({ competitionsPerPerson: 5 }).expect(200);
    await admin.patch(`/api/special_events/${eventId}`).send({ organizerIds: [organizer.id] }).expect(200);
    await organizer.agent.post(`/api/special_events/${eventId}/competitions`).send({ title: 'پانتومیم', ...competition }).expect(201);
    await organizer.agent.post(`/api/special_events/${eventId}/competitions`).send({ title: 'دانه کردن انار', ...competition }).expect(201);
    const all = (
      await organizer.agent
        .post(`/api/special_events/${eventId}/competitions`)
        .send({ title: 'فیفا', kind: 'individual', capacity: 4, scoring: 'goals', tieRule: 'penalties', stagePolicy: 'final' })
        .expect(201)
    ).body as View;
    [pantoId, anarId, fifaId] = all.competitions.map((c) => c.id);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
    await ali.agent.post(`/api/event_competitions/${pantoId}/entries`).send({ name: 'انارها', image: 'emoji:🍎', memberIds: [sara.id] }).expect(201);
    await reza.agent.post(`/api/event_competitions/${fifaId}/entries`).send({}).expect(201);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('lets any member of the team put the photo up, and nobody else', async () => {
    const team = entryOf(await view(ali.agent), pantoId, ali.id);
    expect(team).toMatchObject({ name: 'انارها', image: 'emoji:🍎', photo: '' });
    // Not someone outside the team, not a picture from elsewhere, not a file that is no image.
    expect((await reza.agent.put(`/api/event_entries/${team.id}/photo`).send({ url: '/uploads/team-a.jpg' }).expect(403)).body.error).toContain('اعضای همان تیم');
    await sara.agent.put(`/api/event_entries/${team.id}/photo`).send({ url: 'https://example.com/a.jpg' }).expect(400);
    await sara.agent.put(`/api/event_entries/${team.id}/photo`).send({ url: '/uploads/../secret.jpg' }).expect(400);
    await sara.agent.put(`/api/event_entries/${team.id}/photo`).send({ url: '/uploads/notes.pdf' }).expect(400);

    // Sara is not the captain; the photo is hers to put up all the same, and the badge stays.
    const put = (await sara.agent.put(`/api/event_entries/${team.id}/photo`).send({ url: '/uploads/team-a.jpg' }).expect(200)).body as View;
    expect(entryOf(put, pantoId, sara.id)).toMatchObject({ photo: '/uploads/team-a.jpg', image: 'emoji:🍎' });
    // Everyone sees it.
    expect(entryOf(await view(reza.agent), pantoId, ali.id).photo).toBe('/uploads/team-a.jpg');
    expect((await view(organizer.agent)).log.some((l) => l.action === 'عکس گروه گذاشته شد' && l.detail.includes('انارها'))).toBe(true);
  });

  it('is for teams: a player signed up alone has no team photo', async () => {
    const alone = entryOf(await view(reza.agent), fifaId, reza.id);
    expect((await reza.agent.put(`/api/event_entries/${alone.id}/photo`).send({ url: '/uploads/reza.jpg' }).expect(400)).body.error).toContain('تیمی');
  });

  it('gives the same group one photo in every competition it plays', async () => {
    // The same group signs up for the second game, its name typed a little differently: the photo comes along.
    await ali.agent.post(`/api/event_competitions/${anarId}/entries`).send({ name: 'انار ها', memberIds: [sara.id] }).expect(201);
    expect(entryOf(await view(sara.agent), anarId, sara.id).photo).toBe('/uploads/team-a.jpg');
    // Another group that happens to carry the name, with nobody in common, is another group.
    await reza.agent.post(`/api/event_competitions/${anarId}/entries`).send({ name: 'انارها', memberIds: [mina.id] }).expect(201);
    expect(entryOf(await view(reza.agent), anarId, reza.id).photo).toBe('');

    // A new photo in one competition changes it in the other; the namesake keeps to itself.
    const second = entryOf(await view(ali.agent), anarId, ali.id);
    const changed = (await ali.agent.put(`/api/event_entries/${second.id}/photo`).send({ url: '/uploads/team-b.png' }).expect(200)).body as View;
    expect(entryOf(changed, pantoId, ali.id).photo).toBe('/uploads/team-b.png');
    expect(entryOf(changed, anarId, ali.id).photo).toBe('/uploads/team-b.png');
    expect(entryOf(changed, anarId, reza.id).photo).toBe('');
    expect(teamPhotos(changed.competitions as never)).toHaveLength(1);
    expect((await view(organizer.agent)).log.some((l) => l.action === 'عکس گروه عوض شد')).toBe(true);
  });

  it('stays open after the draw and on the night, when the team itself can no longer change', async () => {
    await db.update(eventCompetitions).set({ drawnAt: new Date() }).where(eq(eventCompetitions.eventId, eventId));
    await db.update(specialEvents).set({ programDate: today, programTime: '00:00', signupEnd: day(-3), showUntil: day(2) }).where(eq(specialEvents.id, eventId));
    const team = entryOf(await view(ali.agent), pantoId, ali.id);
    expect((await view(ali.agent)).event.phase).toBe('live');
    // The team is closed to its captain…
    await ali.agent.patch(`/api/event_entries/${team.id}`).send({ name: 'نام تازه' }).expect(400);
    // …its photo is not.
    await sara.agent.put(`/api/event_entries/${team.id}/photo`).send({ url: '/uploads/team-night.webp' }).expect(200);
    // An organizer takes the photo of a team with their own phone.
    const other = entryOf(await view(organizer.agent), anarId, reza.id);
    await organizer.agent.put(`/api/event_entries/${other.id}/photo`).send({ url: '/uploads/team-reza.jpg' }).expect(200);
    const now = await view(mina.agent);
    expect(teamPhotos(now.competitions as never).map((p) => p.photo).sort()).toEqual(['/uploads/team-night.webp', '/uploads/team-reza.jpg']);
  });

  it('shows the photos on the big screen and carries them into the closing news', async () => {
    // The remote switches to «عکس گروه‌ها»; the screen has no account and sees the photos all the same.
    const screen = (await organizer.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'teams' }).expect(200)).body as { scene: string };
    expect(screen.scene).toBe('teams');
    await ali.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'teams' }).expect(403);
    const onScreen = await screenView(eventId);
    expect(onScreen.screen.scene).toBe('teams');
    expect(teamPhotos(onScreen.competitions).map((p) => p.name).sort()).toEqual(['انارها', 'انارها']);

    const made = (await organizer.agent.post(`/api/special_events/${eventId}/closing_news`).expect(200)).body as { newsId: string };
    const [draft] = await db.select().from(news).where(eq(news.id, made.newsId));
    expect(draft.content).toContain('عکس گروه‌ها');
    expect(draft.content).toContain('<img src="/uploads/team-night.webp" alt="عکس گروه انارها" />');
    expect(draft.content).toContain('/uploads/team-reza.jpg');
  });

  it('comes down by its team or an organizer, in every competition at once, and closes with the page', async () => {
    const team = entryOf(await view(ali.agent), pantoId, ali.id);
    await mina.agent.delete(`/api/event_entries/${team.id}/photo`).expect(403);
    const removed = (await organizer.agent.delete(`/api/event_entries/${team.id}/photo`).expect(200)).body as View;
    expect(entryOf(removed, pantoId, ali.id).photo).toBe('');
    expect(entryOf(removed, anarId, ali.id).photo).toBe('');
    expect(entryOf(removed, anarId, reza.id).photo).toBe('/uploads/team-reza.jpg');
    expect(removed.log.some((l) => l.action === 'عکس گروه برداشته شد')).toBe(true);
    await ali.agent.delete(`/api/event_entries/${team.id}/photo`).expect(404);

    // The day after: still open while the page shows the memories.
    await db.update(specialEvents).set({ programDate: day(-1), signupEnd: day(-4), showUntil: day(1) }).where(eq(specialEvents.id, eventId));
    await ali.agent.put(`/api/event_entries/${team.id}/photo`).send({ url: '/uploads/team-after.jpg' }).expect(200);
    // Once the page has closed, nothing changes any more.
    await db.update(specialEvents).set({ programDate: day(-5), signupEnd: day(-8), showUntil: day(-1) }).where(eq(specialEvents.id, eventId));
    expect((await organizer.agent.put(`/api/event_entries/${team.id}/photo`).send({ url: '/uploads/team-late.jpg' }).expect(400)).body.error).toContain('بسته شده');
    await organizer.agent.delete(`/api/event_entries/${team.id}/photo`).expect(400);
  });
});

import { and, eq, inArray, ne } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { TEAM_PHOTO_RE, teamKey, teamPhotoOpen } from '../../shared/specialEvents.js';
import { db } from '../db/index.js';
import { eventCompetitions, eventEntries, eventEntryMembers } from '../db/schema.js';
import { HttpError, currentUser, parse, route } from '../http.js';
import { type EventRow, announceChange, entryOf, eventView, logAction, phaseOf, rolesOf } from './specialEvents.js';

// «عکس گروه»: besides its badge, a team has a photo of itself. Any member puts it up from their phone
// (an organizer too, for any team), from signup until the event's page closes: also after the draw and
// after the night, when a team can no longer be changed otherwise. A team that signed up for several
// competitions under one name is one group, so its photo goes to all of them.
//
// The files stay on the server when a photo is replaced or taken down. Nothing says who uploaded a
// file, so deleting «the old one» could delete a picture that belongs to something else.

export const eventTeamPhotosRouter = Router();

type EntryRow = typeof eventEntries.$inferSelect;

/**
 * The same team in the event's other team competitions: the same name (however it was typed) and at
 * least one member in common.
 */
export async function sameTeamElsewhere(eventId: string, entry: Pick<EntryRow, 'id' | 'name'>, memberIds: string[]) {
  if (!entry.name || memberIds.length === 0) return [];
  const competitions = await db
    .select({ id: eventCompetitions.id })
    .from(eventCompetitions)
    .where(and(eq(eventCompetitions.eventId, eventId), eq(eventCompetitions.kind, 'team')));
  if (competitions.length === 0) return [];
  const others = await db
    .select()
    .from(eventEntries)
    .where(and(inArray(eventEntries.competitionId, competitions.map((c) => c.id)), ne(eventEntries.id, entry.id)));
  const key = teamKey(entry.name);
  const namesakes = others.filter((e) => teamKey(e.name) === key);
  if (namesakes.length === 0) return [];
  const shared = await db
    .select({ entryId: eventEntryMembers.entryId })
    .from(eventEntryMembers)
    .where(and(inArray(eventEntryMembers.entryId, namesakes.map((e) => e.id)), inArray(eventEntryMembers.employeeId, memberIds)));
  const withMember = new Set(shared.map((s) => s.entryId));
  return namesakes.filter((e) => withMember.has(e.id));
}

/** A team just signed up takes the photo its group already has in another competition of the event. */
export async function inheritTeamPhoto(eventId: string, entry: Pick<EntryRow, 'id' | 'name'>, memberIds: string[]) {
  const [source] = (await sameTeamElsewhere(eventId, entry, memberIds)).filter((e) => e.photo);
  if (!source) return;
  await db.update(eventEntries).set({ photo: source.photo, photoAt: source.photoAt }).where(eq(eventEntries.id, entry.id));
}

/** Its members and the organizers, while the event's page is open. */
async function photoTarget(entryId: string, viewer: ReturnType<typeof currentUser>) {
  const found = await entryOf(entryId);
  const { competition, ev, memberIds } = found;
  const roles = rolesOf(ev, viewer);
  if (competition.kind !== 'team') throw new HttpError(400, 'عکس گروه برای مسابقه‌های تیمی است.');
  if (!roles.isOrganizer && !memberIds.includes(viewer.id)) throw new HttpError(403, 'عکس گروه را اعضای همان تیم یا برگزارکنندگان می‌گذارند.');
  if (ev.status !== 'active' && !roles.referee) throw new HttpError(400, 'رویداد هنوز شروع نشده است.');
  if (!teamPhotoOpen(phaseOf(ev))) throw new HttpError(400, 'صفحهٔ رویداد بسته شده و عکس گروه دیگر عوض نمی‌شود.');
  return found;
}

const freshView = async (ev: EventRow, viewer: ReturnType<typeof currentUser>) => eventView(ev, viewer);

/** Puts up the team's photo, or changes it. */
eventTeamPhotosRouter.put(
  '/event_entries/:id/photo',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { entry, competition, ev, memberIds } = await photoTarget(req.params.id, viewer);
    const { url } = parse(z.object({ url: z.string().regex(TEAM_PHOTO_RE, 'یک عکس بارگذاری کنید.') }), req.body);
    // The same group in other competitions follows, unless it put up a photo of its own there.
    const siblings = (await sameTeamElsewhere(ev.id, entry, memberIds)).filter((e) => e.photo === '' || e.photo === entry.photo);
    await db
      .update(eventEntries)
      .set({ photo: url, photoAt: new Date() })
      .where(inArray(eventEntries.id, [entry.id, ...siblings.map((e) => e.id)]));
    await logAction(ev, viewer.id, entry.photo ? 'عکس گروه عوض شد' : 'عکس گروه گذاشته شد', `${competition.title}: ${entry.name}`);
    announceChange(ev);
    res.json(await freshView(ev, viewer));
  }),
);

/** Takes the team's photo down: its members, or an organizer when it does not suit the page. */
eventTeamPhotosRouter.delete(
  '/event_entries/:id/photo',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { entry, competition, ev, memberIds } = await photoTarget(req.params.id, viewer);
    if (!entry.photo) throw new HttpError(404, 'این تیم عکس گروهی ندارد.');
    const siblings = (await sameTeamElsewhere(ev.id, entry, memberIds)).filter((e) => e.photo === entry.photo);
    await db
      .update(eventEntries)
      .set({ photo: '', photoAt: null })
      .where(inArray(eventEntries.id, [entry.id, ...siblings.map((e) => e.id)]));
    await logAction(ev, viewer.id, 'عکس گروه برداشته شد', `${competition.title}: ${entry.name}`);
    announceChange(ev);
    res.json(await freshView(ev, viewer));
  }),
);

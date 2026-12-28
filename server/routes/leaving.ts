import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { HANDOVER_DAYS, LEAVING_NOTE_MAX, type LeavingCase, type LeavingDetail, type LeavingFile, leavingLeft, type RahkaranOutlook } from '../../shared/leaving.js';
import { audit } from '../audit.js';
import { can, type SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { employees, hrCases, leavingClosed } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { hiddenFeatures } from '../features.js';
import { currentUser, HttpError, parse, route } from '../http.js';
import { openWorkOf } from '../openWork.js';
import { rahkaranStatus } from '../rahkaran.js';
import { fullName } from '../serializers.js';
import { accessOf, serialize } from './hrCases.js';

// «پروندهٔ خروج» (shared/leaving.ts): everyone who is leaving, by their clearance or because Rahkaran no longer
// lists them, with where each part stands. Read by HR, its specialists and staff management.

export const leavingRouter = Router();

type CaseRow = typeof hrCases.$inferSelect;
type Missing = Awaited<ReturnType<typeof rahkaranStatus>>['missing'][number];

const DAY = 86_400_000;
const NOT_FOUND = 'مسیر یافت نشد.';

async function readers(viewer: SessionUser) {
  const [access, hidden] = await Promise.all([accessOf(viewer), hiddenFeatures(viewer)]);
  const hr = access.seesAll || access.prepares;
  if (hidden.has('leavingFile') || !(hr || can(viewer, 'users.manage'))) throw new HttpError(404, NOT_FOUND);
  return { access, hr };
}
type Access = Awaited<ReturnType<typeof readers>>['access'];

function caseOf(access: Access, c: CaseRow | undefined): LeavingCase | null {
  if (!c) return null;
  const v = serialize(access, c);
  const step = v.steps.find((s) => s.state === 'current');
  return {
    id: c.id,
    number: c.number,
    state: c.status === 'done' ? 'done' : 'going',
    step: step?.label ?? '',
    // A clearance waits on several units at once: only those that have not signed.
    waitingOn: [...new Set((step?.parts ? step.parts.filter((p) => !p.signed).flatMap((p) => p.approvers) : (step?.approvers ?? [])).map((p) => p.name))],
    returned: c.status === 'returned',
    daysWaiting: v.daysWaiting,
  };
}

/** The files of these people, or of everyone who is leaving. */
async function files(access: Access, only?: string): Promise<LeavingFile[]> {
  const cases = await db
    .select()
    .from(hrCases)
    .where(and(inArray(hrCases.form, ['exit', 'handover']), inArray(hrCases.status, ['pending', 'returned', 'done']), only ? eq(hrCases.subjectId, only) : isNotNull(hrCases.subjectId)))
    .orderBy(desc(hrCases.createdAt));
  const exits = new Map<string, CaseRow>();
  for (const c of cases) if (c.form === 'exit' && !exits.has(c.subjectId!)) exits.set(c.subjectId!, c);
  // Those kept active, listed under another number or administrators are not taken for leavers.
  const missing = new Map<string, Missing>();
  for (const m of (await rahkaranStatus()).missing) if (!['admin', 'kept', 'anew'].includes(m.outlook)) missing.set(m.id, m);
  const ids = (only ? [only] : [...new Set([...exits.keys(), ...missing.keys()])]).filter((id) => exits.has(id) || missing.has(id));
  if (ids.length === 0) return [];
  const [people, closed] = await Promise.all([
    db.select().from(employees).where(inArray(employees.id, ids)),
    db.select().from(leavingClosed).where(inArray(leavingClosed.employeeId, ids)),
  ]);
  return people.flatMap((e): LeavingFile[] => {
    const exit = exits.get(e.id);
    const m = missing.get(e.id);
    const end = closed.find((c) => c.employeeId === e.id);
    // They came back and are leaving again: a newer clearance, or gone from Rahkaran since, with an account still.
    const again = end && ((exit && exit.createdAt > end.closedAt) || (e.isActive && e.rahkaranMissingSince && e.rahkaranMissingSince > end.closedAt));
    const from = (exit?.createdAt ?? e.rahkaranMissingSince ?? e.rahkaranDeactivatedAt ?? new Date()).getTime() - HANDOVER_DAYS * DAY;
    return [
      {
        id: e.id,
        name: fullName(e),
        position: e.position,
        department: e.department,
        active: e.isActive,
        lastDay: typeof exit?.data.lastDay === 'string' ? exit.data.lastDay : null,
        clearance: caseOf(access, exit),
        handover: caseOf(access, cases.find((c) => c.form === 'handover' && c.subjectId === e.id && c.createdAt.getTime() >= from)),
        rahkaran: m ? { outlook: m.outlook as RahkaranOutlook, daysLeft: m.daysLeft, deactivatedAt: m.deactivatedAt } : e.rahkaranPartyId === null ? 'unlinked' : null,
        closed: end && !again ? { at: end.closedAt.toISOString(), by: end.closedByName, note: end.note } : null,
      },
    ];
  });
}

async function detailOf(viewer: SessionUser, id: string): Promise<LeavingDetail> {
  const { access, hr } = await readers(viewer);
  const [file] = await files(access, id);
  if (!file) throw new HttpError(404, 'پروندهٔ خروج این همکار پیدا نشد.');
  const [person] = await db.select().from(employees).where(eq(employees.id, id));
  const { items } = await openWorkOf(person);
  return {
    ...file,
    open: { roles: items.filter((i) => i.kind === 'role').length, work: items.filter((i) => i.kind === 'work').reduce((sum, i) => sum + i.count, 0) },
    can: { close: hr && !file.closed, start: hr && !file.closed, read: hr },
  };
}

leavingRouter.get(
  '/hr/leaving',
  route(async (req, res) => {
    const { access } = await readers(currentUser(req));
    res.json({ files: await files(access) });
  }),
);

leavingRouter.get(
  '/hr/leaving/:id',
  route(async (req, res) => {
    res.json(await detailOf(currentUser(req), req.params.id));
  }),
);

/** HR closes the file: nothing is left, or their note says why it is closed all the same. */
leavingRouter.post(
  '/hr/leaving/:id/close',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { note } = parse(z.object({ note: z.string().trim().max(LEAVING_NOTE_MAX).optional().default('') }), req.body);
    const file = await detailOf(viewer, req.params.id);
    if (!file.can.close) throw new HttpError(403, file.closed ? 'این پرونده بسته شده است.' : 'پروندهٔ خروج را منابع انسانی می‌بندد.');
    if (!note && (leavingLeft(file).some((s) => s.key !== 'rahkaran') || file.open.roles + file.open.work > 0)) {
      throw new HttpError(400, 'هنوز کاری از این پرونده مانده است. بنویسید چرا بسته می‌شود.');
    }
    const row = { closedAt: new Date(), closedById: viewer.id, closedByName: fullName(viewer), note };
    await db.insert(leavingClosed).values({ employeeId: file.id, ...row }).onConflictDoUpdate({ target: leavingClosed.employeeId, set: row });
    await audit(viewer, { action: 'update', entity: 'employee', id: file.id, title: `بستن پروندهٔ خروج ${file.name}`, detail: note || undefined });
    broadcastChange('hr');
    res.json(await detailOf(viewer, file.id));
  }),
);

leavingRouter.post(
  '/hr/leaving/:id/reopen',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { access, hr } = await readers(viewer);
    if (!hr) throw new HttpError(403, 'پروندهٔ خروج را منابع انسانی باز می‌کند.');
    const [file] = await files(access, req.params.id);
    if (!file?.closed) throw new HttpError(404, 'پروندهٔ بسته‌ای برای این همکار نیست.');
    await db.delete(leavingClosed).where(eq(leavingClosed.employeeId, file.id));
    await audit(viewer, { action: 'update', entity: 'employee', id: file.id, title: `باز کردن دوبارهٔ پروندهٔ خروج ${file.name}` });
    broadcastChange('hr');
    res.json(await detailOf(viewer, file.id));
  }),
);

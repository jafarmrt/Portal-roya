import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { isValidJalaliDate, toJalali, toLatinDigits, toPersianDigits } from '../../shared/jalali.js';
import { MEETING_FILES_MAX, normalizePersonName } from '../../shared/meetings.js';
import { addJalaliDays } from '../../shared/todos.js';
import { audit } from '../audit.js';
import { db } from '../db/index.js';
import {
  departmentPages,
  employees,
  meetingActionEvents,
  meetingActionOwners,
  meetingDecisions,
  meetingFiles,
  meetingImports,
  meetingItems,
  meetingNameMap,
  meetings,
  type MeetingFile,
} from '../db/schema.js';
import { HttpError, currentUser, newId, parse, route } from '../http.js';
import { canManageMeetings, headsByUnit, loadMeetingSettings, meetingPeopleIds, namesOf, refreshSearchText, signalMeeting } from '../meetings.js';
import { claimMeetingFiles, storedNameOf } from '../meetingFiles.js';
import { collectNames, parseWorkbooks, suggestName, type Directory, type ImportPreview, type NameSuggestion } from '../meetingsImport.js';
import { readWorkbook, SpreadsheetError } from '../spreadsheet.js';

// «ورود سوابق»: the old Excel files of minutes, every year and every branch's sheet, read into a preview the
// person in charge checks (names matched to colleagues and units, dates read), then written as final meetings
// in one batch that can be undone for a while.

export const meetingsImportRouter = Router();

const FILES_MAX = 10;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: FILES_MAX } });

function onlyManager(req: Request) {
  const viewer = currentUser(req);
  if (!canManageMeetings(viewer)) throw new HttpError(403, 'ورود سوابق با مسئول صورت‌جلسات است.');
  return viewer;
}

async function directory(): Promise<Directory> {
  const [people, units, pages, saved] = await Promise.all([
    db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName }).from(employees).where(eq(employees.isActive, true)),
    db.selectDistinct({ department: employees.department }).from(employees),
    db.select({ department: departmentPages.department }).from(departmentPages),
    db.select().from(meetingNameMap),
  ]);
  const departments = [...new Set([...units, ...pages].map((u) => u.department).filter(Boolean))];
  return {
    people,
    departments,
    saved: new Map(saved.map((r) => [r.name, { kind: r.kind, employeeId: r.employeeId, department: r.department, label: r.label }])),
  };
}

async function markDuplicates(preview: ImportPreview) {
  const years = [...new Set(preview.meetings.map((m) => m.year))];
  const existing = years.length
    ? await db.select({ id: meetings.id, kind: meetings.kind, number: meetings.number, year: meetings.year, location: meetings.location, title: meetings.title, date: meetings.date }).from(meetings).where(inArray(meetings.year, years))
    : [];
  const seen = new Map<string, string>();
  for (const m of preview.meetings) {
    const same = existing.find(
      (e) => e.kind === m.kind && e.year === m.year && e.location === m.location && (m.number ? e.number === m.number : e.title === m.title && e.date === m.date),
    );
    m.duplicateOf = same?.id ?? null;
    if (same) m.issues.push('این جلسه پیش‌تر در پرتال ثبت شده است و وارد نمی‌شود، مگر اینکه انتخابش کنید.');
    if (m.number) {
      const twin = seen.get(`${m.kind}|${m.year}|${m.location}|${m.number}`);
      if (twin) m.issues.push(`شمارهٔ ${toPersianDigits(m.number)} در همین فایل‌ها برای جلسهٔ دیگری هم آمده است.`);
      seen.set(`${m.kind}|${m.year}|${m.location}|${m.number}`, m.key);
    }
  }
}

function previewView(row: typeof meetingImports.$inferSelect) {
  return {
    id: row.id,
    status: row.status,
    fileNames: row.fileNames,
    meetingCount: row.meetingCount,
    actionCount: row.actionCount,
    createdAt: row.createdAt.toISOString(),
    committedAt: row.committedAt?.toISOString() ?? null,
    undoneAt: row.undoneAt?.toISOString() ?? null,
  };
}

meetingsImportRouter.post(
  '/meetings/imports',
  (req: Request, res: Response, next: NextFunction) => {
    upload.array('files', FILES_MAX)(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? 'حجم هر فایل نباید بیشتر از ۱۰ مگابایت باشد.' : `هر بار حداکثر ${toPersianDigits(FILES_MAX)} فایل.`));
      else next(err);
    });
  },
  route(async (req, res) => {
    const viewer = onlyManager(req);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new HttpError(400, 'فایلی انتخاب نشده است.');
    const s = await loadMeetingSettings();
    const books = files.map((f) => {
      // busboy hands non-ASCII names over as latin1 bytes; a name already decoded has characters past U+00FF.
      const name = [...f.originalname].every((c) => c.charCodeAt(0) <= 0xff) ? Buffer.from(f.originalname, 'latin1').toString('utf8') : f.originalname;
      try {
        return { name, sheets: readWorkbook(f.buffer, name) };
      } catch (err) {
        if (err instanceof SpreadsheetError) throw new HttpError(400, `${name}: ${err.message}`);
        throw err;
      }
    });
    const parsed = parseWorkbooks(books, s);
    if (parsed.meetings.length === 0) throw new HttpError(400, 'در این فایل‌ها صورت‌جلسه‌ای پیدا نشد؛ ستون‌های «شماره»، «عنوان جلسه» و «تصمیمات» باید در سطر عنوان باشند.');
    const preview: ImportPreview = { ...parsed, names: collectNames(parsed.meetings, await directory()) };
    await markDuplicates(preview);
    const importId = newId('mimport');
    await db.insert(meetingImports).values({
      id: importId,
      createdById: viewer.id,
      fileNames: books.map((b) => b.name),
      preview,
      meetingCount: preview.meetings.length,
      actionCount: preview.meetings.reduce((n, m) => n + m.decisions.filter((d) => d.followUp).length, 0),
    });
    res.status(201).json({ id: importId, ...preview });
  }),
);

meetingsImportRouter.get(
  '/meetings/imports',
  route(async (req, res) => {
    onlyManager(req);
    const s = await loadMeetingSettings();
    const rows = await db.select().from(meetingImports).orderBy(desc(meetingImports.createdAt)).limit(50);
    const now = Date.now();
    res.json({
      undoDays: s.importUndoDays,
      imports: rows.map((r) => ({ ...previewView(r), canUndo: r.status === 'committed' && r.committedAt !== null && now - r.committedAt.getTime() < s.importUndoDays * 86_400_000 })),
    });
  }),
);

meetingsImportRouter.get(
  '/meetings/imports/:id',
  route(async (req, res) => {
    onlyManager(req);
    const [row] = await db.select().from(meetingImports).where(eq(meetingImports.id, String(req.params.id)));
    if (!row || row.status !== 'preview') throw new HttpError(404, 'پیش‌نمایش پیدا نشد.');
    res.json({ id: row.id, ...(row.preview as ImportPreview) });
  }),
);

const mapping = z.object({
  kind: z.enum(['person', 'unit', 'external', 'ignore']),
  employeeId: z.string().max(100).nullish(),
  department: z.string().max(200).optional(),
  label: z.string().max(200).optional(),
  /** For a unit with no head on its page, or an outside party: who answers. */
  responderId: z.string().max(100).nullish(),
});

/** Rows written in one statement when an import is committed. */
const IMPORT_BATCH = 500;

const commitSchema = z.object({
  mappings: z.record(z.string().max(300), mapping).default({}),
  /** Meetings left out (their key). A duplicate is left out unless it is in `include`. */
  exclude: z.array(z.string().max(1000)).max(5000).default([]),
  include: z.array(z.string().max(1000)).max(5000).default([]),
  /** archive: unfinished actions are kept as history; open: they are followed up and reminded from now on. */
  mode: z.enum(['archive', 'open']).default('archive'),
  /** The secretary of the imported meetings (whoever kept the Excel file), who answers for what nobody else does. */
  secretaryId: z.string().max(100).nullish(),
  confidential: z.boolean().default(false),
  /** Corrections of a meeting before it is written. */
  fixes: z
    .record(
      z.string().max(1000),
      z.object({ date: z.string().max(10).optional(), title: z.string().max(200).optional(), kind: z.enum(['internal', 'external']).optional(), number: z.string().max(30).optional() }),
    )
    .default({}),
});

meetingsImportRouter.post(
  '/meetings/imports/:id/commit',
  route(async (req, res) => {
    const viewer = onlyManager(req);
    const [row] = await db.select().from(meetingImports).where(eq(meetingImports.id, String(req.params.id)));
    if (!row || row.status !== 'preview') throw new HttpError(404, 'پیش‌نمایش پیدا نشد یا پیش‌تر وارد شده است.');
    const input = parse(commitSchema, req.body);
    const preview = row.preview as ImportPreview;
    const dir = await directory();
    const heads = await headsByUnit();
    const visible = await meetingPeopleIds();
    const known = await namesOf([input.secretaryId, ...Object.values(input.mappings).flatMap((m) => [m.employeeId, m.responderId])]);
    if (input.secretaryId && !known.has(input.secretaryId)) throw new HttpError(400, 'دبیر انتخاب‌شده پیدا نشد.');
    const exclude = new Set(input.exclude);
    const include = new Set(input.include);
    const chosen = preview.meetings.filter((m) => !exclude.has(m.key) && (!m.duplicateOf || include.has(m.key)));
    if (chosen.length === 0) throw new HttpError(400, 'هیچ جلسه‌ای برای ورود انتخاب نشده است.');

    const resolve = (raw: string): (NameSuggestion & { responderId?: string | null }) | null => {
      const name = normalizePersonName(raw);
      return input.mappings[name] ?? suggestName(name, dir).suggestion;
    };
    const today = toJalali(new Date());
    // An action followed from now on whose date already passed gets the same new date as late final minutes.
    const lateDue = addJalaliDays(today, (await loadMeetingSettings()).lateFinalizeDays);
    let actions = 0;
    let openActions = 0;
    const meetingIds: string[] = [];
    // Rows are gathered first and written in batches: a file of several years is thousands of rows.
    const rows = {
      meetings: [] as (typeof meetings.$inferInsert)[],
      items: [] as (typeof meetingItems.$inferInsert)[],
      decisions: [] as (typeof meetingDecisions.$inferInsert)[],
      owners: [] as (typeof meetingActionOwners.$inferInsert)[],
      events: [] as (typeof meetingActionEvents.$inferInsert)[],
    };
    for (const m of chosen) {
      const fix = input.fixes[m.key] ?? {};
      const date = fix.date && isValidJalaliDate(toLatinDigits(fix.date)) ? toLatinDigits(fix.date) : m.date;
      const kind = fix.kind ?? m.kind;
      const year = Number((date ?? '').slice(0, 4)) || m.year;
      const number = fix.number ?? m.number;
      const meetingId = newId('meeting');
      meetingIds.push(meetingId);
      rows.meetings.push({
        id: meetingId,
        kind,
        year,
        seq: m.seq,
        number,
        title: (fix.title ?? m.title).slice(0, 200) || 'بدون عنوان',
        date,
        location: m.location,
        hostDepartment: m.host,
        secretaryId: input.secretaryId ?? null,
        createdById: viewer.id,
        status: 'final',
        confidential: input.confidential,
        finalizedAt: new Date(),
        importId: row.id,
      });
      const itemId = newId('mi');
      rows.items.push({ id: itemId, meetingId, order: 0, title: '', discussion: '' });
      for (const [order, d] of m.decisions.entries()) {
        const decisionId = newId('md');
        rows.decisions.push({ id: decisionId, meetingId, itemId, order, text: d.text.slice(0, 2000), followUp: d.followUp, sourceRow: `${m.file} · ${m.sheet} · ${d.row}` });
        if (!d.followUp) continue;
        const followers = d.followers.map(resolve).filter((f): f is NonNullable<typeof f> => f?.kind === 'person' && Boolean(f.employeeId));
        const followerId = followers[0]?.employeeId ?? null;
        const owners = d.owners.length ? d.owners : d.followers;
        for (const raw of owners) {
          const r = resolve(raw);
          if (r?.kind === 'ignore') continue;
          let kindOf: 'person' | 'unit' | 'external' = 'external';
          let label: string;
          let employeeId: string | null = null;
          let department = '';
          let responderId: string | null = r?.responderId ?? null;
          let responderAuto = false;
          if (r?.kind === 'person' && r.employeeId) {
            kindOf = 'person';
            employeeId = r.employeeId;
            responderId = r.employeeId;
            const p = dir.people.find((x) => x.id === r.employeeId);
            label = known.get(r.employeeId)?.name ?? (p ? `${p.firstName} ${p.lastName}` : raw);
          } else if (r?.kind === 'unit' && r.department) {
            kindOf = 'unit';
            department = r.department;
            label = r.department;
            if (!responderId && heads.get(r.department)) {
              responderId = heads.get(r.department) ?? null;
              responderAuto = true;
            }
          } else {
            label = r?.label || raw;
            responderId ??= followerId;
          }
          responderId ??= input.secretaryId ?? null;
          const status = d.done ? 'done' : input.mode === 'open' && responderId && visible.has(responderId) ? 'open' : 'archived';
          const ownerId = newId('mo');
          rows.owners.push({
            id: ownerId,
            decisionId,
            meetingId,
            kind: kindOf,
            label: label.slice(0, 200),
            employeeId,
            department,
            responderId,
            responderAuto,
            originalDue: d.due,
            dueDate: status === 'open' && (!d.due || d.due < today) ? lateDue : d.due,
            status,
            result: d.result.slice(0, 1000),
            doneAt: d.doneAt,
            doneOnTime: d.doneOnTime,
            // An imported action that is already late is not reminded for every day it missed: only from now on.
            reminded: [],
          });
          rows.events.push({
            id: newId('me'),
            ownerId,
            actorId: viewer.id,
            kind: 'imported',
            reason: `از ${m.file}، برگهٔ ${m.sheet}، ردیف ${d.row}${d.extension ? `؛ تمدید: ${d.extension}` : ''}${status === 'open' && (!d.due || d.due < today) ? `؛ موعد ${d.due ? toPersianDigits(d.due) + ' گذشته بود' : 'نداشت'} و از امروز پیگیری می‌شود` : ''}`,
          });
          actions++;
          if (status === 'open') openActions++;
        }
      }
    }
    await db.transaction(async (tx) => {
      // Claimed first: a second click (or a second tab) finds it taken and writes nothing.
      const [claimed] = await tx
        .update(meetingImports)
        .set({ status: 'committed', committedAt: new Date() })
        .where(and(eq(meetingImports.id, row.id), eq(meetingImports.status, 'preview')))
        .returning({ id: meetingImports.id });
      if (!claimed) throw new HttpError(409, 'این فایل‌ها پیش‌تر وارد شده‌اند.');
      const insert = async <T>(table: Parameters<typeof tx.insert>[0], list: T[]) => {
        for (let i = 0; i < list.length; i += IMPORT_BATCH) await tx.insert(table).values(list.slice(i, i + IMPORT_BATCH) as never);
      };
      await insert(meetings, rows.meetings);
      await insert(meetingItems, rows.items);
      await insert(meetingDecisions, rows.decisions);
      await insert(meetingActionOwners, rows.owners);
      await insert(meetingActionEvents, rows.events);
      // The names chosen are kept for the next import.
      for (const [name, m] of Object.entries(input.mappings)) {
        const values = { kind: m.kind, employeeId: m.kind === 'person' ? (m.employeeId ?? null) : null, department: m.department ?? '', label: m.label ?? '' };
        await tx.insert(meetingNameMap).values({ name, ...values }).onConflictDoUpdate({ target: meetingNameMap.name, set: values });
      }
      await tx
        .update(meetingImports)
        .set({ preview: null, meetingCount: chosen.length, actionCount: actions })
        .where(eq(meetingImports.id, row.id));
    });
    for (const meetingId of meetingIds) await refreshSearchText(meetingId);
    await audit(viewer, {
      action: 'create',
      entity: 'meeting',
      id: row.id,
      title: `ورود سوابق: ${toPersianDigits(chosen.length)} جلسه`,
      detail: `${row.fileNames.join('، ')} — ${toPersianDigits(actions)} اقدام، ${toPersianDigits(openActions)} باز`,
    });
    signalMeeting([viewer.id]);
    res.json({ meetings: chosen.length, actions, openActions });
  }),
);

/** Takes a committed batch back out, within the days the setting allows. */
meetingsImportRouter.post(
  '/meetings/imports/:id/undo',
  route(async (req, res) => {
    const viewer = onlyManager(req);
    const s = await loadMeetingSettings();
    const [row] = await db.select().from(meetingImports).where(eq(meetingImports.id, String(req.params.id)));
    if (!row || row.status !== 'committed' || !row.committedAt) throw new HttpError(404, 'این ورود پیدا نشد.');
    if (Date.now() - row.committedAt.getTime() > s.importUndoDays * 86_400_000) throw new HttpError(400, `بازگرداندن ورود فقط تا ${toPersianDigits(s.importUndoDays)} روز ممکن است.`);
    // What was done on these meetings after they came in goes with them: the person in charge is asked first.
    const confirm = parse(z.object({ confirm: z.boolean().default(false) }), req.body ?? {}).confirm;
    const own = await db.select({ id: meetings.id, updatedAt: meetings.updatedAt, revisions: meetings.revisions }).from(meetings).where(eq(meetings.importId, row.id));
    const ids = own.map((m) => m.id);
    const later = ids.length
      ? await db
          .select({ id: meetingActionEvents.id })
          .from(meetingActionEvents)
          .innerJoin(meetingActionOwners, eq(meetingActionOwners.id, meetingActionEvents.ownerId))
          .where(and(inArray(meetingActionOwners.meetingId, ids), ne(meetingActionEvents.kind, 'imported')))
      : [];
    const edited = own.filter((m) => m.revisions.length > 0 || m.updatedAt.getTime() > row.committedAt!.getTime() + 60_000).length;
    if ((later.length || edited) && !confirm) {
      const parts = [later.length ? `${toPersianDigits(later.length)} پاسخ یا تغییر اقدام` : '', edited ? `${toPersianDigits(edited)} جلسهٔ ویرایش‌شده` : ''].filter(Boolean).join(' و ');
      throw new HttpError(409, `پس از این ورود ${parts} ثبت شده است که با برگرداندن پاک می‌شود.`, 'confirm_undo');
    }
    const removed = await db.delete(meetings).where(eq(meetings.importId, row.id)).returning({ id: meetings.id });
    await db.update(meetingImports).set({ status: 'undone', undoneAt: new Date() }).where(eq(meetingImports.id, row.id));
    await audit(viewer, { action: 'delete', entity: 'meeting', id: row.id, title: `بازگرداندن ورود سوابق: ${toPersianDigits(removed.length)} جلسه` });
    signalMeeting([viewer.id]);
    res.json({ removed: removed.length });
  }),
);

meetingsImportRouter.delete(
  '/meetings/imports/:id',
  route(async (req, res) => {
    onlyManager(req);
    await db.delete(meetingImports).where(and(eq(meetingImports.id, String(req.params.id)), eq(meetingImports.status, 'preview')));
    res.json({ ok: true });
  }),
);

const scanFile = z.object({ name: z.string().max(300), url: z.string().max(500).startsWith('/'), size: z.number().int().min(0), mimeType: z.string().max(200) });

/**
 * Scans of old minutes, already uploaded (to /api/meetings/files): each goes to the meeting whose number is in
 * its file name (5032.pdf, 1405-01.jpg). `year` and `location` settle a number used in more than one year or
 * branch. A confidential meeting takes scans only from those who run it, like any other change to it.
 */
meetingsImportRouter.post(
  '/meetings/scans',
  route(async (req, res) => {
    const viewer = onlyManager(req);
    const input = parse(z.object({ files: z.array(scanFile).min(1).max(500), year: z.number().int().min(1300).max(1500).optional(), location: z.string().max(200).optional() }), req.body);
    const tokens = (name: string) => [...toLatinDigits(name).matchAll(/\d{4}-\d{1,3}|\d{2,6}/g)].map((m) => m[0]);
    const all = await db
      .select({ id: meetings.id, number: meetings.number, year: meetings.year, location: meetings.location, files: meetings.files, title: meetings.title, confidential: meetings.confidential, secretaryId: meetings.secretaryId, chairId: meetings.chairId, createdById: meetings.createdById })
      .from(meetings);
    const reachable = all.filter((m) => !m.confidential || m.secretaryId === viewer.id || m.chairId === viewer.id || m.createdById === viewer.id);
    // Only files this person uploaded and that are not attached anywhere yet.
    const names = input.files.map((f) => storedNameOf(f.url)).filter((n): n is string => Boolean(n));
    const mine = new Set(
      names.length
        ? (await db.select({ name: meetingFiles.name }).from(meetingFiles).where(and(inArray(meetingFiles.name, names), eq(meetingFiles.uploadedById, viewer.id), isNull(meetingFiles.meetingId)))).map((r) => r.name)
        : [],
    );
    const matched: { file: string; meeting: string; number: string }[] = [];
    const unmatched: { file: string; reason: string }[] = [];
    const additions = new Map<string, MeetingFile[]>();
    for (const f of input.files) {
      const stored = storedNameOf(f.url);
      if (!stored || !mine.has(stored)) {
        unmatched.push({ file: f.name, reason: 'این فایل پیدا نشد یا پیش‌تر به جلسه‌ای پیوست شده است؛ آن را دوباره بارگذاری کنید.' });
        continue;
      }
      const candidates = reachable.filter(
        (m) => m.number && tokens(f.name).includes(m.number) && (!input.year || m.year === input.year) && (!input.location || m.location === input.location),
      );
      if (candidates.length !== 1) {
        unmatched.push({ file: f.name, reason: candidates.length === 0 ? 'جلسه‌ای با شمارهٔ نام این فایل پیدا نشد.' : `${toPersianDigits(candidates.length)} جلسه با این شماره هست؛ سال یا شعبه را انتخاب کنید.` });
        continue;
      }
      const m = candidates[0];
      const list = additions.get(m.id) ?? [];
      if (m.files.length + list.length >= MEETING_FILES_MAX) {
        unmatched.push({ file: f.name, reason: `جلسهٔ ${toPersianDigits(m.number)} بیش از ${toPersianDigits(MEETING_FILES_MAX)} پیوست نمی‌گیرد.` });
        continue;
      }
      if (m.files.some((x) => x.url === f.url) || list.some((x) => x.url === f.url)) continue;
      list.push(f);
      additions.set(m.id, list);
      matched.push({ file: f.name, meeting: m.id, number: m.number });
    }
    await db.transaction(async (tx) => {
      for (const [meetingId, list] of additions) {
        const m = all.find((x) => x.id === meetingId)!;
        const files = await claimMeetingFiles([...m.files, ...list], { viewerId: viewer.id, meetingId, kept: m.files, tx });
        await tx.update(meetings).set({ files, updatedAt: new Date() }).where(eq(meetings.id, meetingId));
      }
    });
    // Queues the scans to be read, so their words can be searched.
    for (const meetingId of additions.keys()) await refreshSearchText(meetingId);
    if (matched.length) await audit(viewer, { action: 'update', entity: 'meeting', title: `پیوست اسکن صورت‌جلسات: ${toPersianDigits(matched.length)} فایل` });
    signalMeeting([viewer.id]);
    res.json({ matched, unmatched });
  }),
);

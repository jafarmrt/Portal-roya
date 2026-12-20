import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { db, pool } from '../server/db/index';
import { employees, meetingActionOwners, meetingFiles, meetings, notifications } from '../server/db/schema';
import { cleanOrphanMeetingFiles, meetingFilesDir, moveLegacyMeetingFiles } from '../server/meetingFiles';
import { processMeetingReminders } from '../server/meetings';
import { toJalali } from '../shared/jalali';
import { saysDone } from '../shared/meetings';
import { createEmployee, resetDatabase, setupAdmin, remindOnHolidays } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;
type Uploaded = { name: string; url: string; size: number; mimeType: string };

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 24 * 60 * 60 * 1000));
const TODAY = day(0);
const atHour = (hour: number) => {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d;
};

describe('reading «وضعیت» of the old files', () => {
  it('tells done from not done', () => {
    for (const done of ['انجام شد', 'انجام گرفت', 'تکمیل شد', 'اتمام', 'خاتمه یافت', 'پایان یافت', 'بله', 'done', 'انجام‌شد', 'انجام شده است']) expect(saysDone(done), done).toBe(true);
    for (const open of ['ناتمام', 'نا تمام', 'انجام نشد', 'تکمیل نشده', 'نیمه‌تمام', 'در حال انجام', 'در دست اقدام', 'بخشی انجام شد', 'عدم انجام', 'خیر', 'معوق', 'لغو شد', 'جاری', '']) expect(saysDone(open), open).toBe(false);
  });
});

describe('«صورت‌جلسات»: private files, kept history and confidential meetings', () => {
  let admin: Agent;
  let sec: Person;
  let ali: Person;
  let sara: Person;
  let boss: Person;
  let outsider: Person;
  let secretId: string;
  let scan: Uploaded;
  let saraAction: string;
  let proof: Uploaded;

  const upload = async (who: { agent: Agent } | Agent, name: string, type = 'application/pdf', body = '%PDF-1.4 minutes') => {
    const agent = 'agent' in who ? who.agent : who;
    return (await agent.post('/api/meetings/files').attach('file', Buffer.from(body), { filename: name, contentType: type }).expect(201)).body as Uploaded;
  };

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    await remindOnHolidays(admin);
    sec = await createEmployee(admin, { username: 'sx.sec' });
    ali = await createEmployee(admin, { username: 'sx.ali' });
    sara = await createEmployee(admin, { username: 'sx.sara' });
    boss = await createEmployee(admin, { username: 'sx.boss' });
    outsider = await createEmployee(admin, { username: 'sx.outsider' });
    await db.update(employees).set({ directManagerId: boss.id }).where(eq(employees.id, ali.id));
    await db.update(employees).set({ directManagerId: boss.id }).where(eq(employees.id, sara.id));
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id, sara.id, boss.id, outsider.id] }).expect(200);
  });
  afterAll(() => pool.end());

  const secret = (extra: Record<string, unknown> = {}) => ({
    kind: 'internal',
    title: 'جلسهٔ هیئت‌مدیره',
    date: TODAY,
    confidential: true,
    people: [
      { employeeId: sec.id, attendance: 'present' },
      { employeeId: ali.id, attendance: 'present' },
    ],
    items: [
      {
        title: 'قراردادها',
        discussion: 'وضعیت قراردادهای سال بررسی شد.',
        decisions: [
          { text: 'تعدیل نرخ قرارداد پیمانکار', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(5) }] },
          { text: 'خرید سرور تازه برای بایگانی', followUp: true, owners: [{ kind: 'person', employeeId: sara.id, dueDate: day(7) }] },
        ],
      },
    ],
    ...extra,
  });

  it('lets a secretary attach a PDF and keeps it out of the open uploads folder', async () => {
    scan = await upload(sec, 'صورتجلسه امضاشده.pdf');
    expect(scan.url).toMatch(/^\/api\/meetings\/files\/[\w-]+\.pdf$/);
    expect(fs.existsSync(path.join(meetingFilesDir(), scan.url.split('/').pop()!))).toBe(true);
    // Before it is attached, it is its uploader's alone.
    await sec.agent.get(scan.url).expect(200);
    await ali.agent.get(scan.url).expect(404);
    // An address of another kind, another site, or a file someone else uploaded is refused.
    const others = await upload(outsider, 'other.pdf');
    for (const bad of ['/uploads/x.pdf', '//evil.example/x.pdf', others.url]) {
      await sec.agent.post('/api/meetings').send(secret({ files: [{ name: 'x.pdf', url: bad, size: 1, mimeType: 'application/pdf' }] })).expect(400);
    }
    const created = (await sec.agent.post('/api/meetings').send(secret({ files: [{ ...scan, size: 999_999, mimeType: 'text/html' }] })).expect(201)).body;
    secretId = created.id;
    // The type and size are the ones recorded at upload.
    expect(created.files).toEqual([{ name: scan.name, url: scan.url, size: scan.size, mimeType: 'application/pdf' }]);
    // Once attached it cannot be pulled into another meeting.
    await outsider.agent.post('/api/meetings').send(secret({ people: [], items: [], files: [scan] })).expect(400);

    await sec.agent.post(`/api/meetings/${secretId}/send`).expect(200);
    await ali.agent.post(`/api/meetings/${secretId}/approve`).send({ approve: true }).expect(200);
    await sec.agent.post(`/api/meetings/${secretId}/finalize`).expect(200);

    const served = await ali.agent.get(scan.url).expect(200);
    expect(served.headers).toMatchObject({ 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'content-type': 'application/pdf' });
    expect(served.headers['content-security-policy']).toContain('sandbox');
    expect(served.headers['content-disposition']).toContain('attachment');
    // Sara only answers one action of the confidential meeting; the person in charge does not see it at all.
    await sara.agent.get(scan.url).expect(404);
    await admin.get(scan.url).expect(404);
    await outsider.agent.get(scan.url).expect(404);
  });

  it('serves the proof of an action to its owner and to those who see the minutes', async () => {
    saraAction = (await sara.agent.get('/api/meetings/actions/mine').expect(200)).body[0].id;
    proof = await upload(sara, 'فاکتور.png', 'image/png', '\x89PNG\r\n\x1a\nproof');
    await sara.agent.post(`/api/meetings/actions/${saraAction}/answer`).send({ done: true, note: 'سرور خریداری شد', evidence: [proof] }).expect(200);
    expect((await sara.agent.get(proof.url).expect(200)).headers['content-disposition']).toContain('inline');
    await ali.agent.get(proof.url).expect(200);
    await sec.agent.get(proof.url).expect(200);
    await outsider.agent.get(proof.url).expect(404);
  });

  it('searches only through what each viewer may read', async () => {
    const search = async (who: Person, q: string) => (await who.agent.get('/api/meetings').query({ q }).expect(200)).body as { id: string; snippet: string }[];
    expect(await search(ali, 'تعدیل')).toHaveLength(1);
    // Sara sees only her own action of the confidential meeting: the other decision does not find it.
    expect(await search(sara, 'تعدیل')).toEqual([]);
    expect(await search(sara, 'پیمانکار')).toEqual([]);
    const mine = await search(sara, 'سرور');
    expect(mine).toHaveLength(1);
    expect(mine[0].snippet).not.toContain('تعدیل');

    // An invitation finds the meeting by its agenda, never by the draft of its minutes.
    const draft = (
      await sec.agent
        .post('/api/meetings')
        .send({
          kind: 'internal',
          title: 'برنامهٔ فصل',
          date: day(1),
          agenda: 'برنامهٔ نمایشگاه بهاره',
          people: [{ employeeId: sec.id }, { employeeId: outsider.id }],
          items: [{ title: 'بودجه', discussion: 'بودجهٔ تبلیغات کم شود', decisions: [] }],
        })
        .expect(201)
    ).body;
    await sec.agent.post(`/api/meetings/${draft.id}/invite`).expect(200);
    expect(await search(outsider, 'نمایشگاه')).toHaveLength(1);
    expect(await search(outsider, 'تبلیغات')).toEqual([]);
    await sec.agent.delete(`/api/meetings/${draft.id}`).expect(200);
  });

  it('keeps an answered action, and its history, when a correction takes it off the minutes', async () => {
    const reason = 'خرید سرور به جلسهٔ بعد رفت';
    const without = secret({
      reason,
      files: [scan],
      items: [{ title: 'قراردادها', discussion: 'وضعیت قراردادهای سال بررسی شد.', decisions: [] }],
    });
    const current = (await sec.agent.get(`/api/meetings/${secretId}`).expect(200)).body;
    without.items = [
      {
        ...current.items[0],
        decisions: [
          {
            id: current.items[0].decisions[0].id,
            text: current.items[0].decisions[0].text,
            followUp: true,
            owners: [{ id: current.items[0].decisions[0].owners[0].id, kind: 'person', employeeId: ali.id, dueDate: day(5) }],
          },
        ],
      },
    ];
    const asked = await sec.agent.put(`/api/meetings/${secretId}`).send(without).expect(409);
    expect(asked.body).toMatchObject({ code: 'confirm_removal' });
    expect(asked.body.error).toContain('خرید سرور');
    // Nothing changed, and no version of the minutes was kept for a correction that did not happen.
    let seen = (await sec.agent.get(`/api/meetings/${secretId}`).expect(200)).body;
    expect(seen.revisions).toHaveLength(0);
    expect(seen.items[0].decisions).toHaveLength(2);

    seen = (await sec.agent.put(`/api/meetings/${secretId}`).send({ ...without, confirmRemoval: true }).expect(200)).body;
    expect(seen.revisions).toHaveLength(1);
    expect(seen.items[0].decisions).toHaveLength(1);
    expect(seen.removedActions).toHaveLength(1);
    expect(seen.removedActions[0]).toMatchObject({
      decision: 'خرید سرور تازه برای بایگانی',
      reason,
      action: { status: 'done', result: 'سرور خریداری شد', evidence: [expect.objectContaining({ url: proof.url })] },
    });
    expect(seen.removedActions[0].action.history.map((h: { kind: string }) => h.kind)).toContain('done');
    // The attendees read the minutes; the kept actions are for the secretary.
    expect((await ali.agent.get(`/api/meetings/${secretId}`).expect(200)).body.removedActions).toEqual([]);
    expect((await sara.agent.get('/api/meetings/actions/mine').expect(200)).body).toEqual([]);
    // The proof stays with the meeting.
    await sec.agent.get(proof.url).expect(200);
  });

  it('never puts the text of a confidential meeting in a notification or its email', async () => {
    const [owner] = await db
      .select()
      .from(meetingActionOwners)
      .where(and(eq(meetingActionOwners.meetingId, secretId), eq(meetingActionOwners.responderId, ali.id)));
    await db.update(meetingActionOwners).set({ dueDate: day(-20) }).where(eq(meetingActionOwners.id, owner.id));
    await processMeetingReminders(atHour(9));
    await ali.agent.post(`/api/meetings/actions/${owner.id}/answer`).send({ done: false, reason: 'نرخ تازهٔ پیمانکار نرسید', newDue: day(5) }).expect(200);
    const notes = await db.select().from(notifications).where(eq(notifications.type, 'meeting'));
    expect(notes.length).toBeGreaterThan(3);
    expect(notes.some((n) => n.userId === boss.id)).toBe(true);
    for (const n of notes) {
      expect(`${n.title} ${n.message}`).not.toMatch(/تعدیل|پیمانکار|سرور|هیئت‌مدیره/);
    }
  });

  it('adds a meeting to a series only for those who belong to it, and carries over only what each may see', async () => {
    const series = (await sec.agent.post('/api/meetings/series').send({ title: 'کمیتهٔ فنی', members: [{ employeeId: ali.id }, { employeeId: sara.id }] }).expect(201)).body;
    const plain = { kind: 'internal', title: 'کمیتهٔ فنی', date: TODAY, seriesId: series.id, items: [] };
    // Somebody outside the series cannot slip a meeting into it, even knowing its id.
    await outsider.agent.post('/api/meetings').send(plain).expect(400);
    const byMember = (await ali.agent.post('/api/meetings').send({ ...plain, people: [{ employeeId: ali.id }] }).expect(201)).body;
    await ali.agent.delete(`/api/meetings/${byMember.id}`).expect(200);

    // An earlier confidential meeting of the series, with Ali only.
    const first = (
      await sec.agent
        .post('/api/meetings')
        .send({
          ...plain,
          date: day(-7),
          confidential: true,
          people: [{ employeeId: sec.id }, { employeeId: ali.id, attendance: 'absent' }],
          items: [{ title: '', decisions: [{ text: 'مهاجرت محرمانهٔ پایگاه داده', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(10) }] }] }],
        })
        .expect(201)
    ).body;
    await sec.agent.post(`/api/meetings/${first.id}/finalize`).expect(200);
    const next = (await sec.agent.post('/api/meetings').send({ ...plain, people: [{ employeeId: sec.id }, { employeeId: ali.id }, { employeeId: sara.id }] }).expect(201)).body;
    await sec.agent.post(`/api/meetings/${next.id}/send`).expect(200);
    expect((await ali.agent.get(`/api/meetings/${next.id}`).expect(200)).body.carryOver.map((r: { decision: string }) => r.decision)).toEqual(['مهاجرت محرمانهٔ پایگاه داده']);
    expect((await sara.agent.get(`/api/meetings/${next.id}`).expect(200)).body.carryOver).toEqual([]);
  });

  it('moves files attached before to the private folder', async () => {
    const stored = `${randomUUID()}.pdf`;
    fs.mkdirSync(config.uploadDir, { recursive: true });
    fs.writeFileSync(path.join(config.uploadDir, stored), '%PDF-1.4 old scan');
    await db.update(meetings).set({ files: [{ name: 'قدیمی.pdf', url: `/uploads/${stored}`, size: 0, mimeType: 'application/pdf' }] }).where(eq(meetings.id, secretId));
    expect(await moveLegacyMeetingFiles()).toBe(1);
    const [row] = await db.select().from(meetings).where(eq(meetings.id, secretId));
    expect(row.files).toEqual([{ name: 'قدیمی.pdf', url: `/api/meetings/files/${stored}`, size: 0, mimeType: 'application/pdf' }]);
    expect((await db.select().from(meetingFiles).where(eq(meetingFiles.name, stored)))[0]).toMatchObject({ meetingId: secretId, size: 17 });
    expect(fs.existsSync(path.join(config.uploadDir, stored))).toBe(false);
    await ali.agent.get(`/api/meetings/files/${stored}`).expect(200);
    await outsider.agent.get(`/api/meetings/files/${stored}`).expect(404);
    await ali.agent.get(`/uploads/${stored}`).expect(404);
    // A second start finds nothing left to move.
    expect(await moveLegacyMeetingFiles()).toBe(0);
  });

  it('removes files that were uploaded and never attached', async () => {
    const stray = await upload(outsider, 'stray.pdf');
    const name = stray.url.split('/').pop()!;
    await db.update(meetingFiles).set({ createdAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(meetingFiles.name, name));
    await cleanOrphanMeetingFiles();
    expect(await db.select().from(meetingFiles).where(eq(meetingFiles.name, name))).toEqual([]);
    expect(fs.existsSync(path.join(meetingFilesDir(), name))).toBe(false);
    // Attached files stay.
    await ali.agent.get(scan.url).expect(200);
  });
});

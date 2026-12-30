import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { db, pool } from '../server/db/index';
import { applications, candidateFiles, candidates, recruitmentEvents } from '../server/db/schema';
import { purgeExpiredCandidates } from '../server/recruitmentRetention';
import { unzip } from '../server/spreadsheet';
import { withoutContacts } from '../shared/candidates';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const PDF = Buffer.from('%PDF-1.4\n%%EOF\n', 'latin1');
const DESIGN = 'طراحی';

describe('résumés from Jobinja, sent by the browser extension', () => {
  let admin: Agent;
  let expert: Person;
  let head: Person;
  let requestId: string;
  let closedId: string;

  const send = (fields: Record<string, string>, file?: Buffer, name = 'سارا کریمی.pdf') => {
    let call = expert.agent.post('/api/recruitment/jobinja/applicants');
    for (const [key, value] of Object.entries({ requestId, post: 'tMEO', ...fields })) call = call.field(key, value);
    return file ? call.attach('files', file, name) : call;
  };
  const newRequest = async () => (await head.agent.post('/api/recruitment/requests').send({ department: DESIGN, jobTitle: 'طراح داخلی', headcount: 1, jobNotes: '', reason: 'جایگزینی', proposedGrade: 2 }).expect(201)).body.id as string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    const viewer = (await admin.post('/api/roles').send({ name: 'کارشناس جذب', description: '', permissions: ['recruitment.view'] }).expect(201)).body;
    const hr = await createEmployee(admin, { username: 'jb.hr', department: 'd', role: manager.id });
    expert = await createEmployee(admin, { username: 'jb.expert', department: 'd', role: viewer.id });
    head = await createEmployee(admin, { username: 'jb.head', department: DESIGN });
    const ceo = await createEmployee(admin, { username: 'jb.ceo', department: 'd' });
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: head.id, about: '' }).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, expert, head, ceo].map((p) => p.id) }).expect(200);
    await hr.agent.put('/api/recruitment/settings').send({ deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any' }).expect(200);
    requestId = await newRequest();
    await hr.agent.post(`/api/recruitment/requests/${requestId}/decision`).send({ decision: 'approve', grade: 2 }).expect(200);
    await ceo.agent.post(`/api/recruitment/requests/${requestId}/decision`).send({ decision: 'approve' }).expect(200);
    closedId = await newRequest();
  });
  afterAll(async () => {
    for (const file of await db.select().from(candidateFiles)) fs.rmSync(path.join(config.privateDir, file.storedName), { force: true });
    await pool.end();
  });

  it('is out of reach until its switch is on, for whoever is not of recruitment, and while recruitment is hidden', async () => {
    await expert.agent.get('/api/recruitment/jobinja/state?post=tMEO').expect(404);
    await admin.put('/api/settings/features/jobinjaImport').send({ state: 'on' }).expect(200);
    await expert.agent.get('/api/recruitment/jobinja/state?post=tMEO').expect(200);
    await head.agent.get('/api/recruitment/jobinja/state?post=tMEO').expect(403);
    await head.agent.get('/api/recruitment/jobinja/extension.zip').expect(403);
    await head.agent.post('/api/recruitment/jobinja/applicants').field('requestId', requestId).expect(403);
    await admin.put('/api/settings/features/recruitment').send({ state: 'off' }).expect(200);
    await expert.agent.get('/api/recruitment/jobinja/state?post=tMEO').expect(404);
    await admin.put('/api/settings/features/recruitment').send({ state: 'preview' }).expect(200);
  });

  it('offers only the open requests', async () => {
    const { body } = await expert.agent.get('/api/recruitment/jobinja/state?post=tMEO').expect(200);
    expect(body.requests.map((r: { id: string }) => r.id)).toEqual([requestId]);
    expect(body).toMatchObject({ sent: [], lastRequestId: null });
    await expert.agent.get('/api/recruitment/jobinja/state?post=../x').expect(400);
    await send({ requestId: closedId, applicantId: '9', fullName: 'الف' }).expect(409);
  });

  it('adds an applicant once, with contacts and file, and remembers them', async () => {
    const first = (await send({ applicantId: '101', fullName: 'سارا کریمی', mobile: '۰۹۱۲ ۱۲۳ ۴۵۶۷', email: 'Sara@Example.com' }, PDF).expect(201)).body;
    expect(first.result).toBe('added');
    expect((await send({ applicantId: '101', fullName: 'سارا کریمی' }, PDF).expect(200)).body).toEqual({ result: 'already', applicationId: first.applicationId });
    const { body } = await expert.agent.get(`/api/recruitment/applications/${first.applicationId}`).expect(200);
    expect(body).toMatchObject({ source: 'جابینجا', candidate: { fullName: 'سارا کریمی', mobile: '09121234567', email: 'sara@example.com' } });
    expect(body.files.map((f: { name: string }) => f.name)).toEqual(['سارا کریمی.pdf']);

    // The same person through another ad: the same application, with the new file.
    const again = (await send({ post: 'aB12', applicantId: '555', fullName: 'سارا', mobile: '09121234567' }, PDF).expect(201)).body;
    expect(again).toEqual({ result: 'duplicate', applicationId: first.applicationId });
    const state = (await expert.agent.get('/api/recruitment/jobinja/state?post=tMEO').expect(200)).body;
    expect(state).toMatchObject({ sent: ['101'], lastRequestId: requestId });
  });

  it('never adds someone twice when two pages send them at the same moment', async () => {
    const results = await Promise.all([1, 2, 3].map(() => send({ applicantId: '102', fullName: 'بی‌تماس' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await db.select().from(candidates).where(eq(candidates.fullName, 'بی‌تماس'))).toHaveLength(1);
  });

  it('refuses a file that is no résumé and leaves nothing behind; odd contacts are left empty', async () => {
    await send({ applicantId: '103', fullName: 'فایل بد' }, Buffer.from('<html>login</html>'), 'x.pdf').expect(400);
    expect(await db.select().from(candidates).where(eq(candidates.fullName, 'فایل بد'))).toHaveLength(0);
    const { body } = await send({ applicantId: '103', fullName: 'فایل بد', mobile: '123', email: 'not-an-email' }, PDF).expect(201);
    expect((await expert.agent.get(`/api/recruitment/applications/${body.applicationId}`).expect(200)).body.candidate).toMatchObject({ mobile: '', email: '' });
  });

  it('keeps the profile of someone without a file, minus contact details, until their data is removed', async () => {
    const { body } = await send({ applicantId: '104', fullName: 'بدون فایل', profile: 'سابقه: ۵ سال طراحی از ۱۳۹۵ - ۱۴۰۰\nتماس ۰۹۱۲ ۱۱۱ ۲۲۳۳ یا a.b@example.com' }).expect(201);
    const note = async () => (await db.select().from(recruitmentEvents).where(eq(recruitmentEvents.recordId, body.applicationId))).find((e) => e.action === 'note')?.comment;
    expect(await note()).toBe('سابقه: ۵ سال طراحی از ۱۳۹۵ - ۱۴۰۰\nتماس … یا …');
    const long = new Date('2015-01-01');
    await db.update(applications).set({ status: 'rejected', closedAt: long, updatedAt: long }).where(eq(applications.id, body.applicationId));
    expect(await purgeExpiredCandidates()).toBe(1);
    expect(await note()).toBe('');
    expect(withoutContacts('+98 912 111 2233 و (021) 88776655')).toBe('… و …');
  });

  it('hands out the extension, made for the address it was asked at and no other', async () => {
    const get = (host: string, query = '') =>
      expert.agent
        .get(`/api/recruitment/jobinja/extension.zip${query}`)
        .set('Host', host)
        .buffer(true)
        .parse((res, done) => {
          const parts: Buffer[] = [];
          res.on('data', (part: Buffer) => parts.push(part));
          res.on('end', () => done(null, Buffer.concat(parts)));
        });
    const files = unzip((await get('srv-portal:3000', '?https=1').expect(200)).body as Buffer, () => true);
    expect([...files.keys()].sort()).toEqual(['background.js', 'manifest.json', 'panel.js', 'popup.html', 'popup.js', 'portal.js', 'read.js'].map((f) => `roya-jobinja/${f}`));
    const manifest = JSON.parse(files.get('roya-jobinja/manifest.json')!);
    expect(manifest.host_permissions).toEqual(['https://*.jobinja.ir/*', 'https://*.jobinjacdn.com/*', 'https://srv-portal:3000/*']);
    expect(files.get('roya-jobinja/portal.js')).toBe('self.ROYA_PORTAL = "https://srv-portal:3000";\n');
    await get('evil"host').expect(400);
  });
});

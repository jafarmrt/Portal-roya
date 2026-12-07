import { eq } from 'drizzle-orm';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { db, pool } from '../server/db/index';
import { applications, candidateFiles, candidateLinks, candidateProfiles, candidates } from '../server/db/schema';
import { clearStaleDrafts, purgeExpiredCandidates } from '../server/recruitmentRetention';
import { emptyGeneral, emptyPrivate } from '../shared/orgResume';
import { app, createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const DESIGN = 'طراحی';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]);

const tokenOf = (url: string) => url.split('#apply/')[1];
const anon = () => request(app);

function resume(extra: { phone?: string; nationalId?: string; salary?: string; jobs?: number } = {}) {
  const general = { ...emptyGeneral(), jobWanted: 'طراح داخلی', education: [{ level: 'کارشناسی', place: 'تهران', institution: 'دانشگاه', field: 'معماری', gpa: '17', from: '1395', to: '1399' }] };
  general.jobs = Array.from({ length: extra.jobs ?? 1 }, (_, i) => ({ org: `شرکت ${i + 1}`, position: 'طراح', from: '1399', to: '1402', duties: 'طراحی', leaveReason: '', notes: '' }));
  general.fears = ['مرگ', 'چیزی که در فرم نیست'];
  const priv = { ...emptyPrivate(), phone: extra.phone ?? '09121112233', nationalId: extra.nationalId ?? '0012345678', expectedSalary: extra.salary ?? '۳۰ میلیون' };
  priv.jobRefs = general.jobs.map(() => ({ lastPay: '۲۰ میلیون', managerName: 'مدیر قبلی', phone: '021' }));
  return { general, private: priv };
}

describe('«جذب و استخدام» 2-ب: the organizational resume and the candidate’s personal link', () => {
  let admin: Agent;
  let hr: Person;
  let expert: Person;
  let designHead: Person;
  let ceo: Person;
  let colleague: Person;
  let requestId: string;
  let applicationId: string;
  let candidateId: string;
  let token: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    const viewer = (await admin.post('/api/roles').send({ name: 'کارشناس جذب', description: '', permissions: ['recruitment.view'] }).expect(201)).body;
    hr = await createEmployee(admin, { username: 'or.hr', department: 'd', role: manager.id });
    expert = await createEmployee(admin, { username: 'or.expert', department: 'd', role: viewer.id });
    designHead = await createEmployee(admin, { username: 'or.designhead', department: DESIGN });
    ceo = await createEmployee(admin, { username: 'or.ceo', department: 'd' });
    colleague = await createEmployee(admin, { username: 'or.colleague', department: DESIGN });
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designHead.id, about: '' }).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, expert, designHead, ceo, colleague].map((p) => p.id) }).expect(200);
    await hr.agent.put('/api/recruitment/settings').send({ deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any' }).expect(200);
    const created = (await designHead.agent.post('/api/recruitment/requests').send({ department: DESIGN, jobTitle: 'طراح داخلی', headcount: 1, jobNotes: '', reason: 'جایگزینی', proposedGrade: 1 }).expect(201)).body;
    await hr.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve', grade: 1 }).expect(200);
    await ceo.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    requestId = created.id;
    const added = (await expert.agent.post(`/api/recruitment/requests/${requestId}/applications`).send({ fullName: 'نرگس محمدی', mobile: '09121112233', email: 'n@example.com' }).expect(201)).body;
    applicationId = added.application.id;
    candidateId = added.application.candidate.id;
  });
  afterAll(async () => {
    for (const file of await db.select().from(candidateFiles)) fs.rmSync(path.join(config.privateDir, file.storedName), { force: true });
    await pool.end();
  });

  it('keeps the public address and the link’s life in the settings', async () => {
    const base = { deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any' };
    await hr.agent.put('/api/recruitment/settings').send({ ...base, publicUrl: 'javascript:alert(1)' }).expect(400);
    await hr.agent.put('/api/recruitment/settings').send({ ...base, linkDays: 90 }).expect(400);
    await hr.agent.put('/api/recruitment/settings').send({ ...base, publicUrl: 'https://portal.example.com/', linkDays: 5 }).expect(200);
    const { settings } = (await hr.agent.get('/api/recruitment/settings').expect(200)).body;
    expect(settings).toMatchObject({ publicUrl: 'https://portal.example.com', linkDays: 5 });
  });

  it('lets only recruitment’s people make a link, shows it once, and keeps only its hash', async () => {
    await designHead.agent.post(`/api/recruitment/applications/${applicationId}/link`).send({}).expect(403);
    await colleague.agent.post(`/api/recruitment/applications/${applicationId}/link`).send({}).expect(403);
    const first = (await expert.agent.post(`/api/recruitment/applications/${applicationId}/link`).send({}).expect(201)).body;
    expect(first.url).toMatch(/^https:\/\/portal\.example\.com\/#apply\/[A-Za-z0-9_-]{43}$/);
    expect(new Date(first.expiresAt).getTime() - Date.now()).toBeGreaterThan(4.9 * 86_400_000);
    const stored = await db.select().from(candidateLinks).where(eq(candidateLinks.candidateId, candidateId));
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(tokenOf(first.url));
    // A new link replaces the old one.
    const second = (await expert.agent.post(`/api/recruitment/applications/${applicationId}/link`).send({ days: 2 }).expect(201)).body;
    await anon().get('/api/apply/form').set('x-apply-token', tokenOf(first.url)).expect(404);
    token = tokenOf(second.url);
    const profile = (await expert.agent.get(`/api/recruitment/candidates/${candidateId}/profile`).expect(200)).body;
    expect(profile.links.map((l: { status: string }) => l.status)).toEqual(['active', 'revoked']);
  });

  it('opens the form with the token alone, and with nothing else', async () => {
    await anon().get('/api/apply/form').expect(404);
    await anon().get('/api/apply/form').set('x-apply-token', 'x'.repeat(43)).expect(404);
    const form = (await anon().get('/api/apply/form').set('x-apply-token', token).expect(200)).body;
    expect(form).toMatchObject({ status: 'active', name: 'نرگس محمدی', jobTitle: 'طراح داخلی', files: [] });
    expect(form.consentText).toContain('۵ سال');
    expect(form.general.jobs).toEqual([]);
    // The link opens nothing of the portal itself.
    await anon().get('/api/recruitment/summary').set('x-apply-token', token).expect(401);
  });

  it('saves the draft on the link and never in the resume until it is sent', async () => {
    await anon().put('/api/apply/form').set('x-apply-token', token).send(resume({ phone: '' })).expect(200);
    const form = (await anon().get('/api/apply/form').set('x-apply-token', token).expect(200)).body;
    expect(form.general.jobWanted).toBe('طراح داخلی');
    expect(form.general.fears).toEqual(['مرگ']);
    expect((await db.select().from(candidateProfiles)).length).toBe(0);
  });

  it('takes a PDF or a picture, refuses Word and fakes, and lets the candidate remove their own', async () => {
    const res = await anon()
      .post('/api/apply/files')
      .set('x-apply-token', token)
      .attach('files', PDF, 'رزومه.pdf')
      .attach('files', PNG, 'photo.png')
      .attach('files', DOCX, 'cv.docx')
      .attach('files', Buffer.from('<script>'), 'x.pdf')
      .expect(201);
    expect(res.body.files.map((f: { name: string }) => f.name)).toEqual(['رزومه.pdf', 'photo.png']);
    expect(res.body.skipped).toEqual(['cv.docx', 'x.pdf']);
    const staffView = (await hr.agent.get(`/api/recruitment/applications/${applicationId}`).expect(200)).body;
    expect(staffView.files.filter((f: { fromCandidate: boolean }) => f.fromCandidate)).toHaveLength(2);
    // HR's own files are not theirs to delete.
    const hrFile = await hr.agent.post(`/api/recruitment/candidates/${candidateId}/files`).field('kind', 'other').attach('files', PDF, 'hr.pdf').expect(201);
    const hrFileId = (await db.select().from(candidateFiles).where(eq(candidateFiles.name, 'hr.pdf')))[0].id;
    expect(hrFile.status).toBe(201);
    await anon().delete(`/api/apply/files/${hrFileId}`).set('x-apply-token', token).expect(404);
    const after = (await anon().delete(`/api/apply/files/${res.body.files[1].id}`).set('x-apply-token', token).expect(200)).body;
    expect(after.files).toHaveLength(1);
  });

  it('sends the form once, with consent and a phone, and closes the link', async () => {
    await anon().post('/api/apply/submit').set('x-apply-token', token).send(resume()).expect(400);
    await anon().post('/api/apply/submit').set('x-apply-token', token).send({ ...resume({ phone: ' ' }), consent: true }).expect(400);
    await anon().post('/api/apply/submit').set('x-apply-token', token).send({ ...resume(), consent: true }).expect(200);
    await anon().post('/api/apply/submit').set('x-apply-token', token).send({ ...resume(), consent: true }).expect(409);
    await anon().put('/api/apply/form').set('x-apply-token', token).send(resume()).expect(409);
    await anon().post('/api/apply/files').set('x-apply-token', token).attach('files', PDF, 'late.pdf').expect(409);
    expect((await anon().get('/api/apply/form').set('x-apply-token', token).expect(200)).body).toMatchObject({ status: 'submitted' });
    const [profile] = await db.select().from(candidateProfiles);
    expect(profile.consentAt).not.toBeNull();
    expect(profile.private.nationalId).toBe('0012345678');
    const [link] = await db.select().from(candidateLinks).where(eq(candidateLinks.status, 'submitted'));
    expect(link.draft).toBeNull();
    const detail = (await hr.agent.get(`/api/recruitment/applications/${applicationId}`).expect(200)).body;
    expect(detail.events.map((e: { action: string }) => e.action)).toContain('resume_received');
    const bell = (await expert.agent.get('/api/notifications').expect(200)).body;
    expect(JSON.stringify(bell)).toContain('رزومهٔ سازمانی');
  });

  it('shows the unit only the general part, and lets only HR change the private part', async () => {
    await expert.agent.post(`/api/recruitment/applications/${applicationId}/screen`).send({ decision: 'accepted', grade: 'A' }).expect(200);
    await expert.agent.post(`/api/recruitment/requests/${requestId}/send`).expect(200);
    const forUnit = (await designHead.agent.get(`/api/recruitment/candidates/${candidateId}/profile`).expect(200)).body;
    expect(forUnit.general.jobWanted).toBe('طراح داخلی');
    expect(forUnit.private).toBeNull();
    expect(forUnit.links).toEqual([]);
    expect(forUnit.can).toEqual({ edit: false, link: false, private: false });
    expect(JSON.stringify(forUnit)).not.toContain('0012345678');
    expect(JSON.stringify(forUnit)).not.toContain('مدیر قبلی');
    await designHead.agent.put(`/api/recruitment/candidates/${candidateId}/profile`).send(resume()).expect(403);
    await colleague.agent.get(`/api/recruitment/candidates/${candidateId}/profile`).expect(404);
    const forHr = (await hr.agent.get(`/api/recruitment/candidates/${candidateId}/profile`).expect(200)).body;
    expect(forHr.private.nationalId).toBe('0012345678');
    await hr.agent.put(`/api/recruitment/candidates/${candidateId}/profile`).send(resume({ salary: '۳۵ میلیون', jobs: 12 })).expect(200);
    const [profile] = await db.select().from(candidateProfiles);
    expect(profile.private.expectedSalary).toBe('۳۵ میلیون');
    expect(profile.general.jobs).toHaveLength(10);
  });

  it('revokes a link, drops stale drafts, and purges the resume with the candidate', async () => {
    const made = (await hr.agent.post(`/api/recruitment/applications/${applicationId}/link`).send({}).expect(201)).body;
    await anon().put('/api/apply/form').set('x-apply-token', tokenOf(made.url)).send(resume()).expect(200);
    const [link] = await db.select().from(candidateLinks).where(eq(candidateLinks.status, 'active'));
    await designHead.agent.post(`/api/recruitment/links/${link.id}/revoke`).expect(403);
    await hr.agent.post(`/api/recruitment/links/${link.id}/revoke`).expect(200);
    await anon().get('/api/apply/form').set('x-apply-token', tokenOf(made.url)).expect(404);
    expect((await db.select().from(candidateLinks).where(eq(candidateLinks.id, link.id)))[0].draft).toBeNull();

    // A draft left on a link that ran out long ago is dropped.
    const old = (await hr.agent.post(`/api/recruitment/applications/${applicationId}/link`).send({}).expect(201)).body;
    await anon().put('/api/apply/form').set('x-apply-token', tokenOf(old.url)).send(resume()).expect(200);
    await db.update(candidateLinks).set({ expiresAt: new Date(Date.now() - 40 * 86_400_000) }).where(eq(candidateLinks.status, 'active'));
    await anon().get('/api/apply/form').set('x-apply-token', tokenOf(old.url)).expect(404);
    expect(await clearStaleDrafts()).toBe(1);

    await db.update(applications).set({ status: 'rejected', closedAt: new Date(Date.now() - 6 * 366 * 86_400_000) }).where(eq(applications.id, applicationId));
    expect(await purgeExpiredCandidates()).toBe(1);
    expect(await db.select().from(candidateProfiles)).toHaveLength(0);
    expect(await db.select().from(candidateLinks)).toHaveLength(0);
    expect(await db.select().from(candidateFiles)).toHaveLength(0);
    const [c] = await db.select().from(candidates).where(eq(candidates.id, candidateId));
    expect(c.purgedAt).not.toBeNull();
    const detail = (await hr.agent.get(`/api/recruitment/applications/${applicationId}`).expect(200)).body;
    expect(JSON.stringify(detail.events)).not.toContain('نرگس');
  });
});

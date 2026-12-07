import fs from 'fs';
import path from 'path';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { db, pool } from '../server/db/index';
import { candidateFiles, notifications, recruitmentAccessLog } from '../server/db/schema';
import { contactsInText, nameFromFileName, normalizeMobile } from '../shared/candidates';
import { app, createEmployee, resetDatabase, setupAdmin } from './helpers';
import request from 'supertest';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const DESIGN = 'طراحی';
const SALES = 'فروش';

/** A one-page PDF with a text layer, built by hand so the test needs no files. */
function pdfWith(text: string) {
  const content = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b00000000049454e44ae426082', 'hex');

describe('candidate helpers (shared)', () => {
  it('reads Persian digits and country codes as one mobile number', () => {
    expect(normalizeMobile('۰۹۱۲ ۱۲۳ ۴۵۶۷')).toBe('09121234567');
    expect(normalizeMobile('+98 912 123 4567')).toBe('09121234567');
    expect(normalizeMobile('9121234567')).toBe('09121234567');
  });
  it('finds a mobile and e-mail in a resume’s text, and a name in a file name', () => {
    expect(contactsInText('تلفن: ۰۹۳۵-۱۱۱-۲۲۳۳ ایمیل: Sara.K@Example.com')).toEqual({ mobile: '09351112233', email: 'sara.k@example.com' });
    expect(contactsInText('بدون اطلاعات تماس')).toEqual({ mobile: '', email: '' });
    expect(nameFromFileName('Resume_Sara-Karimi.pdf')).toBe('Sara Karimi');
    expect(nameFromFileName('رزومه علی رضایی.docx')).toBe('علی رضایی');
  });
});

describe('«جذب و استخدام»: candidates and their resumes', () => {
  let admin: Agent;
  let hr: Person;
  let expert: Person;
  let designHead: Person;
  let salesHead: Person;
  let ceo: Person;
  let colleague: Person;
  let requestId: string;
  let otherRequestId: string;
  let manualId: string;
  let uploadedIds: string[] = [];

  /** A request of the unit, approved by HR and the CEO, so its post is open. */
  async function openPost(head: Person, department: string) {
    const created = (await head.agent.post('/api/recruitment/requests').send({ department, jobTitle: 'طراح داخلی', headcount: 1, jobNotes: '', reason: 'جایگزینی', proposedGrade: 2 }).expect(201)).body;
    await hr.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve', grade: 2 }).expect(200);
    await ceo.agent.post(`/api/recruitment/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    return created.id as string;
  }

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const manager = (await admin.post('/api/roles').send({ name: 'مدیر جذب', description: '', permissions: ['recruitment.manage'] }).expect(201)).body;
    const viewer = (await admin.post('/api/roles').send({ name: 'کارشناس جذب', description: '', permissions: ['recruitment.view'] }).expect(201)).body;
    hr = await createEmployee(admin, { username: 'cand.hr', department: 'd', role: manager.id });
    expert = await createEmployee(admin, { username: 'cand.expert', department: 'd', role: viewer.id });
    designHead = await createEmployee(admin, { username: 'cand.designhead', department: DESIGN });
    salesHead = await createEmployee(admin, { username: 'cand.saleshead', department: SALES });
    ceo = await createEmployee(admin, { username: 'cand.ceo', department: 'd' });
    colleague = await createEmployee(admin, { username: 'cand.colleague', department: DESIGN });
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designHead.id, about: '' }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: salesHead.id, about: '' }).expect(200);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, expert, designHead, salesHead, ceo, colleague].map((p) => p.id) }).expect(200);
    await hr.agent
      .put('/api/recruitment/settings')
      .send({ deputies: [], hrApproverIds: [hr.id], finalApproverIds: [ceo.id], finalRule: 'any', sources: ['ایمیل', 'جابینجا'] })
      .expect(200);
    requestId = await openPost(designHead, DESIGN);
    otherRequestId = await openPost(salesHead, SALES);
  });
  afterAll(async () => {
    for (const file of await db.select().from(candidateFiles)) fs.rmSync(path.join(config.privateDir, file.storedName), { force: true });
    await pool.end();
  });

  it('keeps the list of resume sources (S-HR-001) in the settings', async () => {
    expect((await hr.agent.get('/api/recruitment/settings').expect(200)).body.settings.sources).toEqual(['ایمیل', 'جابینجا']);
  });

  it('lets only recruitment’s people add a candidate, to an open post, once', async () => {
    const candidate = { fullName: 'سارا کریمی', mobile: '۰۹۱۲ ۱۲۳ ۴۵۶۷', email: 'Sara@Example.com', source: 'ایمیل' };
    await designHead.agent.post(`/api/recruitment/requests/${requestId}/applications`).send(candidate).expect(403);
    await expert.agent.post(`/api/recruitment/requests/${requestId}/applications`).send({ ...candidate, mobile: '123' }).expect(400);
    const added = (await expert.agent.post(`/api/recruitment/requests/${requestId}/applications`).send(candidate).expect(201)).body;
    expect(added.existing).toBe(false);
    expect(added.application).toMatchObject({ stage: 'received', status: 'active', screening: 'pending', source: 'ایمیل', candidate: { fullName: 'سارا کریمی', mobile: '09121234567', email: 'sara@example.com' } });
    manualId = added.application.id;
    await expert.agent.post(`/api/recruitment/requests/${requestId}/applications`).send({ ...candidate, fullName: 'س. کریمی' }).expect(409);
    // The same person for another post keeps one record.
    const again = (await expert.agent.post(`/api/recruitment/requests/${otherRequestId}/applications`).send({ fullName: 'سارا', mobile: '09121234567' }).expect(201)).body;
    expect(again.existing).toBe(true);
    expect(again.application.candidate.id).toBe(added.application.candidate.id);
  });

  it('turns each uploaded resume into a candidate, refuses what is not a resume, and keeps the files private', async () => {
    const res = await expert.agent
      .post(`/api/recruitment/requests/${requestId}/applications/upload`)
      .field('source', 'جابینجا')
      .attach('files', pdfWith('Ali Rezaei - Mobile 0935 111 2233 - ali.rezaei@example.com'), 'Resume_Ali-Rezaei.pdf')
      .attach('files', PNG, 'mina-ahmadi.png')
      .attach('files', Buffer.from('MZ fake program'), 'virus.pdf')
      .attach('files', Buffer.from('<html><script>alert(1)</script></html>'), 'page.jpg')
      .expect(201);
    expect(res.body.added.map((a: { candidate: { fullName: string } }) => a.candidate.fullName)).toEqual(['Ali Rezaei', 'mina ahmadi']);
    expect(res.body.added[0].candidate).toMatchObject({ mobile: '09351112233', email: 'ali.rezaei@example.com' });
    expect(res.body.added[0]).toMatchObject({ source: 'جابینجا', files: 1 });
    expect(res.body.skipped.map((s: { name: string }) => s.name)).toEqual(['virus.pdf', 'page.jpg']);
    uploadedIds = res.body.added.map((a: { id: string }) => a.id);

    const files = await db.select().from(candidateFiles);
    expect(files).toHaveLength(2);
    for (const file of files) {
      expect(fs.existsSync(path.join(config.privateDir, file.storedName))).toBe(true);
      expect(fs.existsSync(path.join(config.uploadDir, file.storedName))).toBe(false);
      await request(app).get(`/uploads/${file.storedName}`).expect(404);
    }
    await designHead.agent.post(`/api/recruitment/requests/${requestId}/applications/upload`).attach('files', PNG, 'x.png').expect(403);
  });

  it('shows a unit its own candidates by name and resume, without their contact details', async () => {
    const forUnit = (await designHead.agent.get(`/api/recruitment/requests/${requestId}/applications`).expect(200)).body;
    expect(forUnit.applications).toHaveLength(3);
    expect(forUnit.applications.every((a: { candidate: { mobile: string; email: string } }) => a.candidate.mobile === '' && a.candidate.email === '')).toBe(true);
    expect(forUnit.can).toMatchObject({ add: false, screen: false, contacts: false });
    const forHr = (await expert.agent.get(`/api/recruitment/requests/${requestId}/applications`).expect(200)).body;
    expect(forHr.can).toMatchObject({ add: true, screen: true, contacts: true });
    await salesHead.agent.get(`/api/recruitment/requests/${requestId}/applications`).expect(404);
    await colleague.agent.get(`/api/recruitment/applications/${manualId}`).expect(404);
    expect((await salesHead.agent.get('/api/recruitment/applications').expect(200)).body.applications.map((a: { request: { id: string } }) => a.request.id)).toEqual([otherRequestId]);
  });

  it('gives a file only to those who may see its candidate, and logs every opening and download', async () => {
    const detail = (await designHead.agent.get(`/api/recruitment/applications/${uploadedIds[0]}`).expect(200)).body;
    expect(detail.files).toHaveLength(1);
    const fileId = detail.files[0].id;
    const download = await designHead.agent.get(`/api/recruitment/files/${fileId}`).expect(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect((await designHead.agent.get(`/api/recruitment/files/${fileId}?view=1`).expect(200)).headers['content-disposition']).toContain('inline');
    await salesHead.agent.get(`/api/recruitment/files/${fileId}`).expect(404);
    await colleague.agent.get(`/api/recruitment/files/${fileId}`).expect(404);

    const log = await db.select().from(recruitmentAccessLog).orderBy(asc(recruitmentAccessLog.id));
    expect(log.map((l) => `${l.action}:${l.actorName}`)).toEqual(['view:همکار cand.designhead', 'download:همکار cand.designhead', 'download:همکار cand.designhead']);
    expect(detail.can.accessLog).toBe(false);
    await expert.agent.get(`/api/recruitment/candidates/${detail.candidate.id}/access-log`).expect(403);
    expect((await hr.agent.get(`/api/recruitment/candidates/${detail.candidate.id}/access-log`).expect(200)).body).toHaveLength(3);
  });

  it('screens a resume with a grade, and a rejection always says why', async () => {
    await designHead.agent.post(`/api/recruitment/applications/${manualId}/screen`).send({ decision: 'accepted', grade: 'A' }).expect(403);
    await expert.agent.post(`/api/recruitment/applications/${uploadedIds[1]}/screen`).send({ decision: 'rejected', grade: 'E' }).expect(400);
    await expert.agent.post(`/api/recruitment/applications/${uploadedIds[1]}/screen`).send({ decision: 'accepted' }).expect(400);
    const rejected = (await expert.agent.post(`/api/recruitment/applications/${uploadedIds[1]}/screen`).send({ decision: 'rejected', grade: 'E', reason: 'سابقهٔ کار مرتبط ندارد' }).expect(200)).body;
    expect(rejected).toMatchObject({ status: 'rejected', screening: 'rejected', resumeGrade: 'E', rejectReason: 'سابقهٔ کار مرتبط ندارد' });
    await expert.agent.post(`/api/recruitment/applications/${manualId}/screen`).send({ decision: 'accepted', grade: 'B' }).expect(200);
    await expert.agent.post(`/api/recruitment/applications/${uploadedIds[0]}/screen`).send({ decision: 'accepted', grade: 'A' }).expect(200);
    // Until the resumes go to the unit, HR can correct a grade.
    expect((await expert.agent.post(`/api/recruitment/applications/${manualId}/screen`).send({ decision: 'accepted', grade: 'A' }).expect(200)).body.resumeGrade).toBe('A');
  });

  it('sends the accepted resumes to the unit’s head, who approves or turns each down', async () => {
    const sent = (await expert.agent.post(`/api/recruitment/requests/${requestId}/send`).expect(200)).body;
    expect(sent.sent).toBe(2);
    await expert.agent.post(`/api/recruitment/requests/${requestId}/send`).expect(409);
    await expert.agent.post(`/api/recruitment/applications/${manualId}/screen`).send({ decision: 'accepted', grade: 'C' }).expect(409);
    const told = await db.select().from(notifications).where(and(eq(notifications.userId, designHead.id), eq(notifications.type, 'recruitment')));
    expect(told.some((n) => n.title.includes('رزومه منتظر نظر شما'))).toBe(true);
    expect((await designHead.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBe(2);

    await salesHead.agent.post(`/api/recruitment/applications/${manualId}/review`).send({ decision: 'approve' }).expect(404);
    await designHead.agent.post(`/api/recruitment/applications/${manualId}/review`).send({ decision: 'reject' }).expect(400);
    const approved = (await designHead.agent.post(`/api/recruitment/applications/${manualId}/review`).send({ decision: 'approve', comment: 'دعوت شود' }).expect(200)).body;
    expect(approved).toMatchObject({ managerReview: 'approved', stage: 'sent_to_manager', status: 'active' });
    const turnedDown = (await designHead.agent.post(`/api/recruitment/applications/${uploadedIds[0]}/review`).send({ decision: 'reject', comment: 'سابقهٔ طراحی ندارد' }).expect(200)).body;
    expect(turnedDown).toMatchObject({ managerReview: 'rejected', status: 'rejected', rejectReason: 'سابقهٔ طراحی ندارد' });
    expect((await designHead.agent.get('/api/recruitment/summary').expect(200)).body.waiting).toBe(0);
    const toSender = await db.select().from(notifications).where(and(eq(notifications.userId, expert.id), eq(notifications.type, 'recruitment')));
    expect(toSender).toHaveLength(2);
  });

  it('moves an approved candidate through contact and interviews, and records withdrawal and the waiting list', async () => {
    await expert.agent.post(`/api/recruitment/applications/${uploadedIds[0]}/stage`).send({ stage: 'contacted' }).expect(409);
    await expert.agent.post(`/api/recruitment/applications/${manualId}/stage`).send({ stage: 'decision' }).expect(400);
    await designHead.agent.post(`/api/recruitment/applications/${manualId}/stage`).send({ stage: 'contacted' }).expect(403);
    expect((await expert.agent.post(`/api/recruitment/applications/${manualId}/stage`).send({ stage: 'contacted' }).expect(200)).body.stage).toBe('contacted');
    await expert.agent.post(`/api/recruitment/applications/${manualId}/status`).send({ status: 'withdrawn' }).expect(400);
    expect((await expert.agent.post(`/api/recruitment/applications/${manualId}/status`).send({ status: 'waitlist', comment: 'تا پایان ماه' }).expect(200)).body.status).toBe('waitlist');
    expect((await expert.agent.post(`/api/recruitment/applications/${manualId}/status`).send({ status: 'active' }).expect(200)).body).toMatchObject({ status: 'active', stage: 'contacted' });

    const detail = (await hr.agent.get(`/api/recruitment/applications/${manualId}`).expect(200)).body;
    expect(detail.events.map((e: { action: string }) => e.action)).toEqual(['added', 'screened', 'screened', 'sent', 'manager_approved', 'stage', 'waitlisted', 'reactivated']);
    expect(detail.others).toHaveLength(1);
    expect(detail.can).toMatchObject({ edit: true, stage: true, accessLog: true });
  });

  it('lets HR correct a candidate’s name and contacts, and add or remove a file', async () => {
    const detail = (await expert.agent.get(`/api/recruitment/applications/${manualId}`).expect(200)).body;
    await designHead.agent.put(`/api/recruitment/candidates/${detail.candidate.id}`).send({ fullName: 'x y' }).expect(403);
    const edited = (await expert.agent.put(`/api/recruitment/candidates/${detail.candidate.id}`).send({ fullName: 'سارا کریمی‌نژاد', mobile: '09121234567', email: '' }).expect(200)).body;
    expect(edited.fullName).toBe('سارا کریمی‌نژاد');
    const added = (await expert.agent.post(`/api/recruitment/candidates/${detail.candidate.id}/files`).field('kind', 'photo').attach('files', PNG, 'photo.png').expect(201)).body;
    expect(added[0]).toMatchObject({ kind: 'photo', mimeType: 'image/png' });
    await expert.agent.post(`/api/recruitment/candidates/${detail.candidate.id}/files`).attach('files', Buffer.from('<svg/>'), 'x.png').expect(400);
    const [stored] = await db.select().from(candidateFiles).where(eq(candidateFiles.id, added[0].id));
    await expert.agent.delete(`/api/recruitment/files/${added[0].id}`).expect(204);
    expect(fs.existsSync(path.join(config.privateDir, stored.storedName))).toBe(false);
  });
});

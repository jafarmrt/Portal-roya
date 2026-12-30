import { chromium, expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzip } from '../server/spreadsheet';

// The Jobinja extension as HR uses it: fetched from the portal, loaded in Chrome, and pressed on the page of an ad.
// Jobinja itself is a stand-in with the structure its panel is known to have (see public/jobinja-extension/read.js):
// two pages of applicants, a box that fills a moment after the row is pressed, files on another address.

const PDF = '%PDF-1.4\n%%EOF\n';
const PEOPLE = [
  { id: '901', name: 'نگار صادقی', mobile: '۰۹۱۲۰۰۰۰۹۰۱', email: 'negar@example.com', file: true },
  { id: '902', name: 'امید راد', mobile: '۰۹۱۲۰۰۰۰۹۰۲', email: 'omid@example.com', file: false },
  { id: '903', name: 'پویا نیک', mobile: '۰۹۱۲۰۰۰۰۹۰۳', email: 'pouya@example.com', file: true },
];
const FA = ['۰', '۱', '۲', '۳'];

const panelPage = (page: number) => {
  const list = page === 1 ? PEOPLE.slice(0, 2) : PEOPLE.slice(2);
  return `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>متقاضیان</title>
  <p>${page === 1 ? '۱ - ۲' : '۳ - ۳'} از ${FA[PEOPLE.length]} متقاضی</p>
  <table>${list.map((p) => `<tr data-candidate-box-url="/roya/applicants/${p.id}"><td><a name="title" href="#">${p.name}<br>طراح</a></td></tr>`).join('')}</table>
  <div class="modal"><div class="modal-content"></div></div>
  <script>
    const people = ${JSON.stringify(PEOPLE)};
    window.danger = 0;
    document.querySelectorAll('tr').forEach((row) => row.querySelector('a').addEventListener('click', (e) => {
      e.preventDefault();
      const id = row.dataset.candidateBoxUrl.split('/').pop(), p = people.find((x) => x.id === id), box = document.querySelector('.modal-content');
      box.dataset.endpoint = row.dataset.candidateBoxUrl; box.innerHTML = '';
      setTimeout(() => { box.innerHTML = '<div class="modal-header"><button type="button" class="close" data-dismiss="modal">×</button></div>'
        + '<div class="candidate-box-cv"><span>' + p.name + '</span><span>' + p.mobile + '</span><span>' + p.email + '</span>'
        + '<label>جنسیت:</label><div>زن</div><label>سابقه کار:</label><div>سه سال</div>'
        + (p.file ? '<a href="https://files.jobinjacdn.com/' + id + '.pdf">دانلود رزومه</a>' : '') + '</div>'
        + '<div class="candidate-box-side"><button onclick="danger++">رد متقاضی</button></div>';
        box.querySelector('.close').onclick = () => { box.innerHTML = ''; }; }, 150);
    }));
  </script></html>`;
};

test.describe('Jobinja extension', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });
  let jobinja: Server;
  let dir: string;

  test.beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'jobinja-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=jobinja', '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`], { stdio: 'ignore' });
    jobinja = createServer({ key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) }, (req, res) => {
      const url = new URL(req.url!, `https://${req.headers.host}`);
      if (url.hostname === 'files.jobinjacdn.com') return void res.setHeader('Content-Type', 'application/pdf').end(PDF);
      res.setHeader('Content-Type', 'text/html; charset=utf-8').end(panelPage(Number(url.searchParams.get('page') ?? 1)));
    });
    await new Promise<void>((resolve) => jobinja.listen(0, '127.0.0.1', resolve));
  });
  test.afterAll(async () => {
    jobinja?.closeAllConnections();
    jobinja?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  test('sends the new applicants of every page to the chosen request, once', async ({ page }) => {
    test.setTimeout(90_000);
    const api = page.request;
    const me = (await (await api.get('/api/auth/me')).json()) as { user: { id: string } };
    await api.put('/api/recruitment/settings', { data: { deputies: [], hrApproverIds: [me.user.id], finalApproverIds: [me.user.id], finalRule: 'any', publicUrl: '', linkDays: 3 } });
    expect((await api.put('/api/settings/features/jobinjaImport', { data: { state: 'preview' } })).ok()).toBe(true);
    const request = await (await api.post('/api/recruitment/requests', { data: { department: 'فروش', jobTitle: 'طراح (آزمون جابینجا)', headcount: 1, jobNotes: '', reason: 'آزمون', proposedGrade: 1 } })).json();
    for (let i = 0; i < 3; i++) {
      if ((await (await api.get(`/api/recruitment/requests/${request.id}`)).json()).status === 'approved') break;
      await api.post(`/api/recruitment/requests/${request.id}/decision`, { data: { decision: 'approve', grade: 1 } });
    }

    // HR fetches the extension from the request's candidates.
    await page.goto(`/#recruitment/${request.id}`);
    await page.getByRole('button', { name: 'از جابینجا' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'گرفتن افزونه' }).click();
    for (const [name, text] of unzip(readFileSync(await (await download).path()), () => true)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    }

    const { port } = jobinja.address() as AddressInfo;
    const extension = path.join(dir, 'roya-jobinja');
    const browser = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
      channel: 'chromium',
      ignoreHTTPSErrors: true,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        `--host-resolver-rules=MAP *.jobinja.ir 127.0.0.1:${port},MAP *.jobinjacdn.com 127.0.0.1:${port}`,
        '--ignore-certificate-errors',
        '--no-proxy-server',
      ],
    });
    try {
      const tab = await browser.newPage();
      const ad = 'https://panel.jobinja.ir/roya/posts/tMEO';
      await tab.goto(ad);
      const box = tab.getByRole('region', { name: 'ارسال به پرتال رویا' });
      // Not signed in to the portal in this browser yet.
      await expect(box.getByRole('alert')).toContainText('وارد پرتال شوید');
      await browser.addCookies((await api.storageState()).cookies);
      await box.getByRole('button', { name: 'دوباره' }).click();

      await expect(box).toContainText('۲ متقاضی در این صفحه؛ ۲ نفر');
      const send = box.getByRole('button', { name: /^ارسال/ });
      await expect(send).toBeDisabled();
      await box.getByLabel('درخواست نیرو در پرتال').selectOption(request.id);
      await box.getByLabel('صفحه‌های بعد را هم بفرست').check();
      if (process.env.JOBINJA_SHOTS) await tab.screenshot({ path: `${process.env.JOBINJA_SHOTS}/panel.png` });
      await send.click();
      await expect(box).toContainText('۳ رزومه به پرتال رفت', { timeout: 30_000 });
      expect(tab.url()).toContain('page=2');
      expect(await tab.evaluate('window.danger')).toBe(0);

      // Back on the ad: nothing is new, and the request is remembered.
      await tab.goto(ad);
      await expect(box.getByRole('button', { name: 'همه فرستاده شده‌اند' })).toBeDisabled();
      await expect(box.getByLabel('درخواست نیرو در پرتال')).toHaveValue(request.id);
    } finally {
      await browser.close();
    }

    const { applications } = (await (await api.get(`/api/recruitment/requests/${request.id}/applications`)).json()) as {
      applications: { id: string; source: string; files: number; candidate: { fullName: string; mobile: string; email: string } }[];
    };
    const found = applications.map((a) => [a.candidate.fullName, a.candidate.mobile, a.candidate.email, a.files, a.source]).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    expect(found).toEqual([
      ['نگار صادقی', '09120000901', 'negar@example.com', 1, 'جابینجا'],
      ['امید راد', '09120000902', 'omid@example.com', 0, 'جابینجا'],
      ['پویا نیک', '09120000903', 'pouya@example.com', 1, 'جابینجا'],
    ]);
    // Without a file, what the profile says is kept, and nothing the portal should not hold.
    const omid = await (await api.get(`/api/recruitment/applications/${applications.find((a) => a.files === 0)!.id}`)).json();
    const note = omid.events.find((e: { action: string }) => e.action === 'note').comment as string;
    expect(note).toContain('سابقه کار: سه سال');
    expect(note).not.toContain('جنسیت');
  });
});

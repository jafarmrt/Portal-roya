import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { toJalali } from '../shared/jalali';

test.use({ storageState: 'e2e/.auth/admin.json' });

/** A page of minutes.pdf is one of text in a font the file leaves out, and one a black-and-white fax scan. */
const minutes = readFileSync('e2e/fixtures/minutes.pdf');

async function meetingWith(page: Page, title: string, files: { name: string; body: Buffer }[]) {
  const uploaded = [];
  for (const f of files) {
    const res = await page.request.post('/api/meetings/files', { multipart: { file: { name: f.name, mimeType: 'application/pdf', buffer: f.body } } });
    expect(res.ok()).toBe(true);
    uploaded.push(await res.json());
  }
  const created = await page.request.post('/api/meetings', { data: { kind: 'internal', title, date: toJalali(new Date()), people: [], items: [], files: uploaded } });
  expect(created.ok()).toBe(true);
  await page.goto(`/#meetings/${((await created.json()) as { id: string }).id}`);
}

/** The share of a drawn page that is dark; 0 while nothing is drawn. */
const ink = (page: Page, number: number) =>
  page.evaluate((n) => {
    const canvas = document.querySelector<HTMLCanvasElement>(`[data-page="${n}"] canvas`);
    if (!canvas) return 0;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128 && data[i] < 128) dark++;
    return dark / (data.length / 4);
  }, number);

const shape = async (page: Page, number: number) => {
  const box = (await page.locator(`[data-page="${number}"]`).boundingBox())!;
  return box.width / box.height;
};

for (const tag of ['', ' @mobile']) {
  test(`a PDF of the minutes opens inside the portal${tag}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await meetingWith(page, `جلسهٔ پیوست‌دار${tag}`, [{ name: 'اسکن امضاشده.pdf', body: minutes }]);

    const detail = page.getByRole('dialog', { name: /صورت‌جلسهٔ/ });
    await expect(detail.getByRole('link', { name: 'دانلود اسکن امضاشده.pdf' })).toBeVisible();
    await detail.getByRole('button', { name: 'نمایش اسکن امضاشده.pdf' }).click();
    const viewer = page.getByRole('dialog', { name: 'اسکن امضاشده.pdf' });
    await expect(viewer).toContainText('صفحهٔ ۱ از ۲');
    await expect.poll(() => ink(page, 1)).toBeGreaterThan(0.002);

    // The first page fits the window; zooming makes it wider.
    const first = viewer.locator('[data-page="1"]');
    const before = (await first.boundingBox())!.width;
    expect(before).toBeLessThanOrEqual(page.viewportSize()!.width);
    await viewer.getByRole('button', { name: 'بزرگ‌تر' }).click();
    await expect(viewer).toContainText('۱۲۵٪');
    expect((await first.boundingBox())!.width).toBeGreaterThan(before * 1.2);
    await viewer.getByRole('button', { name: 'اندازهٔ عادی' }).click();

    // The scan is lying; turned, it stands.
    await viewer.locator('[data-page="2"]').scrollIntoViewIfNeeded();
    await expect.poll(() => ink(page, 2)).toBeGreaterThan(0.01);
    expect(await ink(page, 2)).toBeLessThan(0.5);
    await expect.poll(() => shape(page, 2)).toBeGreaterThan(1);
    await viewer.getByRole('button', { name: 'چرخاندن' }).click();
    await expect.poll(() => shape(page, 2)).toBeLessThan(1);

    const download = page.waitForEvent('download');
    await viewer.getByRole('link', { name: 'دانلود' }).click();
    expect((await download).suggestedFilename()).toBe('اسکن امضاشده.pdf');

    // Escape closes the file only, not the minutes under it.
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(detail).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('a broken PDF says so and can still be downloaded', async ({ page }) => {
  await meetingWith(page, 'جلسهٔ فایل خراب', [{ name: 'خراب.pdf', body: Buffer.from('%PDF-1.4 broken') }]);
  await page.getByRole('button', { name: 'نمایش خراب.pdf' }).click();
  const viewer = page.getByRole('dialog', { name: 'خراب.pdf' });
  await expect(viewer.getByRole('alert')).toContainText('این فایل خراب است');
  await expect(viewer.getByRole('link', { name: 'دانلود' })).toBeVisible();
});

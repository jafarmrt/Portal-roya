import { expect, test } from '@playwright/test';

// «تارگت فروش» before Rahkaran's views are there: the administrator tries it in preview with made-up figures that
// say so, and colleagues see nothing of it.
test.use({ storageState: 'e2e/.auth/admin.json' });
test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL, storageState: 'e2e/.auth/admin.json' });
  expect((await admin.put('/api/settings/features/salesTarget', { data: { state: 'preview' } })).ok()).toBe(true);
  await admin.dispose();
});

test('the administrator sees the year, the units and their people, marked as made up', async ({ page }) => {
  await page.goto('/#sales');
  await expect(page.getByRole('heading', { name: 'تارگت فروش', level: 1 })).toBeVisible();
  await expect(page.getByText('نمونه', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'مسیر سال' }).getByRole('meter')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'تارگت من' })).toContainText('فقط شما و مدیرانتان');

  // A month says its numbers when it is pointed at, and the table holds them all.
  await page.getByRole('region', { name: 'مسیر سال' }).getByRole('button', { name: /^مهر: فروش/ }).hover();
  await expect(page.getByRole('region', { name: 'مسیر سال' }).getByRole('status')).toContainText('مهر');
  // Both targets are told by name; the bars are of one at a time.
  await expect(page.getByRole('region', { name: 'مسیر سال' })).toContainText('از تارگت ریالی');
  await page.getByRole('region', { name: 'مسیر سال' }).getByRole('button', { name: 'عددی' }).click();
  await expect(page.getByRole('region', { name: 'مسیر سال' }).getByRole('button', { name: /^مهر: فروش .* عدد، تارگت/ })).toBeVisible();
  await page.getByText('عدد هر ماه').click();
  await expect(page.getByRole('columnheader', { name: 'تارگت عددی' })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(13);

  await page.getByRole('region', { name: /واحدهای فروش در/ }).getByRole('button', { name: /واحد نمونهٔ یک/ }).click();
  await expect(page).toHaveURL(/#sales\/sample-1$/);
  await expect(page.getByRole('region', { name: 'همکاران این واحد' })).toContainText('مدیر سیستم');
  await page.getByRole('button', { name: 'همهٔ واحدها' }).click();
  await expect(page).toHaveURL(/#sales$/);
});

test('its settings say what is missing and open the page with made-up figures', async ({ page }) => {
  await page.goto('/#admin/sales');
  await expect(page.getByText('RAHKARAN_SALES_VIEWS')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'مدیر هر واحد فروش' })).toBeVisible();
  await page.getByRole('button', { name: 'دیدن با عددهای نمونه' }).click();
  await expect(page).toHaveURL(/#sales$/);
});

test.describe('a colleague', () => {
  test.use({ storageState: 'e2e/.auth/employee.json' });
  test('sees nothing of it', async ({ page, request }) => {
    expect(await (await request.get('/api/sales/summary')).json()).toEqual({ hidden: true, reason: 'none' });
    await page.goto('/#sales');
    await expect(page.getByRole('heading', { name: 'تارگت فروش' })).toHaveCount(0);
  });
});

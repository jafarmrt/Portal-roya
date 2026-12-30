import { expect, test } from '@playwright/test';

// «پیگیری مشتریان» before the CRM is connected: the administrator tries it in preview with made-up records.
test.use({ storageState: 'e2e/.auth/admin.json' });
test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL, storageState: 'e2e/.auth/admin.json' });
  expect((await admin.put('/api/settings/features/crmFollowUps', { data: { state: 'preview' } })).ok()).toBe(true);
  await admin.dispose();
});

test('the administrator sees made-up follow-ups by when they are due, and the numbers of others', async ({ page }) => {
  await page.goto('/#followups');
  await expect(page.getByRole('heading', { name: 'پیگیری مشتریان', level: 1 })).toBeVisible();
  await expect(page.getByText('نمونه', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'عقب‌افتاده' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'امروز' }).getByRole('listitem').first()).toContainText('ساعت ۱۰:۳۰');
  await expect(page.getByRole('region', { name: 'همکاران من' })).toContainText('عقب‌افتاده ۵');
});

test('its settings say what is missing and keep the choice of what is read', async ({ page }) => {
  await page.goto('/#admin/crm');
  await expect(page.getByText('deploy/CRM.md')).toBeVisible();
  await expect(page.getByText('کاربرهای CRM پس از تنظیم اتصال و اولین خواندن اینجا می‌آیند.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'تماس‌ها' }).check();
  // Fields can only be chosen from the CRM's own list.
  await expect(page.getByRole('button', { name: 'پیشنهاد پرتال' })).toBeDisabled();
  await expect(page.getByLabel('موضوع')).toBeDisabled();
  await page.getByRole('checkbox', { name: 'تماس‌ها' }).uncheck();
  await page.getByRole('button', { name: 'دیدن با ردیف‌های نمونه' }).click();
  await expect(page).toHaveURL(/#followups$/);
});

test.describe('a colleague', () => {
  test.use({ storageState: 'e2e/.auth/employee.json' });
  test('sees nothing of it', async ({ page, request }) => {
    expect(await (await request.get('/api/crm/summary')).json()).toEqual({ hidden: true, reason: 'none' });
    await page.goto('/#followups');
    await expect(page.getByRole('heading', { name: 'پیگیری مشتریان' })).toHaveCount(0);
  });
});

import { expect, test } from '@playwright/test';

// «مثل همکار عادی ببین»: an administrator always sees the parts in preview, so this shows them the portal their
// colleagues have, and brings them back. The choice belongs to one browser, so other tests' admins keep theirs.
test.use({ storageState: 'e2e/.auth/admin.json' });

test('the administrator sees the portal as a colleague and comes back', async ({ page }) => {
  await page.goto('/#admin/features');
  await page.getByRole('main').getByRole('button', { name: 'مثل همکار عادی ببین' }).click();

  const bar = page.getByRole('status').filter({ hasText: 'مثل یک همکار عادی' });
  await expect(bar).toBeVisible();
  await expect(page).toHaveURL(/#dashboard$/);
  await page.getByRole('button', { name: 'منوی حساب کاربری' }).click();
  await expect(page.getByText('سطح دسترسی در پرتال: همکار')).toBeVisible();
  await expect(page.getByRole('button', { name: 'مرکز تنظیمات' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await bar.getByRole('button', { name: 'بازگشت به دید ادمین' }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole('button', { name: 'منوی حساب کاربری' }).click();
  await expect(page.getByRole('button', { name: 'مرکز تنظیمات' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'مثل همکار عادی ببین' })).toBeVisible();
});

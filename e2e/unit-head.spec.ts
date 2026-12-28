import { expect, test } from '@playwright/test';
import { chooseHead } from './unitHead';

// A unit's head is chosen in «نقش‌ها» alone; every other page shows who it is and leads there.
test.use({ storageState: 'e2e/.auth/admin.json' });

test('the colleague’s file leads to «نقش‌ها», where they are made the head of their unit', async ({ page }) => {
  await page.goto('/#people');
  await page.getByRole('listitem').filter({ hasText: 'سارا احمدی' }).getByRole('button', { name: 'ویرایش' }).click();
  const file = page.getByRole('dialog');
  await expect(file.getByText('مدیر واحد:')).toBeVisible();
  await file.getByRole('button', { name: 'تعیین در «نقش‌ها»' }).click();
  await chooseHead(page, 'فروش', 'سارا احمدی');

  await page.goto('/#colleagues');
  const card = page.locator('[role="button"]', { hasText: 'سارا احمدی' }).first();
  await expect(card).toContainText('مسئول واحد');
});

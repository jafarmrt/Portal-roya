import { expect, test } from '@playwright/test';

// «سازمان و نقش‌ها» in the settings: a role given in a couple of clicks, a unit with its head, and an
// announcement addressed to a role instead of names.
test.use({ storageState: 'e2e/.auth/admin.json' });
test.describe.configure({ mode: 'serial' });

test('gives a new role to a colleague, who then is its holder', async ({ page }) => {
  await page.goto('/#admin/org');
  await page.getByLabel('نقش کاری تازه').fill('کارشناس صادرات');
  await page.getByLabel('نقش کاری تازه').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'کارشناس صادرات' });
  await dialog.getByLabel('همکار برای نقش کارشناس صادرات').click();
  await page.getByRole('option', { name: /سارا احمدی/ }).click();
  await dialog.getByRole('button', { name: 'دادن نقش' }).click();
  await expect(dialog.getByLabel('دارندگان نقش').getByText('سارا احمدی')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^کارشناس صادرات سارا احمدی/ })).toBeVisible();
});

test('puts a unit under a deputyship', async ({ page }) => {
  await page.goto('/#admin/units');
  await page.getByRole('button', { name: 'واحد تازه' }).click();
  const made = page.getByRole('dialog', { name: 'واحد تازه' });
  await made.getByLabel('نام').fill('معاونت آزمون نقش‌ها');
  await made.getByRole('button', { name: 'معاونت', exact: true }).click();
  await made.getByRole('button', { name: 'افزودن' }).click();
  // Its deputy is chosen in «نقش‌ها».
  await page.getByRole('button', { name: 'تعیین معاون معاونت آزمون نقش‌ها در «نقش‌ها»' }).click();
  await expect(page.getByRole('dialog', { name: 'معاون' }).getByRole('heading', { name: 'دارندهٔ این نقش در معاونت آزمون نقش‌ها' })).toBeVisible();
  await page.goto('/#admin/units');
  await page.getByRole('button', { name: 'ویرایش معاونت آزمون نقش‌ها' }).click();
  const unit = page.getByRole('dialog', { name: 'معاونت آزمون نقش‌ها' });
  page.on('dialog', (d) => void d.accept());
  await unit.getByRole('button', { name: 'حذف' }).click();
  await expect(page.getByRole('button', { name: 'ویرایش معاونت آزمون نقش‌ها' })).toHaveCount(0);
});

test('an announcement for a role counts its holders', async ({ page }) => {
  await page.goto('/#news');
  await page.getByRole('button', { name: /انتشار|خبر جدید|اطلاعیهٔ جدید/ }).first().click();
  const form = page.getByRole('dialog');
  await form.getByRole('button', { name: 'گروه یا افراد مشخص' }).click();
  await form.getByRole('button', { name: 'کارشناس صادرات' }).click();
  await expect(form.getByText('۱ نفر این خبر را می‌بینند.')).toBeVisible();
});

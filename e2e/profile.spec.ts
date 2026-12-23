import { expect, test } from '@playwright/test';

// A colleague's profile is a page of its own: opened from the phone book, closed back to the same list,
// and filled in on the spot. What is not filled in stays out of other people's sight.
test('a colleague fills in their own profile page, and another reads it from the phone book', async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const name = `پروفایل${Date.now() % 100000}`;
  const made = await admin.request.post('/api/employees', { data: { username: `pf.${Date.now()}`, firstName: name, lastName: 'آزمایشی', position: 'طراح', department: 'فروش', role: 'employee', extension: '418' } });
  expect(made.ok()).toBeTruthy();
  const { employee } = (await made.json()) as { employee: { id: string } };

  const reader = await (await browser.newContext({ storageState: 'e2e/.auth/employee.json' })).newPage();
  await reader.goto('/#colleagues');
  await reader.getByPlaceholder(/جستجوی سریع بر اساس/).fill(name);
  await reader.locator('[role="button"]', { hasText: name }).click();
  const seen = reader.getByRole('article', { name: `پروفایل ${name} آزمایشی` });
  await expect(seen.getByRole('button', { name: /داخلی ۴۱۸/ })).toBeVisible();
  await expect(seen.getByRole('region', { name: 'مهارت‌ها' })).toHaveCount(0);
  await expect(seen.getByRole('region', { name: 'مسیر کاری' })).toHaveCount(0);
  await expect(seen.getByRole('button', { name: 'ویرایش پروفایل' })).toHaveCount(0);

  // The administrator adds a job and corrects it.
  const editor = await admin.newPage();
  await editor.goto(`/#colleagues/${employee.id}`);
  const career = editor.getByRole('region', { name: 'مسیر کاری' });
  await career.getByRole('button', { name: 'افزودن سابقه' }).click();
  await career.getByLabel('سمت').fill('طراح داخلی');
  await career.getByLabel('شرکت یا سازمان').fill('استودیو نقش');
  await career.getByLabel('سال شروع').fill('1394');
  // A failed save keeps the form and what is written in it.
  await editor.route('**/experiences', (route) => route.fulfill({ status: 500, json: { error: 'خطای آزمایشی' } }), { times: 1 });
  await career.getByRole('button', { name: 'ذخیره' }).click();
  await expect(editor.getByText('خطای آزمایشی')).toBeVisible();
  await expect(career.getByLabel('شرکت یا سازمان')).toHaveValue('استودیو نقش');
  await career.getByRole('button', { name: 'ذخیره' }).click();
  await expect(career.getByText('از ۱۳۹۴ تاکنون')).toBeVisible();
  await career.getByRole('button', { name: 'ویرایش سابقهٔ استودیو نقش' }).click();
  await career.getByLabel('سال پایان').fill('1397');
  await career.getByRole('button', { name: 'ذخیره' }).click();
  await expect(career.getByText('۱۳۹۴ تا ۱۳۹۷')).toBeVisible();

  const skills = editor.getByRole('region', { name: 'مهارت‌ها' });
  await skills.getByRole('button', { name: 'افزودن مهارت' }).click();
  await skills.getByLabel('عنوان مهارت').fill('متره');
  await skills.getByRole('button', { name: 'ثبت' }).click();
  // Deleting asks first.
  editor.once('dialog', (d) => void d.dismiss());
  await skills.getByRole('button', { name: 'حذف مهارت متره' }).click();
  await expect(skills.getByText('متره')).toBeVisible();

  // The reader confirms the skill, and goes back to the list with the search still there.
  await reader.reload();
  await expect(seen.getByText('طراح داخلی، استودیو نقش')).toBeVisible();
  const confirm = seen.getByRole('button', { name: /تأیید مهارت متره/ });
  await confirm.click();
  await expect(confirm).toHaveAttribute('aria-pressed', 'true');
  await seen.getByRole('button', { name: 'دفتر تلفن' }).click();
  await reader.getByPlaceholder(/جستجوی سریع بر اساس/).fill(name);
  await reader.locator('[role="button"]', { hasText: name }).click();
  await expect(seen).toBeVisible();
  await reader.goBack();
  await expect(reader.getByPlaceholder(/جستجوی سریع بر اساس/)).toHaveValue(name);
  await admin.close();
});

import { expect, test, type Browser } from '@playwright/test';

// «میز فروش»: the price list, the catalogue and the terms of sale come from «اسناد و فرم‌ها» in their latest
// version, beside the forms and the apps. The four sales lines share the desk; a shelf may be of one of them.

async function seller(browser: Browser, username: string, roleId: string) {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const added = await admin.request.post('/api/employees', {
    data: { username, firstName: 'بهار', lastName: 'میزبان', position: 'کارشناس فروش', department: 'فناوری اطلاعات', role: 'employee' },
  });
  expect(added.ok(), await added.text()).toBe(true);
  const { temporaryPassword, employee } = await added.json();
  expect((await admin.request.post('/api/org/assignments', { data: { personIds: [employee.id], roleId, isPrimary: true } })).ok()).toBe(true);
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.request.post('/api/auth/login', { data: { username, password: temporaryPassword } });
  await context.request.post('/api/auth/change-password', { data: { currentPassword: temporaryPassword, newPassword: `${username}-Pass-123` } });
  return { id: employee.id as string, admin, context };
}

test('a salesperson finds the price list at their desk, and a new shelf reaches one sales line only', async ({ browser }) => {
  const { id, admin, context } = await seller(browser, 'desk.project', 'sales-project');
  const page = await context.newPage();
  await page.goto('/#dashboard');
  await expect(page.getByRole('region', { name: 'خبرهای سازمان' })).toBeVisible();
  // Nothing on the shelves yet: the salesperson is not shown empty ones.
  await expect(page.getByRole('region', { name: 'ابزار فروش' })).toHaveCount(0);

  // Whoever keeps the documents sees the empty shelf and fills it from there.
  const office = await admin.newPage();
  await office.goto('/#desk/sales');
  const empty = office.getByRole('region', { name: 'لیست قیمت' });
  await expect(empty).toContainText('هنوز سندی در این قفسه نیست');
  await empty.getByRole('button', { name: 'افزودن سند به لیست قیمت' }).click();
  const form = office.getByRole('dialog', { name: 'افزودن سند یا فرم' });
  await form.locator('input[type="file"]').setInputFiles('e2e/fixtures/minutes.pdf');
  await expect(form.getByText('minutes.pdf')).toBeVisible();
  await form.getByLabel('عنوان *').fill('لیست قیمت دی');
  await form.getByRole('button', { name: 'افزودن به کتابخانه' }).click();
  await expect(form).toHaveCount(0);
  await expect(empty).toContainText('لیست قیمت دی');

  // It reaches the open home page by itself, and its tile opens the shelf.
  const tools = page.getByRole('region', { name: 'ابزار فروش' });
  await tools.getByRole('button', { name: /لیست قیمت/ }).click();
  await expect(page).toHaveURL(/#desk\/sales/);
  const shelf = page.getByRole('region', { name: 'لیست قیمت' });
  await expect(shelf).toContainText('تازه');
  await expect(page.getByRole('region', { name: 'کاتالوگ' })).toHaveCount(0);
  await shelf.getByRole('button', { name: 'دیدن لیست قیمت دی' }).click();
  await expect(page.getByRole('dialog', { name: 'minutes.pdf' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('searchbox', { name: 'جستجو در سندهای میز' }).fill('هیچ');
  await expect(page.getByText('سندی با این نام در این میز نیست.')).toBeVisible();

  // A shelf for one sales line, made in the settings of the desks.
  await office.goto('/#work/desks');
  const desks = office.getByRole('dialog', { name: 'میزهای نقش در منو' });
  await desks.getByRole('button', { name: /^فقط فروشندهٔ پروژه‌ای/ }).click();
  await desks.getByLabel('قفسهٔ تازه برای اسناد').fill('مشخصات فنی');
  await desks.getByRole('button', { name: 'افزودن', exact: true }).click();
  await desks.getByRole('button', { name: 'ذخیره' }).click();
  await expect(desks).toHaveCount(0);
  const { deskExtras, desks: all } = await (await context.request.get('/api/settings')).json();
  expect(deskExtras['sales-project']).toEqual(['docs:نمونه پروژه‌ها', 'docs:مشخصات فنی']);
  expect(all.sales).not.toContain('docs:مشخصات فنی');

  await office.close();
  await admin.request.delete(`/api/employees/${id}`);
  await context.close();
  await admin.close();
});

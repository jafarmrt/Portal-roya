import { expect, test } from '@playwright/test';

// The cards of «تارگت فروش» and «پیگیری مشتریان» on the home page of a salesperson. The rows are made up, so it
// takes an administrator to see them; this one is the test's own.
test('the home page of the sales desk carries the target and the follow-ups', async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  for (const key of ['salesTarget', 'crmFollowUps', 'roleHome']) {
    const { features } = await (await admin.request.get('/api/settings')).json();
    if (!features[key]) expect((await admin.request.put(`/api/settings/features/${key}`, { data: { state: 'preview' } })).ok()).toBe(true);
  }
  const added = await admin.request.post('/api/employees', {
    data: { username: 'home.target', firstName: 'هاله', lastName: 'تارگتی', position: 'مدیر فروش', department: 'فناوری اطلاعات', role: 'admin' },
  });
  expect(added.ok(), await added.text()).toBe(true);
  const { temporaryPassword, employee } = await added.json();
  expect((await admin.request.post('/api/org/assignments', { data: { personIds: [employee.id], roleId: 'sales-project', isPrimary: true } })).ok()).toBe(true);

  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.request.post('/api/auth/login', { data: { username: 'home.target', password: temporaryPassword } });
  await context.request.post('/api/auth/change-password', { data: { currentPassword: temporaryPassword, newPassword: 'home.target-Pass-123' } });
  const page = await context.newPage();
  await page.goto('/#dashboard');

  const card = (name: string) => page.getByRole('region', { name, exact: true });
  await expect(card('تارگت من')).toContainText('فقط شما و مدیرانتان');
  await expect(card('پیگیری مشتریان')).toContainText('همکاران من');
  const more = page.getByRole('button', { name: /کارت‌های بیشتر/ });
  if (await more.isVisible()) await more.click();
  await expect(card('مسیر سال')).toContainText('نمونه');
  for (const name of ['تارگت من', 'پیگیری مشتریان', 'مسیر سال']) expect((await card(name).boundingBox())!.width).toBeGreaterThan(250);

  await card('تارگت من').getByRole('button', { name: 'جزئیات' }).click();
  await expect(page).toHaveURL(/#sales$/);
  await admin.close();
  await context.close();
});

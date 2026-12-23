import { expect, test } from '@playwright/test';

// «اداری و منابع انسانی» 2-ج: an approver away on leave names a substitute from the inbox; the substitute
// is shown on the bar and in the settings, and the delegation is cancelled from either place.
test.use({ storageState: 'e2e/.auth/admin.json' });

test('an approver names a substitute from the inbox and cancels it', async ({ page }) => {
  const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
  const id = me.user.id;
  // All of the settings are saved at once: the plans stay, for hr-insurance.spec.ts may run at the same time.
  const saved = await page.request.put('/api/hr/settings', {
    data: {
      org: { deputies: [], hrManagerIds: [id], financeManagerIds: [id], paymentIds: [id], ceoIds: [id] },
      hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 0, insurancePlans: ['طرح ۱', 'طرح ۲'] },
    },
  });
  expect(saved.ok()).toBe(true);
  // Whatever an earlier run left is cleared first.
  const before = (await (await page.request.get('/api/hr/delegations')).json()) as { delegations: { id: string; mine: boolean }[] };
  for (const d of before.delegations.filter((x) => x.mine)) await page.request.delete(`/api/hr/delegations/${d.id}`);

  await page.goto('/#hr/inbox');
  await page.getByRole('button', { name: /در مرخصی هستید؟ جانشین بگذارید/ }).click();
  const dialog = page.getByRole('dialog', { name: 'جانشین من در مرخصی' });
  await dialog.getByRole('combobox', { name: 'جانشین' }).click();
  await page.getByRole('option', { name: /سارا احمدی/ }).click();
  await dialog.getByRole('button', { name: 'ثبت جانشین' }).click();
  await expect(dialog).toBeHidden();
  const bar = page.getByText(/جانشین شما:/);
  await expect(bar).toContainText('سارا احمدی');

  await page.goto('/#admin/substitutes');
  const card = page.locator('section', { hasText: 'جانشین‌ها' }).filter({ hasText: 'به جانشینی از' });
  await expect(card.getByText(/سارا احمدی/).first()).toBeVisible();
  await card.getByRole('button', { name: 'لغو' }).first().click();
  await expect(page.getByText('الان کسی جانشین ندارد.')).toBeVisible();
});

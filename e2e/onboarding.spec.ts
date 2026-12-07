import { expect, test } from '@playwright/test';

// «جذب و استخدام» 3: HR makes an onboarding plan, sends it (as the CEO here, so it starts at once), marks
// an item done, and the colleague (the same account here) confirms it from the dashboard card.
test.describe('onboarding plan', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('from the plan to the colleague’s confirmation', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
    await page.request.put('/api/recruitment/settings', {
      data: { deputies: [], hrApproverIds: [me.user.id], finalApproverIds: [me.user.id], finalRule: 'any', itPersonId: me.user.id },
    });
    const today = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tehran' })
      .formatToParts(new Date())
      .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
    const start = `${today.year.replace(/\D/g, '')}/${today.month}/${today.day}`;
    const made = await (await page.request.post('/api/recruitment/onboarding', { data: { employeeId: me.user.id, startDate: start } })).json();
    expect(made.id).toBeTruthy();

    await page.goto(`/#recruitment/onboarding-${made.id}`);
    const plan = page.getByRole('dialog', { name: /جامعه‌پذیری/ });
    await expect(plan.getByText('پیش‌نویس')).toBeVisible();
    await plan.getByRole('button', { name: 'ارسال برای تأیید' }).click();
    await expect(plan.getByText('در جریان')).toBeVisible();
    await plan.getByRole('button', { name: 'انجام شد' }).first().click();
    await expect(plan.getByText('منتظر تأیید همکار').first()).toBeVisible();

    await page.goto('/#dashboard');
    const card = page.getByRole('region', { name: 'جامعه‌پذیری من' });
    await expect(card.getByText(/منتظر تأیید شماست/)).toBeVisible();
    await card.getByRole('button', { name: /گام/ }).first().click();
    const mine = page.getByRole('dialog', { name: /جامعه‌پذیری/ });
    await mine.getByRole('button', { name: 'تأیید می‌کنم' }).first().click();
    await expect(mine.getByText(/۱ از \S+ آیتم کامل/)).toBeVisible();

    // HR closes it, so the other tests see a clean dashboard.
    await page.request.post(`/api/recruitment/onboarding/${made.id}/cancel`, { data: {} });
  });
});

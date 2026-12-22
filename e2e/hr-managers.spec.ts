import { expect, test } from '@playwright/test';

// «اداری و منابع انسانی»، «ویژهٔ مدیران»: the admin is a deputy and the HR manager here, so a unit training
// they send signs itself at both steps; the form, its chain preview and the finished case are drawn in the page.
test.describe('managers’ forms', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('a unit training from the catalog to the finished case', async ({ page }) => {
    const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
    // All of the settings are saved at once: the plans stay, for hr-insurance.spec.ts may run at the same time.
    const saved = await page.request.put('/api/hr/settings', {
      data: {
        org: { deputies: [{ id: 'e2e-sales', title: 'معاونت فروش', personId: me.user.id, departments: ['فروش'] }], hrManagerIds: [me.user.id], financeManagerIds: [], paymentIds: [], ceoIds: [] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3, insurancePlans: ['طرح ۱', 'طرح ۲'] },
      },
    });
    expect(saved.ok()).toBe(true);

    await page.goto('/#hr');
    await page.getByRole('tab', { name: 'درخواست تازه' }).click();
    await expect(page.getByRole('heading', { name: 'ویژهٔ مدیران' })).toBeVisible();
    for (const name of ['جابه‌جایی همکار', 'تعیین یا تغییر حقوق', 'تسویه‌حساب', 'تحویل کار']) await expect(page.getByRole('button', { name })).toBeVisible();
    await page.getByRole('button', { name: 'آموزش واحدی' }).click();
    const form = page.getByRole('dialog', { name: 'آموزش واحدی' });
    await form.getByLabel('واحد درخواست‌کننده').selectOption('فروش');
    await form.getByLabel('عنوان آموزش درخواستی').fill('مذاکرهٔ فروش');
    await form.getByLabel('تشریح مسئله / علت نیاز به آموزش').fill('افت قراردادهای تازه');
    await expect(form.getByText('با ارسال شما امضا می‌شود').first()).toBeVisible();
    await form.getByRole('button', { name: 'ارسال' }).click();

    const opened = page.getByRole('dialog', { name: /آموزش واحدی فروش/ });
    await expect(opened.getByText('تأیید شد').first()).toBeVisible();
    await expect(opened.getByRole('cell', { name: 'مذاکرهٔ فروش' })).toBeVisible();
    await opened.getByRole('button', { name: 'بستن' }).last().click();

    await page.getByRole('tab', { name: 'درخواست‌های من' }).click();
    await expect(page.getByRole('heading', { name: 'فرم‌های مدیران' })).toBeVisible();

    await page.goto('/#hr/settings');
    await expect(page.getByRole('heading', { name: 'نقش‌های فرم‌های مدیران' })).toBeVisible();
  });
});

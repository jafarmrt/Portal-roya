import { expect, test } from '@playwright/test';

// «اداری و منابع انسانی»، فاز ۲: the admin (here also the HR manager) enrols in the supplementary insurance
// (F-HR-032). Their own HR step passes itself, so the form is registered at once; they rate it with one tap
// (in place of F-HR-045) and read the rating in «رضایت همکاران».
test.describe('supplementary insurance and the satisfaction rating', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('enrol, rate with one tap, read the report', async ({ page }) => {
    const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
    const current = (await (await page.request.get('/api/hr/settings')).json()) as { org: Record<string, unknown>; hr: Record<string, unknown> };
    const saved = await page.request.put('/api/hr/settings', {
      data: { org: { ...current.org, hrManagerIds: [me.user.id] }, hr: { ...current.hr, insurancePlans: ['طرح ۱', 'طرح ۲'] } },
    });
    expect(saved.ok()).toBe(true);

    await page.goto('/#hr/new-insurance');
    const form = page.getByRole('dialog', { name: 'بیمهٔ تکمیلی' });
    await expect(form.getByText('وکالت کسر حق بیمه')).toBeVisible();
    await form.getByLabel('نام پدر').first().fill('علی');
    // A wrong check digit is caught as it is typed.
    await form.getByLabel('کد ملی').first().fill('0012345678');
    await expect(form.getByText('این کد ملی درست نیست.')).toBeVisible();
    await form.getByLabel('کد ملی').first().fill('0012345679');
    await expect(form.getByText('این کد ملی درست نیست.')).toHaveCount(0);
    await form.getByLabel('شمارهٔ شناسنامه').first().fill('123');
    await form.getByLabel('محل صدور').first().fill('تهران');
    await form.getByLabel('تاریخ تولد').first().fill('1365/04/20');
    await form.getByLabel('طرح انتخابی').first().selectOption('طرح ۲');
    await form.getByLabel('شمارهٔ حساب').fill('123456789');
    await form.getByLabel('شمارهٔ شبا').fill('IR062960000000100324200001');

    await form.getByRole('button', { name: 'فرزند' }).click();
    const child = form.locator('li', { has: page.getByLabel('نسبت با شما') });
    await child.getByLabel('نام و نام خانوادگی').fill('فرزند نمونه');
    await child.getByLabel('نام پدر').fill('علی');
    await child.getByLabel('کد ملی').fill('0034567895');
    await child.getByLabel('شمارهٔ شناسنامه').fill('456');
    await child.getByLabel('محل صدور').fill('تهران');
    await child.getByLabel('تاریخ تولد').fill('1395/01/01');
    await child.getByLabel('طرح انتخابی').selectOption('طرح ۱');

    await form.getByLabel('متن بالا را خواندم و می‌پذیرم.').check();
    await form.getByRole('button', { name: 'ارسال' }).click();

    const request = page.getByRole('dialog', { name: /بیمهٔ تکمیلی برای ۲ نفر/ });
    await expect(request.getByText('ثبت شد').first()).toBeVisible();
    await expect(request.getByText('فرزند نمونه')).toBeVisible();
    await request.getByRole('radio', { name: 'عالی' }).click();
    await expect(page.getByText('ممنون؛ نظرتان ثبت شد.')).toBeVisible();
    await expect(request.getByRole('radio', { name: 'عالی' })).toHaveAttribute('aria-checked', 'true');
    await request.getByRole('button', { name: 'بستن' }).first().click();

    await page.goto('/#hr/ratings');
    const report = page.getByRole('dialog', { name: 'رضایت همکاران' });
    await expect(report.getByText('همهٔ درخواست‌ها')).toBeVisible();
    await expect(report.getByText('راضی: ۱۰۰٪')).toBeVisible();
  });
});

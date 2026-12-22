import { expect, test } from '@playwright/test';

// What is wrong in a form is written under the field itself (src/lib/fieldErrors.ts), both for the
// browser's own checks and for the forms' checks, and goes away when the field is changed.
test.describe('errors under the fields', () => {
  test('sign-in: an empty field is named in Persian, under it', async ({ page }) => {
    await page.goto('/#login');
    const name = page.getByLabel('نام کاربری');
    if (!(await name.isVisible())) await page.getByRole('button', { name: 'ورود' }).first().click();
    const form = page.locator('form', { has: name });
    await form.getByRole('button', { name: 'ورود' }).click();
    await expect(form.getByText('این مورد را پر کنید.')).toHaveCount(2);
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription('این مورد را پر کنید.');
    await name.fill('sara');
    await expect(form.getByText('این مورد را پر کنید.')).toHaveCount(1);
    await expect(name).not.toHaveAttribute('aria-invalid', 'true');
    // Sending again does not double the message that is still there.
    await form.getByRole('button', { name: 'ورود' }).click();
    await expect(form.getByText('این مورد را پر کنید.')).toHaveCount(1);
  });

  test.describe('signed in', () => {
    test.use({ storageState: 'e2e/.auth/admin.json' });

    test('mission: every missing field at once; a date picked from the calendar clears its own', async ({ page }) => {
      await page.goto('/#hr/new-mission');
      const form = page.getByRole('dialog', { name: 'مأموریت برون‌شهری' });
      await form.getByRole('button', { name: 'ارسال' }).click();
      for (const text of ['مقصد مأموریت را بنویسید.', 'تاریخ شروع مأموریت را بگذارید.', 'تاریخ پایان مأموریت را بگذارید.', 'موضوع مأموریت را بنویسید.'])
        await expect(form.getByText(text)).toBeVisible();
      await expect(form.getByLabel('مقصد (شهرستان یا کشور)')).toBeFocused();
      await form.getByRole('button', { name: 'انتخاب تاریخ از تقویم' }).first().click();
      await page.getByRole('dialog', { name: 'انتخاب تاریخ' }).getByRole('button', { name: 'امروز' }).click();
      await expect(form.getByText('تاریخ شروع مأموریت را بگذارید.')).toHaveCount(0);
      await expect(form.getByText('تاریخ پایان مأموریت را بگذارید.')).toBeVisible();
      await form.getByLabel('مقصد (شهرستان یا کشور)').fill('اصفهان');
      await expect(form.getByText('مقصد مأموریت را بنویسید.')).toHaveCount(0);
    });

    test('managers’ form: a searchable list and a cell of a table', async ({ page }) => {
      await page.goto('/#hr');
      await page.getByRole('tab', { name: 'درخواست تازه' }).click();
      await page.getByRole('button', { name: 'جابه‌جایی همکار' }).click();
      const transfer = page.getByRole('dialog', { name: 'جابه‌جایی همکار' });
      await transfer.getByRole('button', { name: 'ارسال' }).click();
      const list = transfer.getByRole('combobox').first();
      await expect(list).toHaveAttribute('aria-invalid', 'true');
      await expect(list).toBeFocused();
      const text = await list.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent);
      expect(text).toContain('را انتخاب کنید.');
      await list.click();
      await page.getByRole('option', { name: /سارا احمدی/ }).click();
      await expect(transfer.getByText(text!)).toHaveCount(0);
      await transfer.getByRole('button', { name: 'انصراف' }).click();

      await page.getByRole('button', { name: 'آموزش واحدی' }).click();
      const training = page.getByRole('dialog', { name: 'آموزش واحدی' });
      await training.getByRole('button', { name: 'ردیف دیگر' }).click();
      const second = training.getByRole('listitem').filter({ hasText: 'ردیف ۲' });
      await second.getByLabel('عنوان آموزش درخواستی').fill('اکسل');
      await training.getByRole('button', { name: 'ارسال' }).click();
      await expect(second.getByText('«تشریح مسئله / علت نیاز به آموزش» را پر کنید.')).toBeVisible();
      await expect(training.getByText('«تشریح مسئله / علت نیاز به آموزش» را پر کنید.')).toHaveCount(1);
    });

    test('poll: the title, the question and an empty option', async ({ page }) => {
      await page.goto('/#polls');
      await page.getByRole('button', { name: /نظرسنجی جدید|ایجاد نظرسنجی/ }).first().click();
      const form = page.getByRole('dialog', { name: 'نظرسنجی جدید' });
      await form.getByRole('button', { name: 'انتشار نظرسنجی' }).click();
      for (const text of ['عنوان نظرسنجی را بنویسید.', 'متن سؤال را بنویسید.', 'دست‌کم دو گزینه بنویسید و گزینه‌ای را خالی نگذارید.']) await expect(form.getByText(text)).toHaveCount(1);
    });
  });
});

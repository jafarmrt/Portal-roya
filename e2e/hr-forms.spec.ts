import { expect, test } from '@playwright/test';

// «فرم‌ساز»: a form is made, tried and published in the page, and a colleague then finds and fills it in.
test.describe('the form builder', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('from a new form to a colleague’s request', async ({ page, browser }) => {
    const name = `کارت پارکینگ ${Date.now() % 100000}`;
    await page.goto('/#hr/forms');
    await expect(page.getByRole('heading', { name: 'فرم‌ساز' })).toBeVisible();
    // The first draft that comes with the builder.
    await expect(page.getByText('هزینه‌های بدون فاکتور').first()).toBeVisible();
    await page.getByRole('button', { name: 'فرم تازه' }).click();
    const making = page.getByRole('dialog', { name: 'فرم تازه' });
    await making.getByLabel('نام فرم').fill(name);
    await making.getByRole('button', { name: 'ساختن' }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();

    // A choice, and a field that shows only for one of its answers.
    const fields = page.getByRole('region', { name: 'فیلدهای فرم' });
    await fields.getByRole('button', { name: 'انتخاب', exact: true }).click();
    await fields.getByLabel('عنوان', { exact: true }).fill('خودرو');
    await fields.getByRole('textbox', { name: 'گزینه‌ها' }).fill('شخصی\nسایر');
    await fields.getByRole('button', { name: 'متن کوتاه' }).click();
    await fields.getByLabel('عنوان', { exact: true }).fill('کدام خودرو');
    await fields.getByLabel('کی نشان داده شود؟').selectOption({ label: 'فقط اگر «خودرو»…' });
    await fields.getByLabel('پاسخ').selectOption('سایر');
    const preview = page.getByRole('region', { name: 'همکار این را می‌بیند' });
    await expect(preview.getByLabel('کدام خودرو')).toBeHidden();
    await preview.getByLabel('خودرو', { exact: true }).selectOption('سایر');
    await expect(preview.getByLabel('کدام خودرو')).toBeVisible();

    // A second step nobody was chosen for keeps it from being published, and says so.
    await page.getByRole('tab', { name: /مسیر تأیید/ }).click();
    const path = page.getByRole('region', { name: 'مسیر تأیید' });
    await path.getByRole('button', { name: 'مرحله', exact: true }).click();
    await path.getByLabel('نام مرحله').fill('صدور کارت');
    await page.getByRole('button', { name: 'انتشار…' }).click();
    const publishing = page.getByRole('dialog', { name: /انتشار نسخهٔ/ });
    await expect(publishing.getByText('بگویید «صدور کارت» با چه کسی است.')).toBeVisible();
    await publishing.getByRole('button', { name: 'برمی‌گردم و کاملش می‌کنم' }).click();
    await path.getByRole('button', { name: 'حذف مرحلهٔ «صدور کارت»' }).click();

    await page.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }).click();
    await expect(page.getByText('پیش‌نویس ذخیره شد.')).toBeVisible();
    await page.getByRole('button', { name: 'اجرای آزمایشی' }).click();
    const trial = page.getByRole('dialog', { name: 'اجرای آزمایشی' });
    await expect(trial.getByRole('list', { name: 'مسیر تأیید' }).getByText('تأیید مدیر واحد')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'انتشار…' }).click();
    await publishing.getByText('همه', { exact: true }).click();
    await publishing.getByRole('button', { name: 'منتشر شود' }).click();
    await expect(page.getByText('نسخهٔ ۱ روشن است')).toBeVisible();

    await page.request.put('/api/settings/features/hrServices', { data: { state: 'on' } });
    const colleague = await browser.newContext({ storageState: 'e2e/.auth/employee.json' });
    const theirs = await colleague.newPage();
    await theirs.goto('/#hr/new');
    await expect(theirs.getByRole('button', { name: 'فرم‌ساز' })).toBeHidden();
    await theirs.getByRole('button', { name }).click();
    const form = theirs.getByRole('dialog', { name });
    await form.getByRole('button', { name: 'ارسال' }).click();
    await expect(form.getByText('«شرح درخواست» را پر کنید.')).toBeVisible();
    await colleague.close();
  });

  test('a form in code: only its path changes', async ({ page }) => {
    await page.goto('/#hr/forms');
    await page.getByRole('button', { name: /درخواست نیرو/ }).first().click();
    await expect(page.getByRole('heading', { name: 'درخواست نیرو', level: 1 })).toBeVisible();
    await expect(page.getByText('پرسش‌ها، محاسبه‌ها و کارهای بعد از تأیید آن در خود پرتال نوشته شده است')).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(2);
    const path = page.getByRole('region', { name: 'مسیر تأیید' });
    await path.getByRole('button', { name: 'مرحله', exact: true }).click();
    await path.getByLabel('نام مرحله').fill('نظر مالی');
    await path.getByLabel('با چه کسی است؟').selectOption('finance');
    await path.getByLabel('این مرحله برای کدام درخواست‌هاست؟').selectOption({ label: 'فقط اگر «تعداد نیرو»…' });
    await page.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }).click();
    await expect(page.getByText('پیش‌نویس ذخیره شد.')).toBeVisible();
    // The draft is thrown away, so the other tests keep the form as it was.
    await page.getByRole('button', { name: 'دور انداختن پیش‌نویس' }).click();
    await page.getByRole('dialog').getByRole('button').last().click();
    await expect(page.getByText('پیش‌نویس کنار گذاشته شد.')).toBeVisible();
  });

  test('a mission’s payment and settlement stay where they are', async ({ page }) => {
    await page.goto('/#hr/forms-mission');
    const path = page.getByRole('region', { name: 'مسیر تأیید' });
    await expect(path.getByText('کار خود پرتال')).toHaveCount(4);
    await expect(path.getByText('فقط اگر هزینه‌ها با مساعده برابر نباشد')).toBeVisible();
    await path.getByRole('button', { name: 'ویرایش مرحلهٔ «تأیید مدیر اداری و منابع انسانی»' }).click();
    await expect(path.getByLabel('مبلغ را هم می‌تواند عوض کند')).toBeChecked();
    await path.getByLabel('این مرحله برای کدام درخواست‌هاست؟').selectOption({ label: 'فقط اگر «تعداد روز مأموریت»…' });
    await path.getByRole('button', { name: 'حذف مرحلهٔ «تأیید مدیر اداری و منابع انسانی»' }).click();
    await page.getByRole('button', { name: 'انتشار…' }).click();
    await expect(page.getByRole('dialog', { name: /انتشار نسخهٔ/ }).getByText('دست‌کم یک مرحلهٔ تأیید')).toBeVisible();
  });
});

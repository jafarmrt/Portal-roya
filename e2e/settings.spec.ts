import { expect, test } from '@playwright/test';
import { fieldsOf, SETTINGS_PAGES } from '../shared/settingsCentre';

// «مرکز تنظیمات»: nine groups with a page address each, one search box that finds every setting, one bar
// that saves what was changed on any page, a warning before unsaved changes are lost, and undoing a change.
test.use({ storageState: 'e2e/.auth/admin.json' });
test.describe.configure({ mode: 'serial' });

const at = (key: string) => `[id="settings-${key}"]`;

test('each page has its own address and the last one opens again', async ({ page }) => {
  await page.goto('/#admin/server');
  await expect(page.getByRole('heading', { name: 'وضعیت سرور و پشتیبان‌ها' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'لوگوی شرکت' })).toHaveCount(0);

  await page.getByRole('navigation', { name: 'بخش‌های تنظیمات' }).getByRole('button', { name: 'سازمان و نقش‌ها' }).click();
  await expect(page).toHaveURL(/#admin\/units$/);
  await page.getByRole('button', { name: 'محل‌های استقرار', exact: true }).click();
  await expect(page).toHaveURL(/#admin\/locations$/);
  await expect(page.getByRole('heading', { name: 'محل‌های استقرار' })).toBeVisible();

  // Coming back to the settings without a page opens the one used last.
  await page.goto('/#dashboard');
  await page.goto('/#admin');
  await expect(page.getByRole('heading', { name: 'محل‌های استقرار' })).toBeVisible();
});

for (const info of SETTINGS_PAGES) {
  test(`every setting of «${info.label}» stands on its page and the search finds it`, async ({ page }) => {
    await page.goto(`/#admin/${info.id}`);
    const fields = fieldsOf(info.id);
    for (const field of fields) {
      if (field.key === 'portal.dashboardCards') await page.getByRole('button', { name: 'کدام کارت‌ها' }).click();
      if (field.key === 'portal.dashboardDefaultOrder') await page.getByRole('button', { name: 'ترتیب داشبورد قبلی' }).click();
      await expect(page.locator(at(field.key)), field.key).toHaveCount(1);
    }
    const box = page.getByLabel('جستجو در تنظیمات');
    const results = page.getByRole('region', { name: 'نتیجهٔ جست‌وجو' });
    for (const word of [info.label, ...fields.map((f) => f.label)]) {
      await box.fill(word);
      await expect(results.getByRole('button', { name: word }).first(), word).toBeVisible();
    }
  });
}

test('a colleague is added to the pilot group, a setting without a default', async ({ page }) => {
  await page.goto('/#admin/pilot');
  const people = page.locator(at('pilot.people'));
  await people.getByRole('combobox').click();
  await page.getByRole('option', { name: /^مدیر سیستم/ }).click();
  await expect(people.getByRole('button', { name: 'برداشتن مدیر سیستم' })).toBeVisible();
  await expect(people.getByText('ذخیره نشده')).toBeVisible();
  // Not saved: other tests, running at the same time, choose their own pilot group.
  await people.getByRole('button', { name: 'برگردان' }).click();
  await expect(people.getByRole('button', { name: 'برداشتن مدیر سیستم' })).toHaveCount(0);
});

test('the search box opens the setting on its page', async ({ page }) => {
  await page.goto('/#admin/units');
  const box = page.getByLabel('جستجو در تنظیمات');
  await box.fill('لوگو');
  await page.getByRole('button', { name: 'منو، داشبورد و امکانات: لوگوی شرکت' }).click();
  await expect(page).toHaveURL(/#admin\/look$/);
  await expect(page.locator(at('portal.logoUrl'))).toBeInViewport();

  // A role is found on its own page, and in the approval paths it signs.
  await box.fill('مدیر مالی');
  const results = page.getByRole('region', { name: 'نتیجهٔ جست‌وجو' });
  await expect(results.getByRole('button', { name: /^فرم‌ها: [۰-۹]+ مسیر تأیید$/ })).toBeVisible();
  await results.getByRole('button', { name: /: نقش مدیر مالی$/ }).click();
  await expect(page).toHaveURL(/#admin\/roles$/);
  await expect(page.getByRole('dialog', { name: 'مدیر مالی' })).toBeVisible();
  await page.keyboard.press('Escape');

  // A colleague's name is found where they were put, and nonsense is told as such.
  await box.fill('قلمبه‌سلمبه');
  await expect(results.getByRole('status')).toHaveText('چیزی پیدا نشد');
});

test('changes on several pages are saved together, and the history puts one back', async ({ page }) => {
  await page.goto('/#admin/guest');
  const days = page.getByLabel('خروج خودکار پس از چند روز استفاده نکردن');
  const before = await days.inputValue();
  await days.fill('45');
  const bar = page.getByRole('region', { name: 'تغییرهای ذخیره‌نشده' });
  await expect(bar).toContainText('۱ تغییر');

  await page.getByRole('navigation', { name: 'بخش‌های تنظیمات' }).getByRole('button', { name: 'ارتباطات و فرهنگ' }).click();
  await page.getByRole('button', { name: /^مناسبت‌ها/ }).click();
  await page.getByLabel('متن پیام سالگرد').fill('سالگرد رویا مبارک');
  await expect(bar).toContainText('۲ تغییر');
  await bar.getByRole('button', { name: 'ذخیره' }).click();
  await expect(page.getByText('تغییرها ذخیره شد.').first()).toBeVisible();
  await expect(bar).toHaveCount(0);

  await page.goto('/#admin/history');
  await page.reload();
  const row = page.getByRole('listitem').filter({ hasText: 'مدت ورود بدون استفاده' }).first();
  await expect(row).toContainText('۴۵');
  page.once('dialog', (d) => void d.accept());
  await row.getByRole('button', { name: /^برگرداندن/ }).click();
  await expect(page.getByText('برگشت و در سابقه ثبت شد.').first()).toBeVisible();
  await page.goto('/#admin/guest');
  await expect(days).toHaveValue(before);
});

test('asks before leaving with unsaved changes, and «انصراف» drops them', async ({ page }) => {
  await page.goto('/#admin/look');
  await page.goto('/#admin/occasions');
  const message = page.getByLabel('متن پیام سالگرد');
  await message.fill('پیام ذخیره‌نشده');

  // Another page of the settings keeps the change; another page of the portal asks first.
  await page.getByRole('button', { name: 'دسته‌ها', exact: true }).click();
  await page.getByRole('button', { name: /^مناسبت‌ها/ }).click();
  await expect(message).toHaveValue('پیام ذخیره‌نشده');
  page.once('dialog', (d) => void d.dismiss());
  await page.evaluate(() => void (location.hash = '#news'));
  await expect(page).toHaveURL(/#admin\/occasions$/);
  await expect(message).toHaveValue('پیام ذخیره‌نشده');

  await page.getByRole('region', { name: 'تغییرهای ذخیره‌نشده' }).getByRole('button', { name: 'انصراف' }).click();
  await expect(message).not.toHaveValue('پیام ذخیره‌نشده');
  await page.evaluate(() => void (location.hash = '#news'));
  await expect(page.getByRole('heading', { name: 'اخبار و اطلاعیه‌ها' })).toBeVisible();
});

test('a wrong number is told under its field and is not sent', async ({ page }) => {
  await page.goto('/#admin/guest');
  await page.getByLabel('خروج خودکار پس از چند روز استفاده نکردن').fill('900');
  await expect(page.locator(at('portal.sessionDays')).getByRole('alert')).toBeVisible();
  let sent = false;
  page.on('request', (r) => {
    if (r.method() === 'PUT') sent = true;
  });
  await page.getByRole('region', { name: 'تغییرهای ذخیره‌نشده' }).getByRole('button', { name: 'ذخیره' }).click();
  await expect(page.locator(at('portal.sessionDays'))).toBeInViewport();
  expect(sent).toBe(false);
});

test('the access table shows what each level may do and saves a change', async ({ page }) => {
  await page.goto('/#admin/access');
  const cell = page.getByRole('checkbox', { name: /^مشاهدهٔ گزارش‌ها برای (کارمند|همکار)/ });
  await expect(cell).not.toBeChecked();
  await cell.check();
  const bar = page.getByRole('region', { name: 'تغییرهای ذخیره‌نشده' });
  await bar.getByRole('button', { name: 'ذخیره' }).click();
  // The level has colleagues, so what it means for them is shown first.
  const dialog = page.getByRole('dialog', { name: 'پیش از ذخیره' });
  await dialog.getByRole('button', { name: 'ذخیره شود' }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(cell).toBeChecked();
  await cell.uncheck();
  await bar.getByRole('button', { name: 'ذخیره' }).click();
  await dialog.getByRole('button', { name: 'ذخیره شود' }).click();
  await expect(bar).toHaveCount(0);
});

test('a role of the organisation gives a permission too, in its own column', async ({ page }) => {
  await page.goto('/#admin/access');
  await expect(page.getByRole('columnheader', { name: 'نقش سازمانی (افزون بر سطح)' })).toHaveCount(0);
  await page.getByLabel('نقش سازمانی دیگر در جدول').click();
  await page.getByRole('option', { name: 'کارشناس مالی' }).click();
  await expect(page.getByRole('columnheader', { name: 'نقش سازمانی (افزون بر سطح)' })).toBeVisible();
  const cell = page.getByRole('checkbox', { name: 'مشاهدهٔ گزارش‌ها برای کارشناس مالی' });
  const bar = page.getByRole('region', { name: 'تغییرهای ذخیره‌نشده' });
  await cell.check();
  await expect(bar).toContainText('نقش «کارشناس مالی»');
  await bar.getByRole('button', { name: 'ذخیره' }).click();
  await page.getByRole('dialog', { name: 'پیش از ذخیره' }).getByRole('button', { name: 'ذخیره شود' }).click();
  await expect(bar).toHaveCount(0);

  await page.goto('/#admin/history');
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'برگرداندن نقش کارشناس مالی' }).first().click();
  await expect(page.getByText('برگشت و در سابقه ثبت شد.')).toBeVisible();
  await page.goto('/#admin/access');
  await expect(page.getByRole('columnheader', { name: 'نقش سازمانی (افزون بر سطح)' })).toHaveCount(0);
});

test('old addresses of the settings open the new pages', async ({ page }) => {
  for (const [from, to] of [['hr/settings', 'roles'], ['recruitment/settings', 'hiring']]) {
    await page.goto(`/#${from}`);
    await expect(page).toHaveURL(new RegExp(`#admin/${to}$`));
  }
});

test('with only one box open the form does not ask which box', async ({ page }) => {
  const set = async (key: string, state: string) => expect((await page.request.put(`/api/settings/features/${key}`, { data: { state } })).ok()).toBe(true);
  await set('suggestionsHr', 'off');
  try {
    await page.goto('/#suggestions');
    await expect(page.getByText('پیام برای چه کسی است؟')).toHaveCount(0);
    await expect(page.getByText(/پیام شما به مدیریت شرکت می‌رسد/)).toBeVisible();
    // The admin reads HR's box, which now says it takes nothing new.
    await page.getByRole('tab', { name: /صندوق منابع انسانی \(خاموش\)/ }).click();
    await expect(page.getByText('این صندوق خاموش است و پیام تازه نمی‌پذیرد.', { exact: false })).toBeVisible();
  } finally {
    await set('suggestionsHr', 'on');
  }
});

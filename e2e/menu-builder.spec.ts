import { expect, test, type Page } from '@playwright/test';
import { endOldMenu, withOldMenu } from './menu';

// «منوساز»: arranged and previewed in the settings centre. The other tests use the same portal's menu, so nothing
// is published here: the published menu is put into the answer of the settings instead.
const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'منوی اصلی' });

const MENU = {
  entries: [
    { page: 'dashboard', name: 'شروع' },
    { page: 'news' },
    { page: 'calendar' },
    { group: 'g1', name: 'ابزارها', pages: [{ page: 'documents', name: 'فرم‌ها' }, { page: 'guides' }] },
    { group: 'g2', name: 'همکاران من', pages: [{ page: 'colleagues' }, { page: 'orgchart' }] },
    ...['polls', 'training', 'todos', 'thanks', 'suggestions', 'departments'].map((page) => ({ page })),
    { group: 'manage', name: 'اداره', pages: [{ page: 'people' }, { page: 'reports' }, { page: 'admin' }] },
  ],
};
async function published(page: Page, look: 'new' | 'old') {
  await page.route('**/api/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    try {
      const response = await route.fetch();
      const body = await response.json();
      body.menu = MENU;
      if (look === 'old') delete body.features?.myWork;
      await route.fulfill({ response, json: body });
    } catch {
      // The test is over and its page is closed.
    }
  });
}

test.describe('«منوساز»', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('shows a change in the preview, and nowhere else before it is published', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/#admin/menu-builder');
    const preview = page.getByRole('region', { name: 'پیش‌نمایش منو' });
    await expect(page.getByText('هنوز منویی منتشر نکرده‌اید')).toBeVisible();

    await page.getByLabel('گروه تازه').fill('ابزارها');
    await page.getByRole('button', { name: 'افزودن گروه' }).click();
    await page.getByLabel('جای تقویم').selectOption({ label: 'ابزارها' });
    await page.getByRole('button', { name: 'تغییر نام تقویم' }).click();
    await page.getByRole('textbox', { name: 'نام تقویم' }).fill('تقویم کاری');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'پنهان کردن نظرسنجی‌ها' }).click();

    await preview.getByRole('button', { name: 'ابزارها' }).click();
    await expect(preview.getByRole('list', { name: 'ابزارها' }).getByText('تقویم کاری')).toBeVisible();
    await preview.getByRole('button', { name: 'سازمان' }).click();
    await expect(preview.getByText('دفتر تلفن')).toBeVisible();
    await expect(preview.getByText('نظرسنجی‌ها')).toHaveCount(0);
    // A colleague has no «مدیریت»; the administrator does.
    await expect(preview.getByRole('button', { name: 'مدیریت' })).toHaveCount(0);
    await page.getByRole('button', { name: 'مدیر سامانه', exact: true }).click();
    await expect(preview.getByRole('button', { name: 'مدیریت' })).toBeVisible();

    await expect(mainMenu(page).getByRole('button', { name: 'ابزارها' })).toHaveCount(0);
    await page.getByRole('button', { name: 'انتشار منو' }).click();
    await expect(page.getByRole('dialog').getByText(/منوی همهٔ همکاران/)).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'انصراف' }).click();
    await page.getByRole('button', { name: 'دور ریختن تغییرها' }).click();
    await expect(page.getByRole('button', { name: 'انتشار منو' })).toHaveCount(0);
  });

  test('has no way to hide the settings themselves', async ({ page }) => {
    await page.goto('/#admin/menu-builder');
    await expect(page.getByRole('button', { name: 'پنهان کردن نظرسنجی‌ها' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'پنهان کردن تنظیمات', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'پنهان کردن مدیریت', exact: true })).toHaveCount(0);
  });

  for (const look of ['new', 'old'] as const) {
    for (const width of [1024, 1366]) {
      test(`the published menu has its own names and fits a ${width}px screen (${look} look)`, async ({ page }) => {
        await published(page, look);
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/#dashboard');
        await expect(mainMenu(page).getByRole('button', { name: 'شروع' })).toHaveAttribute('aria-current', 'page');
        const tools = mainMenu(page).getByRole('button', { name: 'ابزارها' });
        await tools.click();
        await page.getByRole('menuitem', { name: 'فرم‌ها' }).click();
        await expect(page).toHaveURL(/#documents/);
        // What does not fit is behind «بیشتر», and «اداره» stays at the end.
        await mainMenu(page).getByRole('button', { name: /بیشتر/ }).click();
        await page.getByRole('menuitem', { name: 'واحدها' }).click();
        await expect(page).toHaveURL(/#departments/);
        await expect(mainMenu(page).getByRole('button', { name: /بیشتر/ })).toHaveAttribute('aria-current', 'page');
        await expect(mainMenu(page).getByRole('button', { name: 'اداره' })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
        await endOldMenu(page);
      });
    }
  }

  test('@mobile a published menu is on the phone too', async ({ page }) => {
    await published(page, 'new');
    await page.goto('/#menu');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'ابزارها' })).toBeVisible();
    await main.getByRole('button', { name: 'فرم‌ها' }).click();
    await expect(page).toHaveURL(/#documents/);
    // The group of «سازمان» is not in this menu, so neither is its button.
    await expect(page.getByRole('navigation', { name: 'منوی پایین' }).getByRole('button', { name: 'سازمان' })).toHaveCount(0);
    await endOldMenu(page);
  });
});

test.describe('the older menu', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });
  test('is what «منوساز» starts from for someone who has it', async ({ page }) => {
    await withOldMenu(page);
    await page.goto('/#admin/menu-builder');
    await expect(page.getByRole('button', { name: 'منوی قبلی' })).toHaveAttribute('aria-pressed', 'true');
    await endOldMenu(page);
  });
});

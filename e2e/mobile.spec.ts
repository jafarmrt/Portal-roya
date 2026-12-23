import { expect, test, type Page } from '@playwright/test';
import { endOldMenu, withOldMenu } from './menu';

// Phones: every page fits the screen, forms do not pop the keyboard up by themselves, and the
// small buttons are big enough for a finger. Runs in the "mobile" project (a touch-screen phone).

const COMMON_TABS = [
  'dashboard', 'news', 'polls', 'colleagues', 'orgchart', 'departments', 'departments/فروش', 'search', 'documents', 'guides', 'training', 'calendar', 'systems', 'notifications',
];
const TABS = {
  admin: [...COMMON_TABS, 'work', 'work/given', 'work/requests', 'menu', 'menu/org', 'event', 'suggestions', 'suggestions/management', 'suggestions/hr', 'reports', 'people', 'admin', 'audit'],
  employee: [...COMMON_TABS, 'work', 'menu', 'suggestions', 'suggestions/mine', 'suggestions/track'],
  guest: [...COMMON_TABS, 'menu'],
};

/** How many pixels the page can be scrolled sideways; 0 when it fits the screen. */
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const role of ['admin', 'employee', 'guest'] as const) {
  test.describe(`${role} on a small phone`, () => {
    // 360px is the narrowest common Android phone.
    test.use({
      storageState: role === 'guest' ? { cookies: [], origins: [] } : `e2e/.auth/${role}.json`,
      viewport: { width: 360, height: 740 },
    });

    test(`every page fits the screen @mobile`, async ({ page }) => {
      for (const tab of TABS[role]) {
        await page.goto(`/#${tab}`);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('#main .animate-spin')).toHaveCount(0);
        expect(await sideways(page), `#${tab} scrolls sideways`).toBeLessThanOrEqual(1);
        await expect(page.locator('header')).toBeInViewport({ ratio: 1 });
      }
    });
  });
}

test.describe('on a phone', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('the header fits even a 320px screen @mobile', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/#dashboard');
    await expect(page.getByRole('button', { name: 'منوی حساب کاربری' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: /^اعلان‌ها/ })).toBeInViewport({ ratio: 1 });
    // «منو» is in the bottom bar, so the header has no button for it.
    await expect(page.getByRole('button', { name: 'تغییر منوی همراه' })).toHaveCount(0);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
  });

  test('a form opens without popping up the keyboard @mobile', async ({ page }) => {
    await page.goto('/#news');
    await page.getByRole('button', { name: /انتشار خبر/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toBeFocused();
    expect(await sideways(page)).toBeLessThanOrEqual(1);
  });

  test('icon buttons are big enough for a finger @mobile', async ({ page }) => {
    await page.goto('/#news');
    const remove = page.locator('#main').getByRole('button', { name: 'حذف' }).first();
    await expect(remove).toBeVisible();
    const box = (await remove.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(36);
    expect(box.height).toBeGreaterThanOrEqual(36);
  });

  test('the bottom bar shows the current page @mobile', async ({ page }) => {
    await page.goto('/#news');
    const bar = page.locator('#mobile-bottom-nav');
    await expect(bar.getByRole('button')).toHaveText([/خانه/, /کار من/, /درخواست/, /سازمان/, /منو/]);
    await expect(bar.getByRole('button', { name: /سازمان/ })).toHaveAttribute('aria-current', 'page');
    await bar.getByRole('button', { name: 'خانه' }).click();
    await expect(bar.getByRole('button', { name: 'خانه' })).toHaveAttribute('aria-current', 'page');
    await bar.getByRole('button', { name: 'درخواست' }).click();
    await expect(page).toHaveURL(/#hr\/new$/);
  });

  test('«منو» shows the groups under their titles, and «سازمان» one of them @mobile', async ({ page }) => {
    await page.goto('/#dashboard');
    const bar = page.locator('#mobile-bottom-nav');
    await bar.getByRole('button', { name: 'منو' }).click();
    await expect(page).toHaveURL(/#menu$/);
    for (const title of ['کار من', 'درخواست‌ها و فرم‌ها', 'سازمان', 'دانش', 'مدیریت']) await expect(page.locator('#main').getByRole('region', { name: title, exact: true })).toBeVisible();
    await page.getByRole('region', { name: 'دانش' }).getByRole('button', { name: /اسناد و فرم‌ها/ }).click();
    await expect(page).toHaveURL(/#documents/);
    await expect(bar.getByRole('button', { name: 'منو' })).toHaveAttribute('aria-current', 'page');
    await bar.getByRole('button', { name: /سازمان/ }).click();
    await expect(page).toHaveURL(/#menu\/org$/);
    await page.locator('#main').getByRole('button', { name: /اخبار و اطلاعیه‌ها/ }).click();
    await expect(page).toHaveURL(/#news/);
  });

  test('a colleague without the new menu keeps the bottom bar and the drawer they know @mobile', async ({ browser }) => {
    const context = await browser.newContext({ storageState: 'e2e/.auth/employee.json' });
    const page = await context.newPage();
    await withOldMenu(page);
    await page.goto('/#news');
    const bar = page.locator('#mobile-bottom-nav');
    await expect(bar.getByRole('button', { name: 'اخبار' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: 'تغییر منوی همراه' }).click();
    await page.getByRole('dialog', { name: 'منوی پرتال' }).getByRole('button', { name: /تقویم/ }).click();
    await expect(page).toHaveURL(/#calendar/);
    await endOldMenu(page);
    await context.close();
  });

  test('settings open a page from the drop-down @mobile', async ({ page }) => {
    await page.goto('/#admin/look');
    await page.getByLabel('بخش تنظیمات').selectOption({ label: 'محل‌های استقرار' });
    await expect(page).toHaveURL(/#admin\/locations$/);
    await expect(page.getByRole('heading', { name: 'محل‌های استقرار' })).toBeVisible();
  });
});

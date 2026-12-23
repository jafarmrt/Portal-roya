import { expect, test, type Page } from '@playwright/test';

// Once «اداری و منابع انسانی» is on, «جذب و استخدام» is one of its tabs. In the menu with fixed groups it is
// the desk of whoever recruits, so it has a place of its own there and stays lit on its pages, and «درخواست نیرو» starts from the section's catalog.
test.use({ storageState: 'e2e/.auth/admin.json' });

const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'منوی اصلی' });
const sectionTabs = (page: Page) => page.getByRole('tablist', { name: 'اداری و منابع انسانی' });

test.describe('recruitment inside «اداری و منابع انسانی»', () => {
  test('opens as a tab of the section, and as the recruiter’s desk in the menu', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#hr/new');
    await sectionTabs(page).getByRole('tab', { name: /جذب و استخدام/ }).click();
    await expect(page).toHaveURL(/#recruitment$/);
    await expect(sectionTabs(page).getByRole('tab', { name: /جذب و استخدام/ })).toHaveAttribute('aria-selected', 'true');
    // Other tests give the admin roles with a desk at the same time; then it is one of the pages of that desk.
    await expect(mainMenu(page).locator('[aria-current="page"]')).toHaveText(/جذب و استخدام|میز/);

    await mainMenu(page).getByRole('button', { name: /^مدیریت/ }).click();
    await expect(page.getByRole('menuitem', { name: 'تنظیمات' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /جذب و استخدام/ })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await sectionTabs(page).getByRole('tab', { name: 'درخواست‌های من' }).click();
    await expect(page).toHaveURL(/#hr\/mine$/);
    await expect(sectionTabs(page).getByRole('tab', { name: 'درخواست‌های من' })).toHaveAttribute('aria-selected', 'true');
  });

  test('«درخواست نیرو» in «ویژهٔ مدیران» opens the staffing request form', async ({ page }) => {
    await page.goto('/#hr/new');
    const managers = page.getByRole('region', { name: 'ویژهٔ مدیران' });
    await managers.getByRole('button', { name: 'درخواست نیرو' }).click();
    await expect(page).toHaveURL(/#recruitment\/new$/);
    const form = page.getByRole('dialog', { name: 'درخواست نیروی تازه' });
    await expect(form).toBeVisible();
    await form.getByRole('button', { name: /بستن|انصراف/ }).first().click();
    await expect(page).toHaveURL(/#recruitment$/);
    await expect(form).toHaveCount(0);
  });

  test('the catalog finds a form by a word of it, however it is typed', async ({ page }) => {
    await page.goto('/#hr/new');
    const search = page.getByPlaceholder(/دنبال چه هستید؟/);
    // Typed with the Arabic ي and without the hamza: still «مأموریت».
    await search.fill('ماموريت');
    await expect(page.getByRole('button', { name: 'مأموریت برون‌شهری' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'مساعدهٔ حقوق' })).toHaveCount(0);
    await search.fill('گواهی');
    await expect(page.getByText('گواهی اشتغال به کار')).toBeVisible();
    await search.fill('چیزی که نیست');
    await expect(page.getByText(/فرمی با «چیزی که نیست» پیدا نشد/)).toBeVisible();
    await search.fill('');
    await page.getByRole('button', { name: 'مأموریت برون‌شهری' }).click();
    await expect(page.getByRole('dialog', { name: /مأموریت برون‌شهری/ })).toBeVisible();
  });
});

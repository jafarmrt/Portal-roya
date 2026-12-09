import { expect, test, type Page } from '@playwright/test';

// Once «اداری و منابع انسانی» is on, «جذب و استخدام» is one of its tabs: it has no menu entry of its own,
// the section's entry stays lit on its pages, and «درخواست نیرو» starts from the section's catalog.
test.use({ storageState: 'e2e/.auth/admin.json' });

const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'منوی اصلی' });
const sectionTabs = (page: Page) => page.getByRole('tablist', { name: 'اداری و منابع انسانی' });

test.describe('recruitment inside «اداری و منابع انسانی»', () => {
  test('opens as a tab of the section, and the menu has no entry of its own for it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#hr/new');
    await sectionTabs(page).getByRole('tab', { name: /جذب و استخدام/ }).click();
    await expect(page).toHaveURL(/#recruitment$/);
    await expect(sectionTabs(page).getByRole('tab', { name: /جذب و استخدام/ })).toHaveAttribute('aria-selected', 'true');
    await expect(mainMenu(page).getByRole('button', { name: 'اداری و منابع انسانی' })).toHaveAttribute('aria-current', 'page');

    await mainMenu(page).getByRole('button', { name: /مدیریت/ }).click();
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
});

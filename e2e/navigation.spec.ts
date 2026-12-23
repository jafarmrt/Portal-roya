import { expect, test, type Page } from '@playwright/test';
import { endOldMenu, withOldMenu } from './menu';

const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'منوی اصلی' });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Every button of the bar is inside the screen, and the page does not scroll sideways. */
async function fits(page: Page, width: number) {
  expect(await sideways(page)).toBe(0);
  for (const box of await mainMenu(page).getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().toJSON()))) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
  }
}

// «منوی تازه»: the same groups in the same order on every screen,
// with nothing behind «بیشتر».
test.describe('the menu with fixed groups', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  for (const width of [1024, 1280, 1366, 1440]) {
    test(`fits a ${width}px screen without scrolling sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/#dashboard');
      const groups = [/خانه/, /کار من/, /درخواست‌ها و فرم‌ها/, /سازمان/, /دانش/, /^مدیریت/];
      let after = Infinity;
      for (const name of groups) {
        const box = (await mainMenu(page).getByRole('button', { name }).boundingBox())!;
        expect(box.x).toBeLessThan(after);
        after = box.x;
      }
      await expect(mainMenu(page).getByRole('button', { name: /بیشتر/ })).toHaveCount(0);
      await fits(page, width);
      await mainMenu(page).getByRole('button', { name: /^مدیریت/ }).click();
      expect(await sideways(page)).toBe(0);
      await page.getByRole('menuitem', { name: 'تنظیمات' }).click();
      await expect(page).toHaveURL(/#admin/);
    });
  }

  test('keeps the group of the open page lit and names the page', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 800 });
    await page.goto('/#dashboard');
    await expect(mainMenu(page).getByRole('button', { name: 'خانه' })).toHaveAttribute('aria-current', 'page');
    const org = mainMenu(page).getByRole('button', { name: /سازمان/ });
    await org.click();
    await page.getByRole('menuitem', { name: 'چارت سازمانی' }).click();
    await expect(page).toHaveURL(/#orgchart/);
    await expect(org).toHaveAttribute('aria-current', 'page');
    await expect(mainMenu(page).getByText('سازمان · چارت سازمانی')).toBeVisible();
    // The name of a group never changes with the page inside it.
    await expect(org).toContainText('سازمان');
  });

  test('is moved through with the arrow keys and closed with Escape', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 800 });
    await page.goto('/#dashboard');
    const knowledge = mainMenu(page).getByRole('button', { name: /دانش/ });
    await knowledge.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem').nth(1)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await expect(knowledge).toBeFocused();
  });
});

// Until «منوی تازه» is on for a colleague, their menu measures itself: what does not fit goes into «بیشتر».
test.describe('the menu of a colleague who does not have the new one yet', () => {
  test.use({ storageState: 'e2e/.auth/employee.json' });
  test.beforeEach(({ page }) => withOldMenu(page));
  test.afterEach(({ page }) => endOldMenu(page));

  for (const width of [1024, 1366]) {
    test(`fits a ${width}px screen without scrolling sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/#dashboard');
      await expect(mainMenu(page).getByRole('button', { name: /داشبورد/ })).toBeVisible();
      await fits(page, width);
    });
  }

  test('opens the pages that did not fit from «بیشتر»', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto('/#dashboard');
    await mainMenu(page).getByRole('button', { name: /بیشتر/ }).click();
    await page.getByRole('menuitem', { name: /انتقادات و پیشنهادات/ }).click();
    await expect(page).toHaveURL(/#suggestions/);
    // «بیشتر» keeps its name and shows that the open page is inside it.
    await expect(mainMenu(page).getByRole('button', { name: /بیشتر/ })).toHaveAttribute('aria-current', 'page');
  });

  test('has no «بیشتر» when everything fits', async ({ page }) => {
    // The bar is as wide as the page content; here it is widened to show that it then holds every page.
    await page.setViewportSize({ width: 2400, height: 800 });
    await page.goto('/#dashboard');
    await expect(mainMenu(page).getByRole('button', { name: /داشبورد/ })).toBeVisible();
    await page.evaluate(() => document.querySelector('nav[aria-label="منوی اصلی"] .max-w-7xl')?.classList.replace('max-w-7xl', 'max-w-none'));
    await expect(mainMenu(page).getByRole('button', { name: /بیشتر/ })).toHaveCount(0);
    await expect(mainMenu(page).getByRole('button', { name: 'انتقادات و پیشنهادات' })).toBeVisible();
  });

  test('has no «کار من», not even by its address', async ({ page }) => {
    await page.goto('/#work');
    await expect(page.getByText('این بخش فعلاً در پرتال در دسترس نیست.')).toBeVisible();
  });
});

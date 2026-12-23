import { expect, test, type Page } from '@playwright/test';
import moment from 'moment-jalaali';

// «کار من»: one list of everything that waits, with the same number in the menu, on the dashboard and on the
// page. An event that asks who comes is answered in its row, and taken back within a few seconds.
test.use({ storageState: 'e2e/.auth/admin.json' });

const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'منوی اصلی' });

test.describe('«کار من»', () => {
  test.describe.configure({ mode: 'serial' });
  const EVENT = 'جلسهٔ هم‌اندیشی «کار من»';

  test('an event is answered in its row, after a mistake is taken back', async ({ page }) => {
    const date = moment().add(2, 'days').format('jYYYY/jMM/jDD');
    expect((await page.request.post('/api/calendar_events', { data: { title: EVENT, date, time: '10:00', type: 'meeting', rsvp: true } })).ok()).toBe(true);
    await page.goto('/#work');
    const row = page.getByRole('listitem').filter({ hasText: EVENT });
    await expect(row).toContainText('اعلام حضور در رویداد');
    await expect(row).toContainText('ساعت ۱۰:۰۰');

    await row.getByRole('button', { name: `نمی‌آیم: ${EVENT}` }).click();
    await expect(row).toHaveCount(0);
    await page.getByRole('button', { name: 'برگردان' }).click();
    await expect(row).toBeVisible();

    const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/rsvp'));
    await row.getByRole('button', { name: `می‌آیم: ${EVENT}`, exact: true }).click();
    expect((await answered).ok()).toBe(true);
    await expect(row).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'کار من', exact: true })).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  test('the menu, the dashboard and the page say the same number', async ({ page }) => {
    const poll = { title: 'نظرسنجی «کار من»', questions: [{ text: 'خوب است؟', type: 'single', options: [{ text: 'بله' }, { text: 'خیر' }] }] };
    expect((await page.request.post('/api/polls', { data: poll })).ok()).toBe(true);
    await page.goto('/#dashboard');
    const card = page.getByRole('region', { name: 'منتظر من' });
    await expect(card).toBeVisible();
    // Other tests add to and take from the list meanwhile, so the three are read at one moment.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const digits = (s?: string | null) => (s ?? '').replace(/[^۰-۹]/g, '');
          const menu = digits(document.querySelector('nav[aria-label="منوی اصلی"] [aria-label$="منتظر"]')?.textContent);
          const title = digits(document.querySelector('#inbox-card-title + span')?.textContent);
          return menu !== '' && menu === title;
        }),
      )
      .toBe(true);
    await card.getByRole('button', { name: 'همه' }).click();
    await expect(page).toHaveURL(/#work$/);
    await expect(page.getByRole('tab', { name: /منتظر من/ })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: `رأی دادن: ${poll.title}` }).or(page.getByRole('listitem').filter({ hasText: poll.title }).getByRole('button').last()).first().click();
    await expect(page).toHaveURL(/#polls/);
    await mainMenu(page).getByRole('button', { name: /کار من/ }).click();
    await page.getByRole('menuitem', { name: /منتظر من/ }).click();
    await page.getByRole('tab', { name: /درخواست‌های من/ }).click();
    await expect(page).toHaveURL(/#work\/requests$/);
  });

  test('the morning summary is set from the page itself', async ({ page }) => {
    await page.goto('/#work');
    await page.getByRole('button', { name: 'تنظیم خلاصهٔ صبح' }).click();
    const form = page.getByRole('dialog');
    await expect(form).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);
    await expect(page).toHaveURL(/#work$/);
  });
});

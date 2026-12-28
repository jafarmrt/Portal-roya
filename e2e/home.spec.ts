import { expect, test, type Browser, type Page } from '@playwright/test';
import moment from 'moment-jalaali';

// «خانهٔ تازه بر اساس نقش»: each person's home page is made of the cards of their role. What waits is answered on it,
// an empty card is one line, the rest is behind «کارت‌های بیشتر», and the person's own order stays.

const today = moment().format('jYYYY/jMM/jDD');

/** A colleague of the test's own with a role, so no other test finds another home page. */
async function colleague(browser: Browser, username: string, firstName: string, roleId: string) {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const added = await admin.request.post('/api/employees', {
    data: { username, firstName, lastName: 'خانه‌دار', position: 'کارشناس', department: 'فناوری اطلاعات', role: 'employee' },
  });
  expect(added.ok(), await added.text()).toBe(true);
  const { temporaryPassword, employee } = await added.json();
  const given = await admin.request.post('/api/org/assignments', { data: { personIds: [employee.id], roleId, isPrimary: true } });
  expect(given.ok(), await given.text()).toBe(true);
  const context = await browser.newContext({ viewport: { width: 1536, height: 730 } });
  await context.request.post('/api/auth/login', { data: { username, password: temporaryPassword } });
  await context.request.post('/api/auth/change-password', { data: { currentPassword: temporaryPassword, newPassword: `${username}-Pass-123` } });
  return { id: employee.id as string, admin, context, page: await context.newPage() };
}

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const order = (page: Page) => page.locator('[data-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-card')));

test('a salesperson answers what waits on the home page, and an empty card takes one line', async ({ browser }) => {
  const { id, admin, context, page } = await colleague(browser, 'home.seller', 'فرهاد', 'sales-project');
  const notice = 'فردا آب ساختمان از ۱۰ تا ۱۲ قطع است.';
  await admin.request.post('/api/calendar_events', { data: { title: 'جلسهٔ فروش خانه', date: today, time: '10:00', type: 'meeting', notify: false, targetUserIds: [id] } });
  await admin.request.post('/api/notices', { data: { text: notice, firstDay: today, lastDay: today, targetUserIds: [id] } });
  await page.goto('/#dashboard');

  const waiting = card(page, 'منتظر من');
  await expect(waiting).toBeVisible();
  const programme = card(page, 'امروز و فردا');
  await expect(programme.getByRole('button', { name: /جلسهٔ فروش خانه/ })).toContainText('۱۰:۰۰');
  await expect(programme).toContainText(notice);
  await programme.getByRole('button', { name: 'دیدم' }).click();
  await expect(programme).not.toContainText(notice);

  // Work side by side at the top, news in one line under it, and all of it in about a screen and a half.
  const [left, right, news] = await Promise.all([programme.boundingBox(), waiting.boundingBox(), card(page, 'خبرهای سازمان').boundingBox()]);
  expect(Math.abs(left!.y - right!.y)).toBeLessThan(2);
  expect(right!.width).toBeGreaterThan(left!.width * 1.8);
  expect(news!.y).toBeGreaterThan(right!.y + right!.height);
  expect(news!.y + news!.height).toBeLessThan(730 * 1.5);

  // No note of their own yet: a line that opens the card.
  await expect(card(page, 'یادداشت‌های من')).toHaveCount(0);
  await page.getByRole('button', { name: 'یادداشت بازی ندارید' }).click();
  await expect(card(page, 'یادداشت‌های من')).toBeVisible();

  // The first answer of a row is on the row.
  const circular = waiting.getByRole('listitem').filter({ hasText: 'بخشنامهٔ ایمنی' });
  await circular.getByRole('button', { name: /^خواندم/ }).click();
  await expect(circular).toHaveCount(0);

  // The rest waits behind one button, and stays open once opened.
  const first = await order(page);
  expect(first).not.toContain('online');
  await page.getByRole('button', { name: /^کارت‌های بیشتر/ }).click();
  await expect(page.locator('[data-card="online"]')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-card="online"]')).toBeVisible();
  await context.close();
  await admin.close();
});

test('a colleague moves, hides and adds cards for themselves, and goes back to those of the role', async ({ browser }) => {
  const { admin, context, page } = await colleague(browser, 'home.arrange', 'مهتاب', 'it-expert');
  await context.request.post('/api/todos', { data: { title: 'یادداشت خانه', dueDate: today } });
  await page.addInitScript(() => localStorage.setItem('roya-portal:home-more', '1'));
  await page.goto('/#dashboard');
  await expect(page.locator('[data-card="todos"]')).toBeVisible();
  await expect(page.locator('[data-card="calendar"]')).toBeVisible();
  const start = await order(page);

  await page.getByRole('button', { name: 'چیدمان داشبورد' }).click();
  const form = page.getByRole('dialog', { name: 'چیدمان خانهٔ من' });
  // What the organisation fixed can be moved but not taken away.
  await expect(form.getByRole('button', { name: 'پنهان کردن منتظر من' })).toHaveCount(0);
  await form.getByRole('button', { name: 'پنهان کردن تقویم' }).click();
  for (let i = 0; i < 20 && (await form.getByRole('button', { name: 'بالا بردن یادداشت‌های من' }).isEnabled()); i++) await form.getByRole('button', { name: 'بالا بردن یادداشت‌های من' }).click();
  await form.getByRole('button', { name: 'ذخیره' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator('[data-card="calendar"]')).toHaveCount(0);
  await page.reload();
  await expect.poll(async () => (await order(page))[0]).toBe('todos');

  await page.getByRole('button', { name: 'چیدمان داشبورد' }).click();
  await expect(form.getByRole('button', { name: 'افزودن تقویم' })).toBeVisible();
  await form.getByRole('button', { name: 'چیدمان نقش من' }).click();
  await form.getByRole('button', { name: 'ذخیره' }).click();
  await expect.poll(() => order(page)).toEqual(start);
  await context.close();
  await admin.close();
});

test('the home page of one role is arranged in the settings', async ({ browser }) => {
  const { admin, context, page } = await colleague(browser, 'home.keeper', 'کاوه', 'warehouse-keeper');
  await page.goto('/#dashboard');
  await expect(card(page, 'خبرهای سازمان')).toBeVisible();

  const settings = await admin.newPage();
  await settings.goto('/#admin/dashboard');
  await settings.getByRole('button', { name: 'چیدمان خانهٔ هر نقش' }).click();
  await settings.getByRole('group', { name: 'چیدمان کدام نقش' }).getByRole('button', { name: 'میز انبار و بازرگانی' }).click();
  await settings.getByRole('button', { name: 'برداشتن خبرهای سازمان' }).click();
  await settings.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await expect(settings.getByText('تغییرها ذخیره شد.')).toBeVisible();
  // The open page follows by itself.
  await expect(card(page, 'خبرهای سازمان')).toHaveCount(0);
  await context.close();
  await admin.close();
});

test('on a phone the same cards are one column, with the answers in reach @mobile', async ({ browser }) => {
  const { admin, context } = await colleague(browser, 'home.phone', 'ترانه', 'sales-retail');
  const phone = await browser.newContext({ storageState: await context.storageState(), viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true });
  const page = await phone.newPage();
  await page.goto('/#dashboard');
  const waiting = card(page, 'منتظر من');
  await expect(waiting.getByRole('button', { name: /^خواندم/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect((await waiting.boundingBox())!.width).toBeGreaterThan(340);
  await phone.close();
  await context.close();
  await admin.close();
});

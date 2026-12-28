import { expect, test, type Browser, type Page } from '@playwright/test';
import moment from 'moment-jalaali';
import { endOldMenu, withParts } from './menu';

// «میز من» and «کار امروز من» come with one switch: the card on the first page says how much waits and names one
// thing, the desk is where it is answered, and everything else on the first page stays.

const today = moment().format('jYYYY/jMM/jDD');

async function colleague(browser: Browser, username: string, viewport = { width: 1366, height: 768 }) {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const added = await admin.request.post('/api/employees', {
    data: { username, firstName: 'میز', lastName: username, position: 'کارشناس', department: 'فناوری اطلاعات', role: 'employee' },
  });
  expect(added.ok(), await added.text()).toBe(true);
  const { temporaryPassword, employee } = await added.json();
  const context = await browser.newContext({ viewport });
  await context.request.post('/api/auth/login', { data: { username, password: temporaryPassword } });
  await context.request.post('/api/auth/change-password', { data: { currentPassword: temporaryPassword, newPassword: `${username}-Pass-123` } });
  return { id: employee.id as string, admin, context };
}

const card = (page: Page) => page.getByRole('region', { name: 'کار امروز من' });

test('the card on the first page leads to the desk, where the work is answered', async ({ browser }) => {
  const { id, admin, context } = await colleague(browser, 'desk.one');
  for (const [title, time] of [['جلسهٔ میز اول', '10:00'], ['جلسهٔ میز دوم', '15:00']])
    expect((await admin.request.post('/api/calendar_events', { data: { title, date: today, time, type: 'meeting', notify: false, targetUserIds: [id] } })).ok()).toBe(true);
  expect((await context.request.post('/api/todos', { data: { title: 'یادداشت میز', dueDate: today } })).ok()).toBe(true);

  const page = await context.newPage();
  await withParts(page, { off: ['roleHome', 'deskPage'], on: ['myDesk'] });
  await page.goto('/#dashboard');
  await expect(card(page)).toContainText('کار منتظر شماست');
  await expect(card(page)).toContainText('۲ جلسه امروز · ۱ یادداشت برای امروز');
  // In the place of the list; the other cards stay.
  await expect(page.getByRole('region', { name: 'منتظر من' })).toHaveCount(0);
  for (const name of ['یادداشت‌های من', 'آخرین اخبار و اطلاعیه‌ها']) await expect(page.getByRole('heading', { name })).toBeVisible();

  // Any place on the card opens the desk.
  await card(page).click({ position: { x: 300, y: 20 } });
  await expect(page).toHaveURL(/#work$/);
  await expect(page.getByRole('tab', { name: 'میز من' })).toHaveAttribute('aria-selected', 'true');
  for (const name of ['منتظر من', 'امروز و فردا', 'یادداشت‌های من']) await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'امروز و فردا' })).toContainText('جلسهٔ میز دوم');
  const waiting = page.getByRole('region', { name: 'منتظر من' });
  await waiting.getByRole('button', { name: 'خواندم: بخشنامهٔ ایمنی' }).click();
  await expect(waiting.getByText('بخشنامهٔ ایمنی')).toHaveCount(0);

  await waiting.getByRole('button', { name: 'همهٔ کارهای من' }).click();
  await expect(page).toHaveURL(/#work\/waiting$/);
  await expect(page.getByRole('tab', { name: /منتظر من/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'میز من' }).click();
  await expect(page).toHaveURL(/#work$/);
  await endOldMenu(page);
  await context.close();
  await admin.close();
});

test('on a quiet day the card is one line, and it works in the menu the colleague knows', async ({ browser }) => {
  const { admin, context } = await colleague(browser, 'desk.quiet', { width: 390, height: 844 });
  const page = await context.newPage();
  await withParts(page, { off: ['roleHome', 'deskPage', 'myWork'], on: ['myDesk'] });
  await page.route('**/api/inbox', (route) => route.fulfill({ json: { waiting: [], given: [], requests: [], missing: [], units: [] } }));
  await page.goto('/#dashboard');
  await expect(card(page)).toContainText('کاری منتظر شما نیست');
  expect((await card(page).boundingBox())!.height).toBeLessThan(90);
  await expect(page.getByRole('heading', { name: 'منتظر اقدام شما' })).toHaveCount(0);
  await card(page).getByRole('button', { name: 'میز من' }).click();
  await expect(page.getByRole('heading', { name: 'کار من', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'یادداشت‌های من', exact: true })).toBeVisible();
  // Nothing is wider than the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByRole('navigation', { name: 'منوی اصلی' }).getByRole('button', { name: 'کار من' })).toBeVisible();
  await endOldMenu(page);
  await context.close();
  await admin.close();
});

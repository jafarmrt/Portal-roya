import { expect, type Page, test } from '@playwright/test';
import pg from 'pg';

// «یک پیام صبح»: the reminders of a day in one notification, each line with its own link. The message itself is
// written by the scheduler (tests/morning.test.ts); here one is put in place, as it would be found in the morning.

async function morningFor(page: Page, title: string) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const client = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL ?? 'postgresql://portal:portal@localhost:5432/portal_e2e' });
  await client.connect();
  const items = [
    { title: `بخشنامهٔ ${title}`, message: 'مهلت تأیید امروز است.', type: 'announcement', linkTab: 'news' },
    { title: `سند ${title}`, message: 'موعد بازبینی رسیده است.', type: 'document', linkTab: 'documents' },
    { title: `انجام‌شدهٔ ${title}`, message: '', type: 'calendar', linkTab: 'calendar', done: true },
  ];
  await client.query("insert into notifications (user_id, title, message, type, items) values ($1, $2, '', 'morning', $3)", [user.id, title, JSON.stringify(items)]);
  await client.end();
}

test.describe('the morning message', () => {
  test.use({ storageState: 'e2e/.auth/employee.json' });

  test('opens each reminder from the bell and from the page', async ({ page }) => {
    const title = '۳ یادآوری رایانه';
    await morningFor(page, title);
    await page.goto('/#dashboard');
    await page.getByRole('button', { name: /^اعلان‌ها/ }).click();
    const inBell = page.getByRole('list', { name: title });
    await expect(inBell.getByRole('listitem')).toHaveCount(3);
    await inBell.getByRole('button', { name: `سند ${title}` }).click();
    await expect(page).toHaveURL(/#documents/);
    await expect(inBell).toHaveCount(0);

    await page.goto('/#notifications');
    const message = page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) }).first();
    await expect(message.getByText('مهلت تأیید امروز است.')).toBeVisible();
    // Opened from the bell, so it is read.
    await expect(message.getByRole('img', { name: 'خوانده نشده' })).toHaveCount(0);
    await message.getByRole('button', { name: `بخشنامهٔ ${title}` }).click();
    await expect(page).toHaveURL(/#news/);
  });

  test('one that was read stays read when an older list arrives after it', async ({ page }) => {
    const title = '۳ یادآوری دیررس';
    await morningFor(page, title);
    await page.goto('/#notifications');
    const message = page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) }).first();
    await expect(message.getByRole('img', { name: 'خوانده نشده' })).toHaveCount(1);

    // The page asks for the list again (its connection came back); the answer is written now and arrives late.
    let arrive = () => {};
    const late = new Promise<void>((resolve) => (arrive = resolve));
    let written = () => {};
    const wasWritten = new Promise<void>((resolve) => (written = resolve));
    await page.route('**/api/notifications', async (route) => {
      const response = await route.fetch();
      const body = await response.body();
      written();
      await late;
      await route.fulfill({ response, body });
    });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await wasWritten;
    await message.getByRole('button', { name: `سند ${title}` }).click();
    await expect(page).toHaveURL(/#documents/);
    const arrived = page.waitForResponse('**/api/notifications');
    arrive();
    await (await arrived).finished();
    await page.goto('/#notifications');
    await expect(message.getByText('مهلت تأیید امروز است.')).toBeVisible();
    await page.waitForTimeout(300);
    await expect(message.getByRole('img', { name: 'خوانده نشده' })).toHaveCount(0);
  });

  test('@mobile fits a phone', async ({ page }) => {
    const title = '۳ یادآوری گوشی';
    await morningFor(page, title);
    await page.goto('/#notifications');
    await expect(page.getByRole('main').getByRole('list', { name: title })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
});

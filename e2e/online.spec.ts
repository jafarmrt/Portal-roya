import { expect, test, type Browser } from '@playwright/test';
import { withAllCards, withOldHome } from './menu';

const asRole = async (browser: Browser, role: 'admin' | 'employee') => {
  const context = await browser.newContext({ storageState: `e2e/.auth/${role}.json` });
  return { context, page: await context.newPage() };
};

// «همکاران آنلاین» is on from the start: a small card in the dashboard's side column with everyone
// who has the portal open. Sara sends the administrator a flower; it waits in a small banner in the
// corner of his page (not in the notifications) until he closes it; he answers with one emoji, and that
// is where the exchange ends. There is nowhere to type.
test.describe('online colleagues and ready-made emoji', () => {
  test('a colleague sends a flower and gets one emoji back', async ({ browser }) => {
    const admin = await asRole(browser, 'admin');
    const sara = await asRole(browser, 'employee');
    await admin.page.goto('/#dashboard');
    await withOldHome(sara.page);
    await sara.page.goto('/#dashboard');

    const card = sara.page.getByRole('region', { name: /همکار آنلاین/ });
    const adminPhoto = card.getByRole('button', { name: /^مدیر سیستم،/ });
    await expect(adminPhoto).toBeVisible();
    // Narrow, in the side column next to the news.
    const box = await card.boundingBox();
    const news = await sara.page.getByRole('heading', { name: 'آخرین اخبار و اطلاعیه‌ها' }).boundingBox();
    expect(box!.x).toBeLessThan(news!.x);
    await expect(card.getByRole('textbox')).toHaveCount(0);

    await adminPhoto.click();
    await card.getByRole('button', { name: 'فرستادن تقدیم با گل' }).click();
    await expect(sara.page.getByText('🌹 برای مدیر سیستم فرستاده شد.')).toBeVisible();
    // The same colleague only once every few minutes.
    await adminPhoto.click();
    await expect(card).toContainText('دقیقهٔ دیگر می‌توانید دوباره بفرستید');

    const banner = admin.page.getByRole('region', { name: 'ایموجی‌های همکاران' });
    await expect(banner).toContainText('سارا احمدی برایتان 🌹 «تقدیم با گل» فرستاد.');
    // It stays: still there after a reload.
    await admin.page.reload();
    await expect(banner).toContainText('سارا احمدی برایتان 🌹 «تقدیم با گل» فرستاد.');
    await banner.getByRole('button', { name: 'پاسخ با تشکر به سارا احمدی' }).click();
    await expect(banner).toBeHidden();

    const reply = sara.page.getByRole('region', { name: 'ایموجی‌های همکاران' });
    await expect(reply).toContainText('مدیر سیستم در پاسخ برایتان 🙏 «تشکر» فرستاد.');
    // An answer cannot be answered; × closes it.
    await expect(reply.getByRole('button', { name: /^پاسخ با/ })).toHaveCount(0);
    await reply.getByRole('button', { name: 'بستن ایموجی مدیر سیستم' }).click();
    await expect(reply).toBeHidden();
    await sara.page.reload();
    await expect(sara.page.getByRole('heading', { name: 'آخرین اخبار و اطلاعیه‌ها' })).toBeVisible();
    await expect(reply).toBeHidden();

    await admin.context.close();
    await sara.context.close();
  });

  test('a list asked for before sending does not bring the emoji back', async ({ browser }) => {
    // Someone who has not been sent anything yet.
    const admin = await asRole(browser, 'admin');
    const account = { username: 'online.mina', firstName: 'مینا', lastName: 'حاضر' };
    const added = await admin.page.request.post('/api/employees', { data: { ...account, position: 'کارشناس', department: 'تولید', role: 'employee' } });
    expect(added.ok(), await added.text()).toBe(true);
    const mina = await browser.newContext();
    const { temporaryPassword } = await added.json();
    await mina.request.post('/api/auth/login', { data: { username: account.username, password: temporaryPassword } });
    await mina.request.post('/api/auth/change-password', { data: { currentPassword: temporaryPassword, newPassword: 'online.mina-Pass-123' } });
    const minaPage = await mina.newPage();
    await minaPage.goto('/#dashboard');

    const page = admin.page;
    await withAllCards(page);
    await page.goto('/#dashboard');
    const card = page.getByRole('region', { name: /همکار آنلاین/ });
    const photo = card.getByRole('button', { name: /^مینا حاضر،/ });
    await photo.click();

    // From here only this test asks for the list, not someone else who comes or goes.
    await page.evaluate(() => window.addEventListener('portal:presence', (e) => !(e instanceof CustomEvent) && e.stopImmediatePropagation(), { capture: true }));
    await page.waitForTimeout(1200);

    // The next answer of the list is held until the emoji has gone.
    let release = () => {};
    const sent = new Promise<void>((resolve) => (release = resolve));
    const held = new Promise<void>((resolve) => {
      void page.route(
        '**/api/presence',
        async (route) => {
          const response = await route.fetch();
          resolve();
          await sent;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
    });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('portal:presence')));
    await held;
    await card.getByRole('button', { name: 'فرستادن تقدیم با گل' }).click();
    await expect(page.getByText('🌹 برای مینا حاضر فرستاده شد.')).toBeVisible();
    const late = page.waitForResponse('**/api/presence');
    release();
    await (await late).finished();
    // Long enough for the page to take the answer in.
    await page.waitForTimeout(300);
    await photo.click();
    await expect(card).toContainText('دقیقهٔ دیگر می‌توانید دوباره بفرستید');

    await admin.context.close();
    await mina.close();
  });

  test('on a phone it is a thin bar that opens on tap @mobile', async ({ browser }) => {
    const admin = await asRole(browser, 'admin');
    const sara = await browser.newContext({ storageState: 'e2e/.auth/employee.json', ...test.info().project.use });
    const page = await sara.newPage();
    await withAllCards(page);
    await admin.page.goto('/#dashboard');
    await page.goto('/#dashboard');
    const card = page.getByRole('region', { name: /همکار آنلاین/ });
    await expect(card).toBeVisible();
    expect((await card.boundingBox())!.height).toBeLessThan(80);
    await expect(card.getByRole('button', { name: /^مدیر سیستم،/ })).toBeHidden();
    await card.getByRole('button', { name: /همکار آنلاین/ }).click();
    await expect(card.getByRole('button', { name: /^مدیر سیستم،/ })).toBeVisible();
    await admin.context.close();
    await sara.close();
  });
});

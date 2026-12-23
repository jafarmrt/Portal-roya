import { expect, test, type Browser } from '@playwright/test';
import moment from 'moment-jalaali';
import { withAllCards, withOldHome } from './menu';

const asRole = async (browser: Browser, role: 'admin' | 'employee') => {
  const context = await browser.newContext({ storageState: `e2e/.auth/${role}.json` });
  return { context, page: await context.newPage() };
};

// «یادداشت‌های من» is on from the start and sits in the dashboard's side column under «منتظر من».
// A colleague writes a note with a one-tap due date, adds a circular from the news page (a date is
// required), ticks a note off and takes it back with «برگردان», and finds the note in the calendar.
test.describe('personal to-do notes', () => {
  test.describe.configure({ mode: 'serial' });

  test('a colleague writes notes, adds a circular and ticks a note off', async ({ browser }) => {
    const { context, page } = await asRole(browser, 'employee');
    await withOldHome(page);
    await page.goto('/#dashboard');
    const card = page.getByRole('region', { name: 'یادداشت‌های من' });
    await expect(card).toContainText('فقط خودتان می‌بینید');

    // The apps come first; the two to-do cards head the narrow side column, next to the news.
    const systems = await page.getByRole('region', { name: 'سامانه‌های سازمان' }).boundingBox();
    const tasks = await page.getByRole('region', { name: 'منتظر من', exact: true }).boundingBox();
    const notes = await card.boundingBox();
    const news = await page.getByRole('heading', { name: 'آخرین اخبار و اطلاعیه‌ها' }).boundingBox();
    expect(systems!.y).toBeLessThan(tasks!.y);
    expect(tasks!.y).toBeLessThan(notes!.y);
    expect(notes!.width).toBeLessThan(systems!.width / 2);
    expect(notes!.x).toBeLessThan(news!.x);

    await card.getByRole('button', { name: 'یادداشت تازه' }).click();
    await card.getByRole('textbox', { name: 'عنوان یادداشت تازه' }).fill('تمدید بیمهٔ تکمیلی');
    // No due date, no note.
    await expect(card.getByRole('button', { name: 'افزودن' })).toBeDisabled();
    await card.getByRole('button', { name: 'امروز' }).click();
    await card.getByRole('button', { name: 'افزودن' }).click();
    const row = card.getByRole('checkbox', { name: 'انجام شد: تمدید بیمهٔ تکمیلی' });
    await expect(row).toBeVisible();
    await expect(card.getByRole('group', { name: 'امروز' })).toContainText('تمدید بیمهٔ تکمیلی');
    // Due today: a dot next to the page's name in the menu (only what waits on her has a number there).
    const menu = page.getByRole('navigation', { name: 'منوی اصلی' });
    await menu.getByRole('button', { name: /کار من/ }).click();
    await expect(menu.getByRole('menuitem', { name: /یادداشت‌های من/ })).toContainText('یادداشت برای امروز');
    await page.keyboard.press('Escape');

    // Starred, then postponed to tomorrow.
    await card.getByRole('button', { name: 'مهم: تمدید بیمهٔ تکمیلی' }).click();
    await expect(card.getByRole('button', { name: 'برداشتن ستارهٔ تمدید بیمهٔ تکمیلی' })).toBeVisible();
    await card.getByRole('button', { name: 'به تعویق انداختن تمدید بیمهٔ تکمیلی' }).click();
    await card.getByRole('button', { name: 'فردا' }).click();
    await expect(card.getByRole('group', { name: /این هفته|بعداً/ })).toContainText('تمدید بیمهٔ تکمیلی');

    await page.goto('/#news');
    await page.getByRole('button', { name: 'بخشنامهٔ ایمنی' }).first().click();
    const article = page.getByRole('dialog', { name: 'بخشنامهٔ ایمنی' });
    await article.getByRole('button', { name: 'افزودن به یادداشت‌های من' }).click();
    const form = page.getByRole('dialog', { name: 'افزودن به یادداشت‌های من' });
    await expect(form.getByLabel('چه کاری؟')).toHaveValue('مطالعه و تأیید: بخشنامهٔ ایمنی');
    await expect(form.getByRole('button', { name: 'افزودن', exact: true })).toBeDisabled();
    await form.getByRole('button', { name: 'امروز' }).click();
    await form.getByRole('button', { name: 'افزودن', exact: true }).click();
    await expect(form).toBeHidden();
    await expect(article.getByRole('button', { name: 'در یادداشت‌های من' })).toBeVisible();
    await article.getByRole('button', { name: 'بستن' }).last().click();

    // Ticked off by mistake and taken back, then ticked off for real.
    await page.goto('/#dashboard');
    await card.getByRole('checkbox', { name: 'انجام شد: تمدید بیمهٔ تکمیلی' }).click();
    await page.getByRole('button', { name: 'برگردان' }).click();
    await expect(card.getByRole('checkbox', { name: 'انجام شد: تمدید بیمهٔ تکمیلی' })).toBeVisible();
    await card.getByRole('checkbox', { name: 'انجام شد: تمدید بیمهٔ تکمیلی' }).click();
    await expect(card.getByRole('button', { name: /انجام‌شده‌ها/ })).toContainText('۱');
    await card.getByRole('button', { name: 'رفتن به خبر' }).click();
    await expect(page.getByRole('dialog', { name: 'بخشنامهٔ ایمنی' })).toBeVisible();

    // The circular's note shows in the calendar, for this person only.
    await page.goto('/#calendar');
    await page.getByRole('button', { name: 'هفته', exact: true }).click();
    await expect(page.getByRole('list', { name: 'برنامهٔ هفته' })).toContainText('مطالعه و تأیید: بخشنامهٔ ایمنی');
    await context.close();
  });

  test('the «یادداشت‌های من» page shows one card per day, with search, steps and the archive', async ({ browser }) => {
    const { context, page } = await asRole(browser, 'employee');
    const dueDate = moment().format('jYYYY/jMM/jDD');
    // Other tests give Sara roles, whose cards may come before this one.
    await withAllCards(page);
    await page.goto('/#dashboard');
    for (let i = 1; i <= 7; i++) {
      const res = await page.request.post('/api/todos', {
        data: { title: `کار شمارهٔ ${i}`, dueDate, ...(i === 1 ? { steps: [{ text: 'گام اول' }, { text: 'گام دوم' }] } : {}) },
      });
      expect(res.ok()).toBe(true);
    }
    await page.reload();
    // The dashboard card stays short and opens the page.
    const card = page.getByRole('region', { name: 'یادداشت‌های من' });
    await expect(card.getByRole('button', { name: /نمایش همه/ })).toBeVisible();
    await card.getByRole('button', { name: 'صفحهٔ یادداشت‌های من' }).click();
    await expect(page).toHaveURL(/#todos/);
    await expect(page.getByRole('heading', { name: 'یادداشت‌های من' })).toBeVisible();
    for (let i = 1; i <= 7; i++) await expect(page.getByRole('listitem', { name: `کار شمارهٔ ${i}` })).toBeVisible();

    // Steps are ticked on the card itself.
    const first = page.getByRole('listitem', { name: 'کار شمارهٔ 1', exact: true });
    await first.getByRole('checkbox', { name: 'گام اول' }).click();
    await expect(first.getByRole('checkbox', { name: 'گام اول' })).toBeChecked();
    await expect(first).toContainText('۱ از ۲ گام');

    await page.getByRole('searchbox', { name: 'جستجو در یادداشت‌ها' }).fill('گام دوم');
    await expect(page.getByRole('listitem', { name: /کار شمارهٔ/ })).toHaveCount(1);
    await page.getByRole('searchbox', { name: 'جستجو در یادداشت‌ها' }).fill('');

    // All of today's notes are in one card; a done note stays there, struck through, until archived.
    const day = page.getByRole('region', { name: /^کارهای امروز،/ });
    await expect(day.getByRole('listitem', { name: /کار شمارهٔ/ })).toHaveCount(7);
    await day.getByRole('checkbox', { name: 'انجام شد: کار شمارهٔ 7' }).click();
    await expect(day.getByRole('listitem', { name: 'کار شمارهٔ 7' })).toContainText('انجام شد');
    await day.getByRole('button', { name: 'بایگانی کار شمارهٔ 7' }).click();
    await expect(day.getByRole('listitem', { name: /کار شمارهٔ/ })).toHaveCount(6);

    // «آرشیو» keeps it, and it can come back to the page.
    await page.getByRole('button', { name: 'آرشیو', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'آرشیو یادداشت‌ها' })).toBeVisible();
    await page.getByRole('button', { name: 'برگرداندن کار شمارهٔ 7 از آرشیو' }).click();
    await expect(page.getByRole('listitem', { name: 'کار شمارهٔ 7' })).toHaveCount(0);
    await page.getByRole('button', { name: 'بازگشت به یادداشت‌های من' }).click();
    await expect(day.getByRole('listitem', { name: 'کار شمارهٔ 7' })).toContainText('انجام شد');

    // The dashboard card shows what was done today, and each note can be edited from there.
    await page.goto('/#dashboard');
    await card.getByRole('button', { name: /انجام‌شده‌های امروز/ }).click();
    await expect(card.getByRole('checkbox', { name: 'برگرداندن «کار شمارهٔ 7» به یادداشت‌های باز' })).toBeVisible();
    await card.getByRole('button', { name: 'ویرایش کار شمارهٔ 2' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await context.close();
  });

  test('quick clicks on one note all hold: a tick then «بایگانی», and two steps in a row', async ({ browser }) => {
    const { context, page } = await asRole(browser, 'employee');
    const dueDate = moment().add(3, 'day').format('jYYYY/jMM/jDD');
    await page.goto('/#dashboard');
    for (const data of [
      { title: 'یادداشت عجله‌ای', dueDate },
      { title: 'یادداشت دوگامی', dueDate, steps: [{ text: 'گام الف' }, { text: 'گام ب' }] },
    ]) {
      expect((await page.request.post('/api/todos', { data })).ok()).toBe(true);
    }
    // A slow connection: every change to a note takes most of a second to be saved.
    const refused: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/todos/') && res.status() >= 400) refused.push(`${res.request().method()} ${res.status()}`);
    });
    await page.route('**/api/todos/*', async (route) => {
      if (route.request().method() === 'PATCH') await new Promise((resolve) => setTimeout(resolve, 700));
      await route.continue();
    });
    await page.goto('/#todos');

    // Ticked, and archived before the tick was saved.
    const hasty = page.getByRole('listitem', { name: 'یادداشت عجله‌ای', exact: true });
    await hasty.getByRole('checkbox', { name: 'انجام شد: یادداشت عجله‌ای' }).click();
    await hasty.getByRole('button', { name: 'بایگانی یادداشت عجله‌ای' }).click();
    await expect(hasty).toHaveCount(0);

    // Two steps ticked one right after the other: the second does not undo the first.
    const steps = page.getByRole('listitem', { name: 'یادداشت دوگامی', exact: true });
    await steps.getByRole('checkbox', { name: 'گام الف' }).click();
    await steps.getByRole('checkbox', { name: 'گام ب' }).click();
    await expect(steps).toContainText('۲ از ۲ گام');
    await expect(steps.getByRole('checkbox', { name: 'گام الف' })).toBeChecked();
    await page.waitForTimeout(1800);
    expect(refused).toEqual([]);

    // What the server kept is the same.
    await page.unroute('**/api/todos/*');
    await page.reload();
    await expect(page.getByRole('listitem', { name: 'یادداشت دوگامی', exact: true })).toContainText('۲ از ۲ گام');
    await expect(page.getByRole('listitem', { name: 'یادداشت عجله‌ای', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'آرشیو', exact: true }).click();
    await expect(page.getByRole('button', { name: 'برگرداندن یادداشت عجله‌ای از آرشیو' })).toBeVisible();
    await context.close();
  });

  test('a list refreshed from the server while a tick is on its way does not take the tick back', async ({ browser }) => {
    const { context, page } = await asRole(browser, 'employee');
    const dueDate = moment().add(4, 'day').format('jYYYY/jMM/jDD');
    await page.goto('/#dashboard');
    const created = await page.request.post('/api/todos', { data: { title: 'یادداشت سه‌گامی', dueDate, steps: [{ text: 'گام یک' }, { text: 'گام دو' }, { text: 'گام سه' }] } });
    expect(created.ok()).toBe(true);
    const other = await page.request.post('/api/todos', { data: { title: 'یادداشت دیگری', dueDate } });
    expect(other.ok()).toBe(true);
    // Every change from the page takes a while to be saved.
    await page.route('**/api/todos/*', async (route) => {
      if (route.request().method() === 'PATCH') await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.continue();
    });
    await page.goto('/#todos');
    const note = page.getByRole('listitem', { name: 'یادداشت سه‌گامی', exact: true });
    await note.getByRole('checkbox', { name: 'گام یک' }).click();
    await expect(note).toContainText('۱ از ۳ گام');

    // Meanwhile another note changes (here from another tab): the page loads its list again from the
    // server, which does not know of the first tick yet.
    const reloaded = page.waitForResponse((res) => res.url().endsWith('/api/todos') && res.request().method() === 'GET');
    expect((await context.request.patch(`/api/todos/${(await other.json()).id}`, { data: { important: true } })).ok()).toBe(true);
    await reloaded;
    // Looked at straight away, as a quick next click would: the first tick is still being saved.
    await page.waitForTimeout(150);
    expect(await note.getByRole('checkbox', { name: 'گام یک' }).isChecked()).toBe(true);

    // The next tick starts from what is on screen, and both are kept.
    await note.getByRole('checkbox', { name: 'گام دو' }).click();
    await expect(note).toContainText('۲ از ۳ گام');
    await page.unroute('**/api/todos/*');
    await expect
      .poll(async () => ((await (await page.request.get('/api/todos')).json()) as { title: string; steps: { done: boolean }[] }[]).find((t) => t.title === 'یادداشت سه‌گامی')?.steps.map((s) => s.done), { timeout: 10_000 })
      .toEqual([true, true, false]);
    await context.close();
  });

  test('on a phone the buttons at the top stay clear of the title and its line', async ({ browser }) => {
    const context = await browser.newContext({ storageState: 'e2e/.auth/employee.json', viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto('/#todos');
    const line = await page.getByText('فقط خودتان می‌بینید').boundingBox();
    const count = await page.getByText(/یادداشت باز$/).boundingBox();
    for (const name of ['آرشیو', 'یادداشت تازه']) {
      const button = (await page.getByRole('main').getByRole('button', { name, exact: true }).first().boundingBox())!;
      for (const text of [line!, count!]) {
        const apart = button.x >= text.x + text.width || button.x + button.width <= text.x || button.y >= text.y + text.height || button.y + button.height <= text.y;
        expect(apart, `${name} covers the line under the title`).toBe(true);
      }
    }
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await context.close();
  });

  test('is gone everywhere once the administrator switches it off', async ({ browser }) => {
    const admin = await asRole(browser, 'admin');
    expect((await admin.page.request.put('/api/settings/features/todos', { data: { state: 'off' } })).ok()).toBe(true);
    const { context, page } = await asRole(browser, 'employee');
    await page.goto('/#dashboard');
    await expect(page.getByRole('region', { name: 'منتظر من', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'یادداشت‌های من' })).toHaveCount(0);
    await page.getByRole('navigation', { name: 'منوی اصلی' }).getByRole('button', { name: /کار من/ }).click();
    await expect(page.getByRole('menuitem', { name: /تقویم/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /یادداشت‌های من/ })).toHaveCount(0);
    await page.goto('/#todos');
    await expect(page.getByRole('heading', { name: 'یادداشت‌های من' })).toHaveCount(0);
    await context.close();
    expect((await admin.page.request.put('/api/settings/features/todos', { data: { state: 'on' } })).ok()).toBe(true);
    await admin.context.close();
  });
});

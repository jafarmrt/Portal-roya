import { expect, test, type Browser, type Page } from '@playwright/test';
import moment from 'moment-jalaali';
import { endOldMenu, withParts, withSteps } from './menu';

// The dashboard for everyone changes one step at a time: each switch adds its own card, or its own buttons, and
// leaves every other card where it was.

const today = moment().format('jYYYY/jMM/jDD');

async function colleague(browser: Browser, username: string, roleId: string, department = 'فناوری اطلاعات') {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const added = await admin.request.post('/api/employees', {
    data: { username, firstName: 'گام', lastName: 'به‌گام', position: 'کارشناس', department, role: 'employee' },
  });
  expect(added.ok(), await added.text()).toBe(true);
  const { temporaryPassword, employee } = await added.json();
  const given = await admin.request.post('/api/org/assignments', { data: { personIds: [employee.id], roleId, isPrimary: true } });
  expect(given.ok(), await given.text()).toBe(true);
  const context = await browser.newContext({ viewport: { width: 1536, height: 730 } });
  await context.request.post('/api/auth/login', { data: { username, password: temporaryPassword } });
  await context.request.post('/api/auth/change-password', { data: { currentPassword: temporaryPassword, newPassword: `${username}-Pass-123` } });
  return { id: employee.id as string, admin, context };
}

// Always there for these colleagues; what other tests bring and take away (notices, polls) is left out.
const ALWAYS = ['سامانه‌های سازمان', 'آخرین اخبار و اطلاعیه‌ها', 'معرفی همکاران جدید', 'تقویم سازمانی', 'منتظر من', 'یادداشت‌های من', 'همکار آنلاین', 'زادروز همکاران رویا'];
const STEPS = ['امروز و فردا', 'ابزار انبار و بازرگانی', 'واحد من', 'تارگت من', 'تارگت واحد', 'مسیر سال', 'پیگیری مشتریان'];

/** These cards as they stand on the page, the wide column before the side one, each from top to bottom. */
const headings = (page: Page) =>
  page.getByRole('main').evaluate(
    (main, names) =>
      [...main.querySelectorAll('h2, h3')]
        .map((h) => ({ name: names.find((n) => h.textContent!.includes(n)), box: h.getBoundingClientRect() }))
        .filter((h) => h.name && h.box.height > 0)
        .sort((a, b) => Number(b.box.left > innerWidth / 3) - Number(a.box.left > innerWidth / 3) || a.box.top - b.box.top)
        .map((h) => h.name),
    [...ALWAYS, ...STEPS],
  );

async function dashboard(context: Awaited<ReturnType<typeof colleague>>['context'], ...steps: string[]) {
  const page = await context.newPage();
  await withSteps(page, ...steps);
  await page.goto('/#dashboard');
  await expect(page.getByRole('heading', { name: 'آخرین اخبار و اطلاعیه‌ها' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'منتظر من' }).getByText('بخشنامهٔ ایمنی')).toBeVisible();
  await page.waitForLoadState('networkidle');
  return page;
}

test('a switch adds its own card to the dashboard and moves nothing else', async ({ browser }) => {
  const { id, admin, context } = await colleague(browser, 'steps.store', 'warehouse-keeper');
  // No other test looks at this desk.
  expect((await admin.request.put('/api/settings', { data: { desks: { warehouse: ['page:documents'] } } })).ok()).toBe(true);
  await admin.request.post('/api/calendar_events', { data: { title: 'جلسهٔ گام اول', date: today, time: '11:00', type: 'meeting', notify: false, targetUserIds: [id] } });
  const before = await dashboard(context);
  const plain = await headings(before);
  expect([...plain].sort()).toEqual([...ALWAYS].sort());
  await expect(before.getByRole('button', { name: 'خواندم: بخشنامهٔ ایمنی' })).toHaveCount(0);
  await endOldMenu(before);
  await before.close();

  for (const [step, name] of [['todayCard', 'امروز و فردا'], ['toolsCard', 'ابزار انبار و بازرگانی']]) {
    const page = await dashboard(context, step);
    await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
    const now = await headings(page);
    expect(now).toContain(name);
    expect(now.filter((h) => h !== name)).toEqual(plain);
    await endOldMenu(page);
    await page.close();
  }

  // Nobody's unit: the switch is on and nothing comes.
  const none = await dashboard(context, 'unitCard');
  expect(await headings(none)).toEqual(plain);
  await endOldMenu(none);
  await context.close();
  await admin.close();
});

test('the waiting card stays what it was and gets the button of the first answer', async ({ browser }) => {
  const { admin, context } = await colleague(browser, 'steps.reader', 'finance-expert');
  const page = await dashboard(context, 'waitingCard');
  const card = page.getByRole('region', { name: 'منتظر من' });
  await card.getByRole('button', { name: 'خواندم: بخشنامهٔ ایمنی' }).click();
  await expect(card.getByText('بخشنامهٔ ایمنی')).toHaveCount(0);
  await endOldMenu(page);
  await context.close();
  await admin.close();
});

test('with «هر برنامه یک جا» the week stands in the calendar alone, and the lists keep what needs an answer', async ({ browser }) => {
  const { id, admin, context } = await colleague(browser, 'steps.once', 'finance-expert');
  const event = async (title: string, rsvp: boolean) =>
    expect((await admin.request.post('/api/calendar_events', { data: { title, date: today, time: '11:00', type: 'meeting', notify: false, rsvp, targetUserIds: [id] } })).ok()).toBe(true);
  await event('جلسهٔ گام یک‌جا', false);
  await event('هم‌اندیشی گام یک‌جا', true);
  // The nearest course of all, so it is the one the course card would show.
  const course = await admin.request.post('/api/trainings', {
    data: { title: 'دورهٔ گام یک‌جا', instructor: 'مدرس', date: today, time: '08:00', duration: '', location: '', capacity: 5, description: 'شرح', category: 'مهارتی' },
  });
  expect(course.ok(), await course.text()).toBe(true);
  expect((await context.request.post(`/api/trainings/${(await course.json()).id}/enroll`)).ok()).toBe(true);

  const main = (page: Page) => page.getByRole('main');
  for (const on of [false, true]) {
    const page = await dashboard(context, 'waitingCard', ...(on ? ['homeOnce'] : []));
    const waiting = page.getByRole('region', { name: 'منتظر من' });
    // It asks for an answer, so it waits here either way.
    await expect(waiting.getByRole('button', { name: /^هم‌اندیشی گام یک‌جا/ }).first()).toBeVisible();
    await expect(waiting.getByRole('heading', { name: 'این هفته' })).toHaveCount(on ? 0 : 1);
    await expect(main(page).getByText('جلسهٔ گام یک‌جا', { exact: true })).toHaveCount(on ? 1 : 2);
    await expect(main(page).getByRole('heading', { name: 'دورهٔ گام یک‌جا' })).toHaveCount(on ? 0 : 1);
    await expect(main(page).getByRole('list', { name: 'برنامهٔ روزهای پیش رو' }).getByText('جلسهٔ گام یک‌جا')).toBeVisible();
    await endOldMenu(page);
    await page.close();
  }

  // The older list, without «کار من» and without buttons.
  const old = await context.newPage();
  await withParts(old, { off: ['roleHome', 'deskPage', 'myWork'], on: ['homeOnce'] });
  await old.goto('/#dashboard');
  const list = old.getByRole('region', { name: 'منتظر اقدام شما' });
  await expect(list.getByText('هم‌اندیشی گام یک‌جا')).toBeVisible();
  await expect(list.getByText('جلسهٔ گام یک‌جا', { exact: true })).toHaveCount(0);
  await expect(list.getByText('دورهٔ گام یک‌جا')).toHaveCount(0);

  // On a phone the calendar is open until it is folded away, and stays as it was left.
  await old.setViewportSize({ width: 390, height: 844 });
  const fold = old.getByRole('button', { name: 'تقویم', exact: true, expanded: true });
  await expect(old.getByRole('list', { name: 'برنامهٔ روزهای پیش رو' })).toBeVisible();
  await fold.first().click();
  await expect(old.getByRole('list', { name: 'برنامهٔ روزهای پیش رو' })).toBeHidden();
  await old.reload();
  await expect(old.getByRole('heading', { name: 'آخرین اخبار و اطلاعیه‌ها' })).toBeVisible();
  await expect(old.getByRole('list', { name: 'برنامهٔ روزهای پیش رو' })).toBeHidden();
  await endOldMenu(old);
  await context.close();
  await admin.close();
});

test('with «اندازه و چینش کارت‌ها» a colleague drags a card to its place and chooses how wide it is', async ({ browser }) => {
  const { admin, context } = await colleague(browser, 'steps.sizes', 'finance-expert');
  const page = await context.newPage();
  // The switch as it is for this colleague alone; what the server keeps is tried in tests/dashboardGrid.test.ts.
  let mine: { id: string; size: number }[] | null = null;
  const settings = async () => {
    const body = await (await context.request.get('/api/settings')).json();
    delete body.features.roleHome;
    return { ...body, features: { ...body.features, cardSizes: 'on' }, dashboardGrid: { everyone: null, mine } };
  };
  await page.route('**/api/settings', async (route) => route.fulfill({ json: await settings() }).catch(() => undefined));
  await page.route('**/api/settings/dashboard-grid', async (route) => {
    mine = route.request().postDataJSON().cards;
    await route.fulfill({ json: await settings() });
  });
  await page.goto('/#dashboard');
  const card = (id: string) => page.locator(`[data-card="${id}"]`);
  const box = async (id: string) => (await card(id).boundingBox())!;
  await expect(card('news')).toBeVisible();
  // Two thirds for the news, and beside it, on the right, what waits on the person.
  const [news, tasks] = [await box('news'), await box('myTasks')];
  expect(Math.abs(news.y - tasks.y)).toBeLessThan(2);
  expect(tasks.x).toBeGreaterThan(news.x + news.width);
  expect(news.width / tasks.width).toBeGreaterThan(1.9);

  await page.getByRole('button', { name: 'چیدمان داشبورد' }).click();
  const dialog = page.getByRole('dialog', { name: 'چیدمان داشبورد من' });
  const names = () => dialog.getByRole('list', { name: 'چینش کارت‌ها' }).getByRole('listitem').allTextContents();
  const before = await names();
  const [from, to] = [(await dialog.locator('[data-drag-id="news"]').boundingBox())!, (await dialog.locator('[data-drag-id="systems"]').boundingBox())!];
  await page.mouse.move(from.x + from.width / 2, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  expect((await names())[0]).toBe('آخرین اخبار و اطلاعیه‌ها');
  // The same with the keyboard, there and back.
  await dialog.getByRole('button', { name: 'جابه‌جایی آخرین اخبار و اطلاعیه‌ها' }).press('ArrowDown');
  expect((await names()).slice(0, 2)).toEqual(['سامانه‌ها', 'آخرین اخبار و اطلاعیه‌ها']);
  expect((await names()).sort()).toEqual(before.sort());
  await dialog.getByRole('radiogroup', { name: 'اندازهٔ آخرین اخبار و اطلاعیه‌ها' }).getByRole('radio', { name: 'تمام ردیف' }).click();
  await dialog.getByRole('button', { name: 'ذخیره' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await box('news')).width / (await box('systems')).width).toBeCloseTo(1, 1);
  expect((await box('news')).y).toBeLessThan((await box('myTasks')).y);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await context.close();
  await admin.close();
});

test('one page of the settings has the cards, their order and their switches', async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const page = await admin.newPage();
  await page.goto('/#admin/features');
  await page.getByRole('main').getByRole('button', { name: 'تنظیم صفحهٔ اول' }).click();
  await expect(page).toHaveURL(/#admin\/dashboard$/);

  // Nothing here is saved: other tests look at the same page.
  const cards = page.getByRole('list', { name: 'ترتیب کارت‌ها' });
  const target = cards.locator('[id="settings-feature.yearPathCard"]');
  await expect(target.getByRole('radio', { name: 'خاموش' })).toHaveAttribute('aria-checked', 'true');
  await expect(target.getByRole('button', { name: 'بالا بردن مسیر سال' })).toHaveCount(0);
  await target.getByRole('radio', { name: 'پیش‌نمایش' }).click();
  await expect(target.getByRole('radio', { name: 'پیش‌نمایش' })).toHaveAttribute('aria-checked', 'true');

  // It has a place among the others now, and moves over the card above it.
  const picture = page.getByRole('figure', { name: 'پیش‌نمایش روی کامپیوتر' });
  const place = async (name: string) => (await picture.textContent())!.indexOf(name);
  expect(await place('مسیر سال')).toBeGreaterThan(await place('یادداشت‌های من'));
  await target.getByRole('button', { name: 'بالا بردن مسیر سال' }).click();
  await expect.poll(async () => (await place('مسیر سال')) < (await place('یادداشت‌های من'))).toBe(true);

  // Switched off, a card leaves the page and keeps its place in the list.
  const birthdays = cards.getByRole('listitem').filter({ hasText: 'تولد همکاران' });
  await birthdays.getByRole('radio', { name: 'خاموش' }).click();
  await expect(picture).not.toContainText('تولد همکاران');
  await expect(birthdays).toBeVisible();
  await expect(page.getByRole('region', { name: 'تغییرهای ذخیره‌نشده' })).toBeVisible();
  await admin.close();
});

test('the home page by role is offered no more; where it was left on it is switched off and goes', async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const page = await admin.newPage();
  // Its state is this page's own: the other tests run on it at the same time.
  let state = 'preview';
  const withState = (body: { values: Record<string, unknown> }) => ({ ...body, values: { ...body.values, 'feature.roleHome': state } });
  await page.route('**/api/settings/centre', async (route) => {
    if (route.request().method() === 'GET') {
      const response = await route.fetch();
      return route.fulfill({ response, json: withState(await response.json()) });
    }
    const { changes } = route.request().postDataJSON() as { changes: { key: string; value: string }[] };
    expect(changes.map((c) => [c.key, c.value])).toEqual([['feature.roleHome', 'off']]);
    state = 'off';
    const saved = await (await page.request.get('/api/settings/centre')).json();
    return route.fulfill({ json: { saved: ['feature.roleHome'], failed: [], ...withState(saved) } });
  });
  await page.goto('/#admin/dashboard');
  const cards = page.locator('[id="settings-portal.dashboardCards"]');
  const roleHome = page.locator('[id="settings-feature.roleHome"]');
  const search = page.getByLabel('جستجو در تنظیمات');
  const found = page.getByRole('region', { name: 'نتیجهٔ جست‌وجو' });
  await expect(cards.getByText(/«خانهٔ تازه بر اساس نقش» در پیش‌نمایش است/)).toBeVisible();
  await search.fill('خانهٔ تازه بر اساس نقش');
  await expect(found.getByRole('button', { name: /خانهٔ تازه بر اساس نقش$/ })).toBeVisible();

  // It stays in sight until «خاموش» is saved.
  await roleHome.getByRole('radio', { name: 'خاموش' }).click();
  await expect(roleHome.getByText('ذخیره نشده')).toBeVisible();
  await page.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await expect(page.getByText('تغییرها ذخیره شد.')).toBeVisible();
  await expect(roleHome).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'چیدمان خانهٔ هر نقش' })).toHaveCount(0);
  await expect(found.getByRole('button', { name: /خانهٔ تازه بر اساس نقش$/ })).toHaveCount(0);
  await expect(cards.getByRole('radiogroup', { name: 'وضعیت امروز و فردا' })).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await admin.close();
});

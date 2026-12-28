import { expect, test, type Browser, type Page } from '@playwright/test';
import moment from 'moment-jalaali';
import { endOldMenu, withSteps } from './menu';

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

test('the settings keep these switches together, each saying what it changes', async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const page = await admin.newPage();
  await page.goto('/#admin/features');
  await expect(page.getByRole('heading', { name: 'صفحهٔ اول، قدم به قدم' })).toBeVisible();
  const target = page.locator('[id="settings-feature.yearPathCard"]');
  await expect(target.getByRole('radio', { name: 'خاموش' })).toHaveAttribute('aria-checked', 'true');
  // Chosen but not saved.
  await target.getByRole('radio', { name: 'پیش‌نمایش' }).click();
  await expect(target.getByRole('radio', { name: 'پیش‌نمایش' })).toHaveAttribute('aria-checked', 'true');
  await admin.close();
});

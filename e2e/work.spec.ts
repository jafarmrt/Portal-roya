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
          const title = digits(document.querySelector('[data-card="myTasks"] h2 + span')?.textContent);
          return menu !== '' && menu === title;
        }),
      )
      .toBe(true);
    await card.getByRole('button', { name: 'همهٔ کارهای من' }).click();
    await expect(page).toHaveURL(/#work$/);
    await expect(page.getByRole('tab', { name: /منتظر من/ })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: `رأی دادن: ${poll.title}` }).or(page.getByRole('listitem').filter({ hasText: poll.title }).getByRole('button').last()).first().click();
    await expect(page).toHaveURL(/#polls/);
    // The link opens the answer form once the page has loaded; it covers the menu until it is closed.
    const form = page.getByRole('dialog');
    await expect(form).toContainText(poll.title);
    await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);
    await mainMenu(page).getByRole('button', { name: /کار من/ }).click();
    await page.getByRole('menuitem', { name: /منتظر من/ }).click();
    await page.getByRole('tab', { name: /درخواست‌های من/ }).click();
    await expect(page).toHaveURL(/#work\/requests$/);
  });

  test('its settings are opened from the page itself', async ({ page }) => {
    await page.goto('/#work');
    await page.getByRole('button', { name: 'تنظیم «کار من»' }).click();
    const form = page.getByRole('dialog');
    await expect(form).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);
    await expect(page).toHaveURL(/#work$/);
  });

  test('pages are pinned to the top of the dashboard', async ({ page }) => {
    await page.goto('/#dashboard');
    const pins = page.getByRole('navigation', { name: 'صفحه‌های سنجاق‌شده' });
    // Nothing is pinned yet: the way in is with the arrangement of the home page.
    await page.getByRole('button', { name: 'چیدمان داشبورد' }).click();
    await page.getByRole('dialog', { name: 'چیدمان خانهٔ من' }).getByRole('button', { name: /^سنجاق کردن/ }).click();
    const form = page.getByRole('dialog', { name: 'صفحه‌های سنجاق‌شده' });
    await form.getByRole('region', { name: 'دانش' }).getByRole('button', { name: 'اسناد و فرم‌ها' }).click();
    await form.getByRole('region', { name: 'سازمان' }).getByRole('button', { name: 'دفتر تلفن' }).click();
    await form.getByRole('button', { name: 'بالا بردن دفتر تلفن' }).click();
    await form.getByRole('button', { name: 'ذخیره' }).click();
    await expect(pins.getByRole('button')).toHaveText(['دفتر تلفن', 'اسناد و فرم‌ها', '']);
    await pins.getByRole('button', { name: 'دفتر تلفن' }).click();
    await expect(page).toHaveURL(/#colleagues/);
  });

  test('the head of a unit has a desk in the menu, with their unit and what the administrator put there', async ({ browser }) => {
    const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
    const request = admin.request;
    // A colleague of the test's own, so no other test finds a desk in its menu.
    const username = 'unit-head-work';
    const added = await request.post('/api/employees', {
      data: { username, firstName: 'نرگس', lastName: 'میزدار', position: 'مدیر', department: 'فناوری اطلاعات', role: 'employee' },
    });
    expect(added.ok(), await added.text()).toBe(true);
    const { temporaryPassword, employee } = await added.json();
    // Until they head a unit they have no desk and no «واحد من», and its address opens their own list.
    const hers = await browser.newContext({});
    await hers.request.post('/api/auth/login', { data: { username, password: temporaryPassword } });
    await hers.request.post('/api/auth/change-password', { data: { currentPassword: temporaryPassword, newPassword: `${username}-Pass-123` } });
    const own = await hers.newPage();
    await own.goto('/#work/unit');
    await expect(own.getByRole('tab', { name: /منتظر من/ })).toHaveAttribute('aria-selected', 'true');
    await expect(own.getByRole('tab', { name: 'واحد من' })).toHaveCount(0);
    await expect(mainMenu(own).getByRole('button', { name: /میز/ })).toHaveCount(0);

    const unit = `/api/department_pages/${encodeURIComponent('فناوری اطلاعات')}`;
    expect((await request.put(unit, { data: { headId: employee.id } })).ok()).toBe(true);

    // The administrator adds a page to the desk of managers.
    const page = await admin.newPage();
    await page.goto('/#work/desks');
    const form = page.getByRole('dialog', { name: 'میزهای نقش در منو' });
    await form.getByRole('tab', { name: 'مدیریت' }).click();
    await form.getByRole('region', { name: 'سازمان' }).getByRole('button', { name: 'دفتر تلفن' }).click();
    await form.getByRole('button', { name: 'ذخیره' }).click();
    await expect(form).toHaveCount(0);

    // The menu follows a new role by itself.
    await mainMenu(own).getByRole('button', { name: 'میز مدیریت' }).click();
    const desk = own.getByRole('menu', { name: 'میز مدیریت' });
    await expect(desk.getByRole('menuitem', { name: 'دفتر تلفن' })).toBeVisible();
    await desk.getByRole('menuitem', { name: 'واحد من' }).click();
    await expect(own).toHaveURL(/#work\/unit$/);
    await expect(own.getByRole('tab', { name: 'واحد من' })).toHaveAttribute('aria-selected', 'true');
    await expect(own.getByText(/یادداشت‌های شخصی و حال‌وهوای همکاران به هیچ مدیری نشان داده نمی‌شود/)).toBeVisible();
    await hers.close();
    expect((await request.put(unit, { data: { headId: null } })).ok()).toBe(true);
    await admin.close();
  });
});

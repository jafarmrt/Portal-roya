import { expect, test, type Browser } from '@playwright/test';
import { workRow } from './menu';

const asRole = async (browser: Browser, role: 'admin' | 'employee') => {
  const context = await browser.newContext({ storageState: `e2e/.auth/${role}.json` });
  return { context, page: await context.newPage() };
};

// «کارهای ارجاعی»: the administrator hands a task to a colleague in the pilot group; she accepts it
// in «کار من», finishes it on the page, and the administrator sees it done.
test.describe('assigned tasks', () => {
  test('a task goes to a colleague, who accepts and finishes it', async ({ browser }) => {
    const admin = await asRole(browser, 'admin');
    // It starts in preview: Sara joins the pilot group first.
    const people = (await (await admin.page.request.get('/api/employees')).json()) as { id: string; username: string }[];
    const sara = people.find((p) => p.username === 'sara')!;
    expect((await admin.page.request.put('/api/settings/pilot', { data: { roles: [], userIds: [sara.id] } })).ok()).toBe(true);

    // From the phone book: «سپردن کار» on her card opens the form with her already chosen.
    await admin.page.goto('/#colleagues');
    await admin.page.getByRole('button', { name: 'سپردن کار به سارا احمدی', exact: true }).click();
    const fromCard = admin.page.getByRole('dialog', { name: 'سپردن کار به همکار' });
    await expect(fromCard.getByRole('button', { name: 'حذف سارا احمدی' })).toBeVisible();
    await fromCard.getByRole('button', { name: 'انصراف' }).click();
    await expect(fromCard).toBeHidden();

    await admin.page.goto('/#tasks');
    await expect(admin.page.getByRole('heading', { name: 'کارهای ارجاعی' })).toBeVisible();
    await admin.page.getByRole('button', { name: 'سپردن کار' }).first().click();
    const form = admin.page.getByRole('dialog', { name: 'سپردن کار به همکار' });
    await form.getByLabel(/به چه کسی/).fill('سارا');
    await form.getByRole('button', { name: /سارا احمدی/ }).click();
    await form.getByLabel('چه کاری؟').fill('گزارش فروش آبان');
    await form.getByRole('button', { name: 'فردا' }).click();
    await form.getByLabel('توضیح (اختیاری)').fill('نسخهٔ اکسل لازم است');
    await form.getByRole('button', { name: 'سپردن کار' }).click();
    await expect(form).toBeHidden();
    await admin.page.getByRole('tab', { name: /سپرده‌ام/ }).click();
    const given = admin.page.getByRole('article', { name: 'گزارش فروش آبان' });
    await expect(given).toContainText('منتظر پاسخ');

    const { context, page } = await asRole(browser, 'employee');
    await page.goto('/#dashboard');
    await expect(page.getByRole('region', { name: 'منتظر من' })).toContainText('گزارش فروش آبان');
    // The welcome line counts it too.
    await expect(page.getByText(/مورد منتظر شما/)).toBeVisible();
    await page.goto('/#work');
    const row = workRow(page, 'گزارش فروش آبان');
    await expect(row).toContainText('کار ارجاعی تازه');
    await row.getByRole('button', { name: 'می‌پذیرم: گزارش فروش آبان' }).click();
    await expect(row.getByRole('button', { name: /^می‌پذیرم/ })).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'انجام شد: گزارش فروش آبان' })).toBeVisible();

    // Tapping the title opens that task on its page.
    await row.getByRole('button', { name: 'گزارش فروش آبان', exact: true }).click();
    await expect(page).toHaveURL(/#tasks\//);
    const mine = page.getByRole('article', { name: 'گزارش فروش آبان' });
    await expect(mine).toContainText('نسخهٔ اکسل لازم است');
    await expect(mine).toContainText('پذیرفته شد');
    await mine.getByRole('button', { name: 'انجام شد' }).click();
    await mine.getByLabel('توضیح کوتاه').fill('فایل را ایمیل کردم');
    await mine.getByRole('button', { name: 'ثبت «انجام شد»' }).click();
    await expect(mine).toContainText('انجام شد');
    // A wrong tap is put back from the toast, then finished for real.
    await page.getByRole('button', { name: 'برگردان' }).click();
    await expect(mine.getByRole('button', { name: 'انجام شد' })).toBeVisible();
    await mine.getByRole('button', { name: 'انجام شد' }).click();
    await mine.getByLabel('توضیح کوتاه').fill('فایل را ایمیل کردم');
    await mine.getByRole('button', { name: 'ثبت «انجام شد»' }).click();
    await expect(mine.getByRole('button', { name: 'انجام شد' })).toBeHidden();
    await context.close();

    await expect(given).toContainText('انجام شد');
    await expect(given).toContainText('فایل را ایمیل کردم');
    await admin.context.close();
  });
});

import { expect, test, type Browser } from '@playwright/test';
import { toJalali } from '../shared/jalali';

const asRole = async (browser: Browser, role: 'admin' | 'employee') => {
  const context = await browser.newContext({ storageState: `e2e/.auth/${role}.json` });
  return { context, page: await context.newPage() };
};
const day = (offset: number) => toJalali(new Date(Date.now() + offset * 86_400_000));

// «صورت‌جلسات»: the administrator writes the minutes with an action for Sara; she approves them, the
// minutes become final, and she answers that the action is not done yet, with why and a new date.
test.describe('meeting minutes', () => {
  test('minutes are approved, made final and their action answered', async ({ browser }) => {
    const admin = await asRole(browser, 'admin');
    const people = (await (await admin.page.request.get('/api/employees')).json()) as { id: string; username: string }[];
    const sara = people.find((p) => p.username === 'sara')!;
    const me = people.find((p) => p.username === 'admin')!;
    expect((await admin.page.request.put('/api/settings/pilot', { data: { roles: [], userIds: [sara.id] } })).ok()).toBe(true);
    const created = await admin.page.request.post('/api/meetings', {
      data: {
        kind: 'internal',
        title: 'جلسهٔ هفتگی فروش',
        date: day(0),
        people: [{ employeeId: me.id }, { employeeId: sara.id }],
        items: [{ title: 'فروش', decisions: [{ text: 'گزارش فروش آبان آماده شود', followUp: true, owners: [{ kind: 'person', employeeId: sara.id, dueDate: day(3) }] }] }],
      },
    });
    expect(created.ok()).toBe(true);
    const meeting = (await created.json()) as { id: string; number: string };

    // The editor opens for a new meeting.
    await admin.page.goto('/#meetings');
    await expect(admin.page.getByRole('heading', { name: 'صورت‌جلسات' })).toBeVisible();
    await admin.page.getByRole('button', { name: 'جلسهٔ تازه' }).click();
    const editor = admin.page.getByRole('dialog', { name: 'جلسهٔ تازه' });
    await expect(editor.getByLabel('عنوان جلسه')).toBeVisible();
    await editor.getByRole('button', { name: 'انصراف' }).click();

    await admin.page.goto(`/#meetings/${meeting.id}`);
    const detail = admin.page.getByRole('dialog', { name: /صورت‌جلسهٔ/ });
    await detail.getByRole('button', { name: 'فرستادن برای تأیید حاضران' }).click();
    await expect(detail).toContainText('در انتظار تأیید حاضران');

    const { context, page } = await asRole(browser, 'employee');
    await page.goto('/#meetings');
    await page.getByRole('tab', { name: /جلسات/ }).click();
    await page.getByRole('button', { name: /جلسهٔ هفتگی فروش/ }).click();
    const hers = page.getByRole('dialog', { name: /صورت‌جلسهٔ/ });
    await hers.getByRole('button', { name: 'تأیید می‌کنم' }).click();
    await expect(hers).toContainText('۱ از ۱ نفر تأیید کرده‌اند');
    await hers.getByRole('button', { name: 'بستن' }).click();

    await admin.page.reload();
    await detail.getByRole('button', { name: 'نهایی کردن' }).click();
    await expect(detail.getByText('نهایی', { exact: true })).toBeVisible();

    await page.goto('/#meetings/mine');
    await page.getByRole('button', { name: 'پاسخ' }).click();
    const answer = page.getByRole('dialog', { name: 'این اقدام انجام شد؟' });
    await answer.getByRole('radio', { name: 'نه، انجام نشد' }).click();
    await answer.getByLabel('چرا انجام نشد؟').fill('داده‌های شعبه‌ها نرسیده است');
    await answer.getByRole('button', { name: 'ثبت پاسخ' }).click();
    await expect(answer).toBeHidden();
    await page.getByRole('button', { name: /سابقه/ }).click();
    await expect(page.getByText('داده‌های شعبه‌ها نرسیده است')).toBeVisible();
    await context.close();
    await admin.context.close();
  });
});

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
    await page.getByRole('tab', { name: /^جلسات/ }).click();
    await page.getByRole('button', { name: /جلسهٔ هفتگی فروش/ }).click();
    const hers = page.getByRole('dialog', { name: /صورت‌جلسهٔ/ });
    await hers.getByRole('button', { name: 'تأیید می‌کنم' }).click();
    await expect(hers).toContainText('۱ از ۱ نفر تأیید کرده‌اند');
    await hers.getByRole('button', { name: 'بستن' }).click();

    await admin.page.reload();
    // «نهایی کردن» asks first.
    admin.page.once('dialog', (dialog) => void dialog.accept());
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

  // A series meeting: the secretary invites, Sara answers on the invitation and finds it on her calendar.
  test('an invitation of a series meeting is answered and sits on the calendar', async ({ browser }) => {
    const admin = await asRole(browser, 'admin');
    const people = (await (await admin.page.request.get('/api/employees')).json()) as { id: string; username: string }[];
    const sara = people.find((p) => p.username === 'sara')!;
    const me = people.find((p) => p.username === 'admin')!;
    expect((await admin.page.request.put('/api/settings/pilot', { data: { roles: [], userIds: [sara.id] } })).ok()).toBe(true);
    const series = (await (await admin.page.request.post('/api/meetings/series', { data: { title: 'کمیتهٔ مدیریت', recurrence: 'weekly', startTime: '10:00', members: [{ employeeId: sara.id, role: 'attendee' }] } })).json()) as { id: string };
    const created = await admin.page.request.post('/api/meetings', {
      data: { kind: 'internal', title: 'کمیتهٔ مدیریت هفتهٔ آینده', date: day(1), startTime: '10:00', seriesId: series.id, agenda: 'مرور مصوبات قبل', people: [{ employeeId: me.id }, { employeeId: sara.id }] },
    });
    const meeting = (await created.json()) as { id: string };

    await admin.page.goto('/#meetings');
    await admin.page.getByRole('tab', { name: 'سری جلسات' }).click();
    await expect(admin.page.getByText('کمیتهٔ مدیریت', { exact: true })).toBeVisible();
    await admin.page.goto(`/#meetings/${meeting.id}`);
    const detail = admin.page.getByRole('dialog', { name: /صورت‌جلسهٔ/ });
    await detail.getByRole('button', { name: 'فرستادن دعوت' }).click();
    await expect(detail.getByRole('button', { name: 'فرستادن دوبارهٔ دعوت' })).toBeVisible();

    const { context, page } = await asRole(browser, 'employee');
    await page.goto(`/#meetings/${meeting.id}`);
    const hers = page.getByRole('dialog', { name: /صورت‌جلسهٔ/ });
    await expect(hers).toContainText('به این جلسه دعوت شده‌اید');
    await hers.getByRole('button', { name: 'شرکت می‌کنم' }).click();
    await expect(hers.getByRole('button', { name: 'شرکت می‌کنم' })).toHaveAttribute('aria-pressed', 'true');
    const calendar = (await (await page.request.get('/api/calendar_events')).json()) as { meetingId?: string; myRsvp: boolean | null }[];
    expect(calendar.find((e) => e.meetingId === meeting.id)?.myRsvp).toBe(true);
    await context.close();
    await admin.context.close();
  });

  // A signed scan goes to the private folder, and a correction of final minutes that takes an answered action
  // off them asks first and keeps the action with its answer.
  test('a scan is attached privately and a removed action keeps its answer', async ({ browser }) => {
    const admin = await asRole(browser, 'admin');
    const people = (await (await admin.page.request.get('/api/employees')).json()) as { id: string; username: string }[];
    const sara = people.find((p) => p.username === 'sara')!;
    const me = people.find((p) => p.username === 'admin')!;
    expect((await admin.page.request.put('/api/settings/pilot', { data: { roles: [], userIds: [sara.id] } })).ok()).toBe(true);
    const created = await admin.page.request.post('/api/meetings', {
      data: {
        kind: 'internal',
        title: 'جلسهٔ خرید تجهیزات',
        date: day(0),
        people: [{ employeeId: me.id }],
        // The administrator answers it too, so Sara's own list (in the test above) stays as it is.
        items: [{ title: 'خرید', decisions: [{ text: 'پیش‌فاکتور چاپگر گرفته شود', followUp: true, owners: [{ kind: 'person', employeeId: me.id, dueDate: day(3) }] }] }],
      },
    });
    const meeting = (await created.json()) as { id: string };
    expect((await admin.page.request.post(`/api/meetings/${meeting.id}/finalize`)).ok()).toBe(true);
    const mine = (await (await admin.page.request.get('/api/meetings/actions/mine')).json()) as { id: string; meeting: { id: string } }[];
    const action = mine.find((a) => a.meeting.id === meeting.id)!;
    expect((await admin.page.request.post(`/api/meetings/actions/${action.id}/answer`, { data: { done: true, note: 'پیش‌فاکتور رسید' } })).ok()).toBe(true);

    await admin.page.goto(`/#meetings/${meeting.id}`);
    const detail = admin.page.getByRole('dialog', { name: /صورت‌جلسهٔ/ });
    await detail.getByRole('button', { name: 'اصلاح' }).click();
    const editor = admin.page.getByRole('dialog', { name: /اصلاح صورت‌جلسهٔ/ });
    await editor.locator('input[type=file]').setInputFiles({ name: 'اسکن امضاشده.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 signed minutes') });
    await expect(editor.getByRole('link', { name: 'اسکن امضاشده.pdf' })).toBeVisible();
    // Taking a saved decision off asks first; the save then asks about its answered action.
    admin.page.once('dialog', (dialog) => void dialog.accept());
    await editor.getByRole('button', { name: 'حذف مصوبه' }).click();
    await editor.getByLabel(/دلیل اصلاح صورت‌جلسهٔ نهایی/).fill('خرید به جلسهٔ بعد رفت');
    const asked = new Promise<string>((resolve) => {
      admin.page.once('dialog', (dialog) => {
        resolve(dialog.message());
        void dialog.accept();
      });
    });
    await editor.getByRole('button', { name: 'ذخیره' }).click();
    expect(await asked).toContain('پیش‌فاکتور چاپگر');
    await expect(editor).toBeHidden();

    const removed = detail.getByRole('region', { name: 'اقدام‌های برداشته‌شده' });
    await expect(removed).toContainText('پیش‌فاکتور چاپگر گرفته شود');
    await expect(removed).toContainText('پیش‌فاکتور رسید');
    const href = await detail.getByRole('link', { name: 'اسکن امضاشده.pdf' }).getAttribute('href');
    expect(href).toMatch(/^\/api\/meetings\/files\//);
    expect((await admin.page.request.get(href!)).status()).toBe(200);
    // Sara is not in this meeting, so its files are not hers to open.
    const { context, page } = await asRole(browser, 'employee');
    expect((await page.request.get(href!)).status()).toBe(404);
    await context.close();
    await admin.context.close();
  });

  // An action already late when the minutes become final gets a fresh date; changing it in «پیگیری مصوبات»
  // keeps the date unless another is picked.
  test('a late action gets a fresh date at finalize and keeps it on a change', async ({ browser }) => {
    const admin = await asRole(browser, 'admin');
    const people = (await (await admin.page.request.get('/api/employees')).json()) as { id: string; username: string }[];
    const me = people.find((p) => p.username === 'admin')!;
    const created = await admin.page.request.post('/api/meetings', {
      data: {
        kind: 'internal',
        title: 'جلسهٔ بودجهٔ انبار',
        date: day(-10),
        people: [{ employeeId: me.id }],
        items: [{ title: 'انبار', decisions: [{ text: 'برآورد هزینهٔ قفسه‌بندی تازه', followUp: true, owners: [{ kind: 'person', employeeId: me.id, dueDate: day(-3) }] }] }],
      },
    });
    const meeting = (await created.json()) as { id: string };
    expect((await admin.page.request.post(`/api/meetings/${meeting.id}/finalize`)).ok()).toBe(true);
    const mine = (await (await admin.page.request.get('/api/meetings/actions/mine')).json()) as { id: string; dueDate: string; lateDays: number; meeting: { id: string } }[];
    const action = mine.find((a) => a.meeting.id === meeting.id)!;
    expect(action.dueDate > day(0)).toBe(true);
    expect(action.lateDays).toBe(0);

    await admin.page.goto('/#meetings/followup');
    const row = admin.page.locator('div', { hasText: 'برآورد هزینهٔ قفسه‌بندی تازه' }).filter({ has: admin.page.getByRole('button', { name: 'تغییر' }) }).last();
    await row.getByRole('button', { name: 'تغییر' }).click();
    const manage = admin.page.getByRole('dialog', { name: 'تغییر اقدام' });
    await expect(manage).toContainText('موعد همان می‌ماند.');
    await manage.getByRole('radio', { name: 'لغو اقدام' }).click();
    await manage.getByLabel('دلیل').fill('قفسه‌بندی به سال بعد رفت');
    await manage.getByRole('button', { name: 'ثبت' }).click();
    await expect(manage).toBeHidden();
    const after = (await (await admin.page.request.get('/api/meetings/actions?status=all')).json()) as { id: string; status: string; dueDate: string }[];
    expect(after.find((a) => a.id === action.id)).toMatchObject({ status: 'cancelled', dueDate: action.dueDate });
    await admin.context.close();
  });
});

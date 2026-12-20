import { expect, test } from '@playwright/test';
import { toJalali } from '../shared/jalali';

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 86_400_000));

// The TV of the meeting room: it opens #screen with no account, the secretary types its code in the
// meeting's «صفحهٔ بزرگ», and from then on it shows the agenda, the topic being discussed and the actions.
test.describe('meeting room screen', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('pairs by code and follows the secretary’s remote', async ({ page, browser }) => {
    const people = (await (await page.request.get('/api/employees')).json()) as { id: string; username: string }[];
    const me = people.find((p) => p.username === 'admin')!;
    const sara = people.find((p) => p.username === 'sara')!;
    // «صورت‌جلسات» is in preview: Sara joins the pilot group so an action can be hers (as in meetings.spec.ts).
    expect((await page.request.put('/api/settings/pilot', { data: { roles: [], userIds: [sara.id] } })).ok()).toBe(true);
    const created = await page.request.post('/api/meetings', {
      data: {
        kind: 'internal',
        title: 'جلسهٔ هماهنگی تولید',
        date: day(0),
        startTime: '10:00',
        place: 'اتاق جلسات طبقهٔ دوم',
        agenda: 'مرور برنامهٔ تولید دی‌ماه',
        people: [{ employeeId: me.id }, { employeeId: sara.id }],
        items: [
          { title: 'برنامهٔ تولید', decisions: [{ text: 'برنامهٔ تولید دی‌ماه نهایی شود', followUp: true, owners: [{ kind: 'person', employeeId: sara.id, dueDate: day(4) }] }] },
          { title: 'خرید مواد اولیه', decisions: [] },
        ],
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const meeting = (await created.json()) as { id: string };

    const tv = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 720 } });
    const screen = await tv.newPage();
    await screen.goto('/#screen');
    const shown = screen.getByText(/^[۰-۹]{4}$/);
    await expect(shown).toBeVisible();
    await expect(screen.getByText(/صورت‌جلسات ← جلسه ← صفحهٔ بزرگ/)).toBeVisible();
    const digits = (await shown.innerText()).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

    await page.goto(`/#meetings/${meeting.id}`);
    const detail = page.getByRole('dialog', { name: /صورت‌جلسهٔ/ });
    await detail.getByRole('button', { name: 'صفحهٔ بزرگ' }).click();
    const remote = page.getByRole('dialog', { name: 'صفحهٔ بزرگ اتاق جلسه' });
    await remote.getByLabel('کد صفحهٔ بزرگ').fill(digits);
    await remote.getByRole('button', { name: 'وصل کن' }).click();
    await expect(remote.getByText('۱ صفحه این جلسه را نشان می‌دهد.')).toBeVisible();

    await expect(screen.getByRole('heading', { name: 'جلسهٔ هماهنگی تولید' })).toBeVisible();
    await expect(screen.getByRole('heading', { name: 'دستور جلسه' })).toBeVisible();
    await expect(screen.getByText('خرید مواد اولیه')).toBeVisible();
    if (process.env.SHOT_DIR) await screen.screenshot({ path: `${process.env.SHOT_DIR}/meeting-screen-agenda.png` });

    // The topic being discussed, then this meeting's actions.
    await remote.getByRole('button', { name: /۱\. برنامهٔ تولید/ }).click();
    await expect(screen.getByText('در حال بحث')).toBeVisible();
    await remote.getByRole('button', { name: /موضوع در حال بحث/ }).click();
    await expect(screen.getByText('موضوع ۱ از ۲')).toBeVisible();
    await expect(screen.getByText('برنامهٔ تولید دی‌ماه نهایی شود')).toBeVisible();
    if (process.env.SHOT_DIR) await screen.screenshot({ path: `${process.env.SHOT_DIR}/meeting-screen-topic.png` });
    await remote.getByRole('button', { name: /اقدام‌های این جلسه/ }).click();
    await expect(screen.getByRole('heading', { name: 'اقدام‌های این جلسه' })).toBeVisible();
    if (process.env.SHOT_DIR) await screen.screenshot({ path: `${process.env.SHOT_DIR}/meeting-screen-actions.png` });
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/meeting-screen-remote.png` });

    // Disconnected, the TV shows a new code.
    await remote.getByRole('button', { name: 'جدا کردن صفحه‌ها' }).click();
    await expect(screen.getByText(/^[۰-۹]{4}$/)).toBeVisible();
    await tv.close();
  });
});

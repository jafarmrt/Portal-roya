import { expect, test } from '@playwright/test';

// «اداری و منابع انسانی»، «ویژهٔ مدیران»: the admin is a deputy and the HR manager here, so a unit training
// they send signs itself at both steps; the form, its chain preview and the finished case are drawn in the page.
test.describe('managers’ forms', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });
  // The second test publishes a new version of the form the first one sends.
  test.describe.configure({ mode: 'serial' });

  test('a unit training from the catalog to the finished case', async ({ page }) => {
    const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
    // The plans stay, for hr-insurance.spec.ts may run at the same time; so do the finance roles, left out here.
    const saved = await page.request.put('/api/hr/settings', {
      data: {
        org: { deputies: [{ id: 'e2e-sales', title: 'معاونت فروش', personId: me.user.id, departments: ['فروش'] }], hrManagerIds: [me.user.id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3, insurancePlans: ['طرح ۱', 'طرح ۲'] },
      },
    });
    expect(saved.ok()).toBe(true);

    await page.goto('/#hr');
    await page.getByRole('tab', { name: 'درخواست تازه' }).click();
    await expect(page.getByRole('heading', { name: 'ویژهٔ مدیران' })).toBeVisible();
    for (const name of ['جابه‌جایی همکار', 'تعیین یا تغییر حقوق', 'تسویه‌حساب', 'تحویل کار']) await expect(page.getByRole('button', { name })).toBeVisible();
    await page.getByRole('button', { name: 'آموزش واحدی' }).click();
    const form = page.getByRole('dialog', { name: 'آموزش واحدی' });
    await form.getByLabel('واحد درخواست‌کننده').selectOption('فروش');
    await form.getByLabel('عنوان آموزش درخواستی').fill('مذاکرهٔ فروش');
    await form.getByLabel('تشریح مسئله / علت نیاز به آموزش').fill('افت قراردادهای تازه');
    await expect(form.getByText('با ارسال شما امضا می‌شود').first()).toBeVisible();
    await form.getByRole('button', { name: 'ارسال' }).click();

    const opened = page.getByRole('dialog', { name: /آموزش واحدی فروش/ });
    await expect(opened.getByText('تأیید شد').first()).toBeVisible();
    await expect(opened.getByRole('cell', { name: 'مذاکرهٔ فروش' })).toBeVisible();
    await opened.getByRole('button', { name: 'بستن' }).last().click();

    await page.getByRole('tab', { name: 'درخواست‌های من' }).click();
    await expect(page.getByRole('heading', { name: 'فرم‌های مدیران' })).toBeVisible();

    await page.goto('/#admin/roles');
    await expect(page.getByRole('heading', { name: 'نقش‌های سازمانی' })).toBeVisible();
  });

  test('«اجرا» is added in the form builder; an approved training then waits to be planned', async ({ page }) => {
    await page.goto('/#hr/forms-training');
    await page.getByRole('button', { name: 'مسیر تأیید' }).or(page.getByRole('tab', { name: 'مسیر تأیید' })).first().click();
    await page.getByRole('button', { name: 'اجرا پس از تأیید' }).click();
    await expect(page.getByLabel('از چه روزی منتظر او باشد؟')).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/builder.png`, fullPage: true });
    await page.getByRole('button', { name: 'انتشار' }).click();
    const publish = page.getByRole('dialog', { name: /انتشار نسخهٔ/ });
    await publish.getByRole('radio', { name: /^همه/ }).check();
    await publish.getByRole('button', { name: 'منتشر شود' }).click();
    await expect(page.getByText('برای همه منتشر شد.')).toBeVisible();

    const sent = await page.request.post('/api/hr/cases', { data: { form: 'training', data: { department: 'فروش', items: [{ title: 'اکسل پیشرفته', reason: 'گزارش‌های ماهانه', people: 'کارشناسان فروش' }] } } });
    const { id } = (await sent.json()) as { id: string };
    await page.goto(`/#hr/case-${id}`);
    const opened = page.getByRole('dialog', { name: /آموزش واحدی فروش/ });
    await expect(opened.getByText('تأیید شد، منتظر اجرا').first()).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/training.png` });
    await opened.getByRole('button', { name: 'ساختن دوره' }).click();
    const course = page.getByRole('dialog', { name: 'تعریف دوره یا کارگاه آموزشی' });
    await expect(course.getByLabel('عنوان دوره')).toHaveValue('اکسل پیشرفته');
    await course.getByRole('button', { name: 'انصراف' }).click();
    // Back on the request, where it is marked as planned.
    await opened.getByRole('button', { name: 'برنامه‌ریزی شد' }).click();
    await expect(opened.getByText('آموزش برنامه‌ریزی شد.')).toBeVisible();
  });

  test('a leaving file: the clearance is sent from it and shows where it stands', async ({ page }) => {
    const r = page.request;
    const me = ((await (await r.get('/api/auth/me')).json()) as { user: { id: string } }).user.id;
    const one = [me];
    expect((await r.put('/api/settings/features/leavingFile', { data: { state: 'preview' } })).ok()).toBe(true);
    expect((await r.put('/api/hr/cases/settings', { data: { treasuryIds: one, warehouseIds: one, itIds: one, assetsIds: one, psychologistIds: [], committeeIds: one } })).ok()).toBe(true);
    const people = (await (await r.get('/api/employees')).json()) as { id: string; isActive: boolean; firstName: string; lastName: string; department: string }[];
    const leaver = people.find((p) => p.isActive && p.id !== me)!;
    const name = `${leaver.firstName} ${leaver.lastName}`;
    expect((await r.put(`/api/department_pages/${encodeURIComponent(leaver.department)}`, { data: { headId: me, about: '' } })).ok()).toBe(true);
    const { org } = (await (await r.get('/api/hr/settings')).json()) as { org: Record<string, unknown> };
    expect((await r.put('/api/hr/settings', { data: { org: { ...org, financeManagerIds: one, paymentIds: one, ceoIds: one } } })).ok()).toBe(true);
    const sent = await r.post('/api/hr/cases', { data: { form: 'exit', subjectId: leaver.id, data: { jobTitle: 'کارشناس', lastDay: '1405/12/01' } } });
    const { id } = (await sent.json()) as { id: string };

    await page.goto('/#hr');
    await page.getByRole('button', { name: 'خروج همکاران' }).click();
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await expect(page.getByRole('heading', { name: `پروندهٔ خروج ${name}` })).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/leaving.png`, fullPage: true });
    await page.getByRole('region', { name: 'تحویل کار' }).getByRole('button', { name: 'فرستادن تحویل کار' }).click();
    const form = page.getByRole('dialog', { name: 'تحویل کار' });
    await expect(form.getByText(name)).toBeVisible();
    await form.getByRole('button', { name: 'انصراف' }).click();
    await page.getByRole('region', { name: 'تسویه‌حساب' }).getByRole('button', { name: 'دیدن فرم' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'بستن' }).last().click();
    await page.getByRole('button', { name: 'همهٔ پرونده‌ها' }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/leaving-list.png`, fullPage: true });
    // The colleague stays: the other tests use them.
    expect((await r.post(`/api/hr/cases/${id}/cancel`, { data: { comment: 'آزمایش' } })).ok()).toBe(true);
    await expect(page.getByText('پروندهٔ خروج بازی نیست.')).toBeVisible();
  });
});

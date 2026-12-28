import { expect, test } from '@playwright/test';

// A payment recorded in finance is corrected with a reason: a row of the advance list the bank sent back, and
// the document number of a mission's advance. The administrator holds every role here.
test.use({ storageState: 'e2e/.auth/admin.json' });

test('finance takes back a row that was not paid and corrects a document number', async ({ page, playwright, baseURL }) => {
  const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
  const id = me.user.id;
  const json = async (res: Awaited<ReturnType<typeof page.request.post>>) => {
    expect(res.ok(), await res.text()).toBe(true);
    return (await res.json()) as { id: string; temporaryPassword: string };
  };
  // The same roles and settings as the other specs of this section, which may run at the same time.
  await json(
    await page.request.put('/api/hr/settings', {
      data: {
        org: { hrManagerIds: [id], financeManagerIds: [id], paymentIds: [id], ceoIds: [id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 0, insurancePlans: ['طرح ۱', 'طرح ۲'] },
      },
    }),
  );
  await json(await page.request.put('/api/settings/features/hrServices', { data: { state: 'on' } }));

  // Two colleagues of their own for this test, so the lists of the other specs stay as they are; not in «فروش»,
  // whose people e2e/news.spec.ts counts.
  const ids: string[] = [];
  for (const [i, lastName] of ['امینی', 'بهرامی'].entries()) {
    const username = `payfix${i}`;
    const made = await json(await page.request.post('/api/employees', { data: { username, firstName: 'نیلوفر', lastName, position: 'کارشناس', department: 'فناوری اطلاعات', role: 'employee' } }));
    const colleague = await playwright.request.newContext({ baseURL });
    await json(await colleague.post('/api/auth/login', { data: { username, password: made.temporaryPassword } }));
    await json(await colleague.post('/api/auth/change-password', { data: { currentPassword: made.temporaryPassword, newPassword: 'Payfix-pass-123' } }));
    const r = await json(await colleague.post('/api/hr/requests', { data: { form: 'advance', amount: 20_000_000, month: '1405/10', deductMonth: '1405/10', note: '' } }));
    await json(await page.request.post(`/api/hr/requests/${r.id}/decision`, { data: { decision: 'approve' } }));
    ids.push(r.id);
    await colleague.dispose();
  }
  const list = await json(await page.request.post('/api/hr/batches', { data: { ids } }));
  await json(await page.request.post(`/api/hr/batches/${list.id}/approve`, { data: {} }));

  await page.goto(`/#hr/list-${list.id}`);
  const dialog = page.getByRole('dialog', { name: /فهرست/ });
  await dialog.getByLabel('شمارهٔ سند در راهکاران (اختیاری)').fill('۷۰۱');
  await dialog.getByRole('button', { name: 'واریز نشد: نیلوفر امینی' }).click();
  await dialog.getByLabel('علت واریز نشدن نیلوفر امینی').fill('شمارهٔ حساب اشتباه است');
  await dialog.getByRole('button', { name: 'واریز شد، جز ۱ ردیف' }).click();
  await expect(dialog.getByText('۱ ردیف مانده')).toBeVisible();
  await expect(dialog.getByRole('row', { name: /نیلوفر امینی/ })).toContainText('شمارهٔ حساب اشتباه است');

  // The document number of what was paid is corrected.
  const paid = dialog.getByRole('region', { name: 'واریزهای ثبت‌شده' });
  await paid.getByRole('button', { name: 'اصلاح تاریخ یا سند' }).click();
  await paid.getByLabel('شمارهٔ سند درست').fill('۷۰۲');
  await paid.getByRole('button', { name: 'ثبت اصلاح' }).click();
  await expect(paid.getByText('علت را بنویسید.')).toBeVisible();
  await paid.getByLabel('علت').fill('سند دیگری بود');
  await paid.getByRole('button', { name: 'ثبت اصلاح' }).click();
  await expect(paid.getByText('سند ۷۰۲')).toBeVisible();

  // The other row was sent back by the bank after all.
  await dialog.getByRole('button', { name: 'ثبت واریز نشدن: نیلوفر بهرامی' }).click();
  const row = dialog.getByRole('row', { name: /واریز نیلوفر بهرامی انجام نشد/ });
  await row.getByLabel('علت').fill('بانک برگشت زد');
  await row.getByRole('button', { name: 'واریز نشد' }).click();
  await expect(dialog.getByText('«بانک برگشت زد»', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'واریز شد', exact: true })).toBeVisible();

  // A mission's advance: recorded by mistake, so it waits for payment again.
  const mission = await json(
    await page.request.post('/api/hr/requests', {
      data: { form: 'mission', destination: 'زنجان', purpose: 'بازدید', fromDate: '1405/01/10', toDate: '1405/01/12', costs: [{ title: 'اقامت', basis: '', amount: 5_000_000, note: '' }] },
    }),
  );
  await page.goto(`/#hr/${mission.id}`);
  const trip = page.getByRole('dialog', { name: /زنجان/ });
  await trip.getByLabel('شمارهٔ سند در راهکاران (اختیاری)').fill('۸۰۱');
  await trip.getByRole('button', { name: 'پرداخت شد' }).click();
  await trip.getByRole('button', { name: 'برگرداندن ثبت' }).click();
  await trip.getByLabel('علت', { exact: true }).fill('هنوز پرداخت نشده');
  await trip.getByRole('button', { name: 'برگرداندن ثبت' }).last().click();
  await expect(trip.getByRole('heading', { name: 'ثبت پرداخت مساعده' })).toBeVisible();
  await expect(trip.getByRole('list', { name: 'تاریخچه' })).toContainText('هنوز پرداخت نشده');

  // With «پرداخت‌ها» on, finance has the list and the mission in one tab, and pays from there.
  await page.route('**/api/settings', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.features) body.features.paymentsList = 'on';
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/#hr/list');
  await page.reload();
  await page.getByRole('tab', { name: /پرداخت‌ها/ }).click();
  const waiting = page.getByRole('region', { name: 'منتظر شما' });
  await expect(waiting.getByRole('button', { name: /فهرست .* مساعده/ }).first()).toBeVisible();
  await waiting.getByRole('button', { name: /مساعدهٔ مأموریت .*زنجان/ }).click();
  await trip.getByLabel('شمارهٔ سند در راهکاران (اختیاری)').fill('۸۰۲');
  await trip.getByRole('button', { name: 'پرداخت شد' }).click();
  await trip.getByRole('button', { name: 'بستن' }).last().click();
  await page.getByRole('searchbox', { name: 'جست‌وجو در پرداخت‌شده‌ها' }).fill('802');
  await expect(page.getByRole('region', { name: 'پرداخت‌شده' }).getByRole('button', { name: /زنجان/ })).toContainText('سند ۸۰۲');
});

import { expect, test } from '@playwright/test';

// «اداری و منابع انسانی» 2-ب: after the trip the colleague reports the real costs in the request itself, and
// finance settles the difference with the advance. The administrator holds every role here, so the
// approvals they would sign for themselves pass on, and only their own steps (pay, receive, report,
// settle) are left.
test.use({ storageState: 'e2e/.auth/admin.json' });

test('a mission is settled after the trip: the report, then finance', async ({ page }) => {
  const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
  const id = me.user.id;
  // All of the settings are saved at once: the plans stay, for hr-insurance.spec.ts may run at the same time.
  const saved = await page.request.put('/api/hr/settings', {
    data: {
      org: { deputies: [], hrManagerIds: [id], financeManagerIds: [id], paymentIds: [id], ceoIds: [id] },
      hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 0, insurancePlans: ['طرح ۱', 'طرح ۲'] },
    },
  });
  expect(saved.ok()).toBe(true);
  const created = await (
    await page.request.post('/api/hr/requests', {
      data: {
        form: 'mission',
        destination: 'تبریز',
        purpose: 'نصب غرفهٔ نمایشگاه',
        fromDate: '1405/01/10',
        toDate: '1405/01/12',
        costs: [{ title: 'هزینهٔ ایاب و ذهاب', basis: '', amount: 10_000_000, note: '' }],
      },
    })
  ).json();
  expect(created.currentStep).toBe('payment');
  expect((await page.request.post(`/api/hr/requests/${created.id}/paid`, { data: { reference: '۵۰۱' } })).ok()).toBe(true);
  expect((await page.request.post(`/api/hr/requests/${created.id}/received`, { data: {} })).ok()).toBe(true);

  await page.goto(`/#hr/${created.id}`);
  const dialog = page.getByRole('dialog', { name: /مأموریت برون‌شهری به تبریز/ });
  await expect(dialog.getByText('منتظر گزارش تسویه')).toBeVisible();
  await dialog.getByLabel('مستند (فاکتور، بلیت، رسید)').first().fill('بلیت قطار ۷۷');
  await dialog.getByLabel('مبلغ', { exact: true }).first().fill('12000000');
  await expect(dialog.getByText('۲٬۰۰۰٬۰۰۰ ریال به همکار پرداخت می‌شود').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'ارسال گزارش تسویه' }).click();

  // Their own approval of the costs passes on; finance settles the difference.
  await expect(dialog.getByRole('heading', { name: 'تسویهٔ نهایی مأموریت' })).toBeVisible();
  await dialog.getByLabel('شمارهٔ سند در راهکاران (اختیاری)').fill('۹۰۲');
  await dialog.getByRole('button', { name: 'تسویه شد' }).click();
  const settled = dialog.getByRole('region', { name: 'گزارش تسویهٔ مأموریت' });
  await expect(settled.getByText(/تسویه شد · سند ۹۰۲/)).toBeVisible();
  await expect(settled.getByText('مجموع هزینه‌های تأییدشده')).toBeVisible();
  await expect(dialog.getByText('انجام شد').first()).toBeVisible();
});

import { expect, test } from '@playwright/test';

// «جذب و استخدام» 2-ب: HR opens a post, adds a candidate and makes their personal link; the candidate,
// with no account, opens it in a fresh browser, fills the organizational resume and sends it.
test.describe('candidate resume link', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('a candidate fills the organizational resume from their link', async ({ page, browser }) => {
    const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
    const adminId = me.user.id;
    await page.request.put('/api/recruitment/settings', {
      data: { deputies: [], hrApproverIds: [adminId], finalApproverIds: [adminId], finalRule: 'any', publicUrl: '', linkDays: 3 },
    });
    const created = await (
      await page.request.post('/api/recruitment/requests', {
        data: { department: 'فروش', jobTitle: 'کارشناس فروش (آزمون لینک)', headcount: 1, jobNotes: '', reason: 'آزمون', proposedGrade: 1 },
      })
    ).json();
    for (let i = 0; i < 3; i++) {
      const r = await (await page.request.get(`/api/recruitment/requests/${created.id}`)).json();
      if (r.status === 'approved') break;
      await page.request.post(`/api/recruitment/requests/${created.id}/decision`, { data: { decision: 'approve', grade: 1 } });
    }
    const added = await (
      await page.request.post(`/api/recruitment/requests/${created.id}/applications`, { data: { fullName: 'مهسا رضایی', mobile: '09120000001' } })
    ).json();

    // HR makes the link from the candidate's file.
    await page.goto(`/#recruitment/${created.id}`);
    await page.getByRole('button', { name: /مهسا رضایی/ }).first().click();
    const file = page.getByRole('dialog', { name: 'مهسا رضایی' });
    await file.getByRole('button', { name: 'لینک برای متقاضی' }).click();
    await file.getByRole('button', { name: 'ساخت لینک' }).click();
    const url = await file.getByLabel('لینک متقاضی').inputValue();
    expect(url).toContain('#apply/');
    expect(added.application.candidate.fullName).toBe('مهسا رضایی');

    // The candidate, in a browser with no session.
    const outside = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const candidate = await outside.newPage();
    await candidate.goto(`/${url.slice(url.indexOf('#'))}`);
    await expect(candidate.getByRole('heading', { name: 'فرم رزومهٔ سازمانی' })).toBeVisible();
    await expect(candidate.getByText(/مهسا رضایی عزیز/)).toBeVisible();
    await candidate.getByLabel('کد ملی').fill('0012345678');
    await candidate.getByRole('button', { name: 'افزودن مقطع تحصیلی' }).click();
    await candidate.getByLabel('رشته').fill('مدیریت بازرگانی');
    await expect(candidate.getByText('ذخیره شده')).toBeVisible({ timeout: 10_000 });
    const send = candidate.getByRole('button', { name: 'فرستادن فرم' });
    await expect(send).toBeDisabled();
    await candidate.getByRole('checkbox').check();
    await send.click();
    await expect(candidate.getByRole('alert')).toContainText('شمارهٔ تماس');
    await candidate.getByLabel('شمارهٔ تماس').fill('09120000001');
    await send.click();
    await expect(candidate.getByRole('heading', { name: 'فرم شما فرستاده شد' })).toBeVisible();
    await candidate.reload();
    await expect(candidate.getByRole('heading', { name: 'فرم شما فرستاده شد' })).toBeVisible();
    await outside.close();

    // HR reads it in the candidate's file.
    await expect(file.getByText(/از لینک خود فرستاد/)).toBeVisible();
    await file.getByRole('button', { name: 'دیدن' }).first().click();
    const sheet = page.getByRole('dialog', { name: /رزومهٔ سازمانی مهسا رضایی/ });
    await expect(sheet.getByLabel('رشته')).toHaveValue('مدیریت بازرگانی');
    await expect(sheet.getByLabel('کد ملی')).toHaveValue('0012345678');
  });
});

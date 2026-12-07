import { expect, test } from '@playwright/test';
import pg from 'pg';

async function sql(text: string, values: unknown[]) {
  const client = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL ?? 'postgresql://portal:portal@localhost:5432/portal_e2e' });
  await client.connect();
  await client.query(text, values);
  await client.end();
}

// «جذب و استخدام» 4: the probation review (F-HR-005). The admin is the unit's manager, HR and the CEO here:
// they open the review, write both reviews, send them on, and decide to hire.
test.describe('probation review', () => {
  test.use({ storageState: 'e2e/.auth/admin.json' });

  test('from the reviews to the CEO’s decision', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } };
    await page.request.put('/api/recruitment/settings', {
      data: { deputies: [], hrApproverIds: [me.user.id], finalApproverIds: [me.user.id], finalRule: 'any' },
    });
    const today = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tehran' })
      .formatToParts(new Date())
      .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
    const start = `${today.year.replace(/\D/g, '')}/${today.month}/${today.day}`;
    const made = await (await page.request.post('/api/recruitment/onboarding', { data: { employeeId: me.user.id, startDate: start } })).json();
    // A hire's plan, running (the hire itself is tested elsewhere); the admin runs the unit.
    await sql(`update onboarding_plans set renewal = false, status = 'active', owner_id = $2, employee_id = null where id = $1`, [made.id, me.user.id]);

    await page.goto(`/#recruitment/onboarding-${made.id}`);
    const plan = page.getByRole('dialog', { name: /جامعه‌پذیری/ });
    const section = plan.locator('section', { has: page.getByRole('heading', { name: /ارزیابی پایان دورهٔ آزمایشی/ }) });
    await section.getByRole('button', { name: 'شروع ارزیابی' }).click();
    await expect(section.getByText('در حال ارزیابی')).toBeVisible();

    for (const role of ['مدیر واحد', 'مدیر اداری و منابع انسانی']) {
      const part = section.locator('li', { hasText: `${role}:` });
      await part.getByLabel('توانایی فنی: عالی').check();
      await part.getByLabel('انضباط کاری: خوب').check();
      await part.getByLabel('ادامهٔ همکاری (استخدام)').check();
      await part.getByRole('button', { name: /ثبت ارزیابی/ }).click();
      await expect(page.getByText('ارزیابی شما ثبت شد.').first()).toBeVisible();
    }
    await section.getByRole('button', { name: 'ارسال برای مدیرعامل' }).click();
    await expect(section.getByText('نتیجهٔ ارزیابی منتظر تصمیم شماست.')).toBeVisible();
    await section.getByLabel('ادامهٔ همکاری (استخدام)').last().check();
    await section.getByLabel('نوع قرارداد').selectOption('official');
    await section.getByRole('button', { name: 'ثبت تصمیم' }).click();
    await expect(section.getByText('تصمیم گرفته شد')).toBeVisible();
    await expect(section.getByText(/دور ۱: ادامهٔ همکاری/)).toBeVisible();
    await expect(plan.getByText('پایان یافته').first()).toBeVisible();
  });
});

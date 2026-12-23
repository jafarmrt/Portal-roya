import { expect, test } from '@playwright/test';
import pg from 'pg';

async function sql(text: string, values: unknown[]) {
  const client = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL ?? 'postgresql://portal:portal@localhost:5432/portal_e2e' });
  await client.connect();
  await client.query(text, values);
  await client.end();
}

// The stages of recruitment know substitutes: here the CEO is away, and their substitute approves an
// onboarding plan in their place. It closes to them once they have acted.
test.describe('a substitute in recruitment', () => {
  test.use({ storageState: 'e2e/.auth/employee.json' });

  test('approves an onboarding plan in the CEO’s place', async ({ page, browser }) => {
    const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
    const desk = await admin.newPage();
    const boss = ((await (await admin.request.get('/api/auth/me')).json()) as { user: { id: string } }).user;
    const sara = ((await (await page.request.get('/api/auth/me')).json()) as { user: { id: string } }).user;
    await admin.request.put('/api/settings/pilot', { data: { roles: [], userIds: [sara.id] } });
    const org = { deputies: [], hrApproverIds: [boss.id], finalApproverIds: [boss.id], finalRule: 'any' };
    expect((await admin.request.put('/api/recruitment/settings', { data: org })).ok()).toBe(true);

    // The reminders' number of working days is set on the recruitment settings.
    await desk.goto('/#recruitment/settings');
    await desk.getByLabel('یادآوری کارهای منتظر، پس از چند روز کاری').fill('3');
    await desk.getByRole('region', { name: 'تغییرهای ذخیره‌نشده' }).getByRole('button', { name: 'ذخیره' }).click();
    await expect(desk.getByText('تغییرها ذخیره شد.').first()).toBeVisible();
    const saved = (await (await admin.request.get('/api/recruitment/settings')).json()) as { settings: { remindAfterDays: number } };
    expect(saved.settings.remindAfterDays).toBe(3);

    const today = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tehran' })
      .formatToParts(new Date())
      .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
    const date = `${today.year.replace(/\D/g, '')}/${today.month}/${today.day}`;
    const made = await (await admin.request.post('/api/recruitment/onboarding', { data: { employeeId: boss.id, startDate: date } })).json();
    await sql(`update onboarding_plans set status = 'pending', person_name = 'نیما کاظمی', employee_id = null where id = $1`, [made.id]);
    const delegation = await (await admin.request.post('/api/hr/delegations', { data: { substituteId: sara.id, from: date, to: date } })).json();

    await page.goto(`/#recruitment/onboarding-${made.id}`);
    const plan = page.getByRole('dialog', { name: /جامعه‌پذیری نیما کاظمی/ });
    await expect(plan.getByText('این برنامه منتظر تأیید شماست.')).toBeVisible();
    await expect(plan.getByText(/^به جانشینی از /)).toBeVisible();
    await plan.getByRole('button', { name: 'تأیید', exact: true }).click();
    await expect(page.getByText('برنامه تأیید شد.').first()).toBeVisible();
    await expect(plan).toBeHidden();

    const after = (await (await admin.request.get(`/api/recruitment/onboarding/${made.id}`)).json()) as { status: string; approvedBy: { name: string } };
    expect(after.status).toBe('active');
    expect(after.approvedBy.name).toContain('به جانشینی از');
    await admin.request.delete(`/api/hr/delegations/${delegation.id}`);
    await admin.request.put('/api/settings/pilot', { data: { roles: [], userIds: [] } });
    await sql('delete from onboarding_plans where id = $1', [made.id]);
    await admin.close();
  });
});

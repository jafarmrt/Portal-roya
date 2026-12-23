import { expect, test } from '@playwright/test';

// A colleague with roles or open work is switched off only after a successor is named, in the same form.
test.use({ storageState: 'e2e/.auth/admin.json' });

test('naming a successor while switching a colleague off', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const make = async (lastName: string, username: string) => {
    const res = await page.request.post('/api/employees', { data: { username, firstName: 'نمونه', lastName, position: 'کارشناس', department: 'فروش', role: 'employee' } });
    expect(res.status()).toBe(201);
    return (await res.json()).employee.id as string;
  };
  const leaver = await make(`رفتنی ${stamp}`, `leaver.${stamp}`);
  const successor = await make(`جانشین ${stamp}`, `successor.${stamp}`);
  // Someone reports to them: a role that needs a new holder, and nothing the other tests rely on.
  expect((await page.request.patch(`/api/employees/${successor}`, { data: { directManagerId: leaver } })).ok()).toBeTruthy();

  await page.goto('/#people');
  await page.getByRole('searchbox').or(page.getByPlaceholder(/جستجو/)).last().fill(`رفتنی ${stamp}`);
  await page.getByRole('listitem').filter({ hasText: `رفتنی ${stamp}` }).getByRole('button', { name: 'ویرایش' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /غیرفعال کردن/ }).check();
  const panel = dialog.getByRole('region', { name: 'نقش‌ها و کارهای باز' });
  await expect(panel).toContainText('مدیر مستقیم همکاران');

  // Not saved without a choice.
  await dialog.getByRole('button', { name: /ذخیرهٔ تغییرات/ }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('جانشین *').click();
  await page.getByRole('option', { name: new RegExp(`جانشین ${stamp}`) }).click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${page.viewportSize()!.width}.png` });
  await dialog.getByRole('button', { name: /ذخیرهٔ تغییرات/ }).click();
  await expect(dialog).toBeHidden();

  const work = await (await page.request.get(`/api/employees/${leaver}/open-work`)).json();
  expect(work.items).toEqual([]);
  await page.request.patch(`/api/employees/${successor}`, { data: { isActive: false } });
});

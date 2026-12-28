import { expect, type Page } from '@playwright/test';

/** From the way to «نقش‌ها» that a page shows beside a unit's head: gives them the unit, when they are not its head yet. */
export async function chooseHead(page: Page, unit: string, name: string) {
  const role = page.getByRole('dialog', { name: 'مدیر واحد' });
  // The role opens for this unit alone.
  const holders = role.getByRole('region', { name: 'دارندگان نقش' });
  await expect(holders.getByRole('heading', { name: `دارندهٔ این نقش در ${unit}` })).toBeVisible();
  if (!(await holders.getByText(name).count())) {
    await role.getByRole('combobox', { name: /همکار برای نقش/ }).click();
    await page.getByRole('option', { name: new RegExp(name) }).click();
    await role.getByRole('button', { name: 'دادن نقش' }).click();
  }
  await expect(holders.getByText(name)).toBeVisible();
}

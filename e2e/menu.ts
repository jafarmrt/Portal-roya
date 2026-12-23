import type { Page } from '@playwright/test';

/** Opens «کار من» and, from it, what waits with this title: where a colleague meets their circulars and forms. */
export async function openFromWork(page: Page, title: string) {
  await page.goto('/#work');
  await workRow(page, title).getByRole('button', { name: new RegExp(title) }).first().click();
}

export const workRow = (page: Page, title: string) => page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('button', { name: title, exact: true }) });

/** The portal as it is for someone «منوی تازه و «کار من»» is not on for yet, whatever the other tests do meanwhile. */
export async function withOldMenu(page: Page) {
  await page.route('**/api/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    delete body.features?.myWork;
    await route.fulfill({ response, json: body });
  });
}

/** Call it as the test ends: a settings request still open then would fail the test after it passed. */
export const endOldMenu = (page: Page) => page.unrouteAll({ behavior: 'ignoreErrors' });

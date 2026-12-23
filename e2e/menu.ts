import type { Page } from '@playwright/test';

/** Opens «کار من» and, from it, what waits with this title: where a colleague meets their circulars and forms. */
export async function openFromWork(page: Page, title: string) {
  await page.goto('/#work');
  await workRow(page, title).getByRole('button', { name: new RegExp(title) }).first().click();
}

export const workRow = (page: Page, title: string) => page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('button', { name: title, exact: true }) });

/** The portal as it is for someone a part is not switched on for yet, whatever the other tests do meanwhile. */
async function without(page: Page, part: string) {
  await page.route('**/api/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    try {
      const response = await route.fetch();
      const body = await response.json();
      delete body.features?.[part];
      await route.fulfill({ response, json: body });
    } catch {
      // The test is over and its page is closed.
    }
  });
}

/** Without «منوی تازه و «کار من»». */
export const withOldMenu = (page: Page) => without(page, 'myWork');
/** Without «داشبورد نقش‌ها»: the one dashboard for everyone, which visitors always see. */
export const withOldHome = (page: Page) => without(page, 'roleHome');
/** The home page with «کارت‌های بیشتر» already open, for a test about one of the cards behind it. */
export const withAllCards = (page: Page) => page.addInitScript(() => localStorage.setItem('roya-portal:home-more', '1'));

/** Ends `withOldMenu` and `withOldHome`: the page may still be reading the settings when the test is over, and its answer is then gone. */
export const endOldMenu = (page: Page) => page.unrouteAll({ behavior: 'ignoreErrors' });

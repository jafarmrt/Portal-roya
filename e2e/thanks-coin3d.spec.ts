import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import pg from 'pg';
import { withAllCards, withParts } from './menu';

// «سکهٔ سه‌بعدی سپاس» starts switched off; each test here switches it on for its own page.

const sql = async (text: string, values: unknown[]) => {
  const client = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL ?? 'postgresql://portal:portal@localhost:5432/portal_e2e' });
  await client.connect();
  await client.query(text, values);
  await client.end();
};

/** Two colleagues of this file's own, so no other test's recognitions come between: Omid thanks Mina. */
async function colleague(browser: Browser, username: string, firstName: string, lastName: string) {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const added = await admin.request.post('/api/employees', { data: { username, firstName, lastName, position: 'کارشناس', department: 'تولید', role: 'employee' } });
  expect(added.ok(), await added.text()).toBe(true);
  const { employee, temporaryPassword } = await added.json();
  await admin.close();
  // Here long enough for a full month's wallet.
  await sql(`update employees set created_at = '2024-01-01', recognition_since = '2024-01-01' where id = $1`, [employee.id]);
  const context = await browser.newContext();
  const ok = async (response: APIResponse) => expect(response.ok(), await response.text()).toBe(true);
  await ok(await context.request.post('/api/auth/login', { data: { username, password: temporaryPassword } }));
  await ok(await context.request.post('/api/auth/change-password', { data: { currentPassword: temporaryPassword, newPassword: 'Coin-pass-123' } }));
  await ok(await context.request.put('/api/recognitions/tutorial', { data: { main: { state: 'done', step: 12 }, received: 'done', owner: 'done', missions: { hidden: true } } }));
  return { id: employee.id as string, context };
}
type Colleague = Awaited<ReturnType<typeof colleague>>;

const pageOf = async ({ context }: Colleague) => {
  const page = await context.newPage();
  await withAllCards(page);
  return page;
};

/** The tests' browser draws 3D without a graphics card, which the portal otherwise takes for a weak computer. */
const withGraphics = (page: Page) =>
  page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, options?: object) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: object) {
      return getContext.call(this, type, options && { ...options, failIfMajorPerformanceCaveat: false });
    } as HTMLCanvasElement['getContext'];
  });

/** A recognition from one to the other, already handed over. */
async function give(from: Colleague, to: Colleague, message: string) {
  const sent = await from.context.request.post('/api/recognitions', { data: { to: to.id, amount: 1, valueId: 'learning', message, isPublic: false } });
  expect(sent.ok(), await sent.text()).toBe(true);
  await sql(`update recognitions set deliver_at = now() - interval '1 minute', delivered_at = now() where id = $1`, [(await sent.json()).id]);
}

const openEnvelope = async (page: Page) => {
  await page.goto('/#dashboard');
  await page.getByRole('region', { name: 'سپاس', exact: true }).getByRole('button', { name: /از شما قدردانی کرده است/ }).click();
  return page.getByRole('dialog', { name: 'قدردانی' });
};

test.describe('the 3D coin of a recognition', () => {
  // Drawing without a graphics card is slow, all the more with other tests beside it.
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  const patient = { timeout: 20_000 };
  let mina: Colleague;
  let omid: Colleague;
  test.beforeAll(async ({ browser }) => {
    mina = await colleague(browser, 'coin.mina', 'مینا', 'رستگار');
    omid = await colleague(browser, 'coin.omid', 'امید', 'کاویانی');
  });
  test.afterAll(async () => {
    await mina.context.close();
    await omid.context.close();
  });

  test('rises from the seal, rests beside the card with its engraving, and is there again', async () => {
    const page = await pageOf(mina);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await withParts(page, { on: ['coin3d'] });
    await withGraphics(page);
    await give(omid, mina, 'ممنون که راه کار با سامانهٔ تازه را یادم دادی.');

    const dialog = await openEnvelope(page);
    await expect(dialog.locator('.sp-real')).toBeAttached();
    await dialog.getByRole('button', { name: 'مهر را باز کن' }).click();
    await expect(dialog).toContainText('ممنون که راه کار با سامانهٔ تازه را یادم دادی.', patient);
    const coin = dialog.getByRole('img', { name: /پشت آن حک شده: از طرف امید کاویانی، برای یادگیری/ });
    await expect(coin).toBeVisible(patient);
    // It turns to its back by itself, once.
    await expect(dialog.getByRole('button', { name: 'روی سکه' })).toBeVisible(patient);
    await dialog.getByRole('button', { name: 'بستن', exact: true }).last().click();
    await expect(dialog).toBeHidden();

    // Opened again, it shows its face first; the button and the mouse turn it.
    await page.goto('/#thanks');
    await page.getByRole('tab', { name: /دریافتی‌ها/ }).click();
    await page.locator('#main').getByRole('button', { name: 'پاسخ بدهید' }).first().click();
    await expect(coin).toBeVisible(patient);
    await dialog.getByRole('button', { name: 'پشت سکه' }).click();
    await expect(dialog.getByRole('button', { name: 'روی سکه' })).toBeVisible(patient);
    const box = (await coin.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 190, box.y + 100, { steps: 6 });
    await page.mouse.up();
    await expect(dialog.getByRole('button', { name: 'پشت سکه' })).toBeVisible(patient);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('does not hold anything up when it cannot be fetched, and stays away when switched off', async () => {
    const late = await pageOf(mina);
    await withParts(late, { on: ['coin3d'] });
    await withGraphics(late);
    await late.route(/\/assets\/scene-/, (route) => route.abort());
    await give(omid, mina, 'ممنون بابت کمک امروز در انبار.');
    const dialog = await openEnvelope(late);
    await dialog.getByRole('button', { name: 'مهر را باز کن' }).click();
    await expect(dialog).toContainText('ممنون بابت کمک امروز در انبار.', patient);
    await expect(dialog.locator('.sp-coin3d')).toBeVisible();
    await expect(dialog.locator('.sp-real')).toBeHidden();
    await expect(dialog.getByRole('button', { name: /پشت سکه|روی سکه/ })).toHaveCount(0);
    await late.close();

    const off = await pageOf(mina);
    await withParts(off, { off: ['coin3d'] });
    await withGraphics(off);
    const asked: string[] = [];
    off.on('request', (r) => asked.push(r.url()));
    await off.goto('/#thanks');
    await off.getByRole('tab', { name: /دریافتی‌ها/ }).click();
    await off.locator('#main').getByRole('button', { name: 'پاسخ بدهید' }).first().click();
    const plain = off.getByRole('dialog', { name: 'قدردانی' });
    await expect(plain).toContainText('قدردانی از شما');
    await expect(plain.locator('.sp-real, .sp-coin3d')).toHaveCount(0);
    expect(asked.filter((url) => /\/assets\/scene-/.test(url))).toEqual([]);
    await off.close();
  });
});

import { inArray } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { SALES_LIMITS } from '../../shared/sales.js';
import { requirePermission, type SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { employees } from '../db/schema.js';
import { currentUser, HttpError, parse, route } from '../http.js';
import { RahkaranUnavailableError } from '../rahkaran.js';
import { salesPage, salesStatus, salesSummary, salesUnit } from '../sales/answers.js';
import { isSalesSetUp, loadSalesSettings, saveSalesSettings } from '../sales/store.js';
import { syncSales } from '../sales/sync.js';

// «تارگت فروش» (server/sales/): the cards, the page, and its status for whoever keeps the settings.
export const salesRouter = Router();

salesRouter.get('/sales/summary', route(async (req, res) => void res.json(await salesSummary(currentUser(req)))));
salesRouter.get('/sales/page', route(async (req, res) => void res.json(await salesPage(currentUser(req)))));
salesRouter.get('/sales/units/:code', route(async (req, res) => void res.json(await salesUnit(currentUser(req), req.params.code))));

salesRouter.get('/sales/status', requirePermission('settings.manage'), route(async (req, res) => void res.json(await salesStatus(currentUser(req)))));

salesRouter.post(
  '/sales/sync',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!isSalesSetUp()) throw new HttpError(400, 'ویوهای تارگت و فروش روی این سرور تنظیم نشده‌اند (RAHKARAN_SALES_VIEWS در فایل .env).');
    try {
      await syncSales(viewer);
    } catch (err) {
      if (!(err instanceof RahkaranUnavailableError)) throw err;
      console.error('Sales sync failed:', err.message);
      throw new HttpError(502, 'تارگت و فروش خوانده نشد. دلیلش در فهرست آخرین خواندن‌ها آمده است.');
    }
    res.json(await salesStatus(viewer));
  }),
);

const whole = ({ min, max }: { min: number; max: number }) => z.number().int().min(min).max(max);
const settingsSchema = z
  .object({
    unitsForAll: z.enum(['none', 'percent', 'amount']),
    currency: z.enum(['toman', 'rial']),
    main: z.enum(['amount', 'quantity']),
    tolerance: whole(SALES_LIMITS.tolerance),
    everyMinutes: whole(SALES_LIMITS.everyMinutes),
    fromHour: whole({ min: 0, max: 23 }),
    toHour: whole({ min: 0, max: 23 }),
    staleHours: whole(SALES_LIMITS.staleHours),
    moments: z.enum(['off', 'full', 'steps']),
    momentsFor: z.enum(['unit', 'all']),
    // Opened in the browser of everyone who sees the page, so nothing but a web address.
    powerBiUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/, error: 'آدرس Power BI باید با https:// یا http:// شروع شود' }).max(500)]),
    sample: z.boolean(),
    managers: z.record(z.string().min(1).max(100), z.array(z.string().max(100)).max(20)),
  })
  .refine((s) => s.fromHour < s.toHour, { message: 'ساعت پایان خواندن باید بعد از ساعت شروع باشد' });

/** Saves some of the settings (or all of them), the rest staying as they are. */
export async function saveSalesInput(viewer: SessionUser, input: Record<string, unknown>) {
  const next = parse(settingsSchema, { ...(await loadSalesSettings()), ...input });
  const ids = [...new Set(Object.values(next.managers).flat())];
  const known = ids.length ? new Set((await db.select({ id: employees.id }).from(employees).where(inArray(employees.id, ids))).map((r) => r.id)) : new Set<string>();
  // Someone who was deleted meanwhile is dropped, and so is a unit left without anyone.
  const managers = Object.fromEntries(Object.entries(next.managers).map(([code, list]) => [code, [...new Set(list)].filter((id) => known.has(id))] as const).filter(([, list]) => list.length > 0));
  await saveSalesSettings(viewer, { ...next, powerBiUrl: next.powerBiUrl.trim(), managers });
}

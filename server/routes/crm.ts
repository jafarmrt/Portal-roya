import { inArray } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { CRM_LIMITS, CRM_MODULES } from '../../shared/crm.js';
import { requirePermission, type SessionUser } from '../auth.js';
import { crmStatus, followUpSummary } from '../crm/answers.js';
import { crmFields, CrmUnavailableError, FIELD_NAME } from '../crm/sarv.js';
import { isCrmSetUp, loadCrmSettings, readyModules, saveCrmSettings } from '../crm/store.js';
import { syncCrm } from '../crm/sync.js';
import { db } from '../db/index.js';
import { employees } from '../db/schema.js';
import { withoutSecrets } from '../errorLog.js';
import { currentUser, HttpError, parse, route } from '../http.js';

// «پیگیری مشتریان» (server/crm/): the person's list, and its status and fields for whoever keeps the settings.
export const crmRouter = Router();

crmRouter.get('/crm/summary', route(async (req, res) => void res.json(await followUpSummary(currentUser(req)))));

crmRouter.get('/crm/status', requirePermission('settings.manage'), route(async (req, res) => void res.json(await crmStatus(currentUser(req)))));

const needSetUp = () => {
  if (!isCrmSetUp()) throw new HttpError(400, 'اتصال CRM روی این سرور تنظیم نشده است (SARV_API_URL و نام کاربری در فایل .env).');
};

crmRouter.get(
  '/crm/fields/:module',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const module = CRM_MODULES.find((m) => m === req.params.module);
    if (!module) throw new HttpError(404, 'این بخش CRM شناخته نشد.');
    needSetUp();
    try {
      res.json(await crmFields(module));
    } catch (err) {
      if (!(err instanceof CrmUnavailableError)) throw err;
      throw new HttpError(502, `فیلدهای CRM خوانده نشد: ${withoutSecrets(err.message)}`);
    }
  }),
);

crmRouter.post(
  '/crm/sync',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const viewer = currentUser(req);
    needSetUp();
    if (readyModules(await loadCrmSettings()).length === 0) throw new HttpError(400, 'اول برای دست‌کم یکی از بخش‌های CRM فیلدهای موضوع، تاریخ و مسئول را انتخاب و ذخیره کنید.');
    try {
      await syncCrm(viewer);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      console.error('CRM sync failed:', err instanceof Error ? err.message : err);
      throw new HttpError(502, 'خواندن از CRM انجام نشد. دلیلش در فهرست آخرین خواندن‌ها آمده است.');
    }
    res.json(await crmStatus(viewer));
  }),
);

const whole = ({ min, max }: { min: number; max: number }) => z.number().int().min(min).max(max);
const field = z.union([z.literal(''), z.string().regex(FIELD_NAME, 'نام فیلد CRM درست نیست')]);
const source = z.object({ on: z.boolean(), subject: field, date: field, owner: field, ownerName: field, customer: field, status: field, closed: z.array(z.string().min(1).max(100)).max(50) });
const settingsSchema = z
  .object({
    sources: z.object(Object.fromEntries(CRM_MODULES.map((m) => [m, source])) as Record<(typeof CRM_MODULES)[number], typeof source>),
    links: z.record(z.string().min(1).max(100), z.string().max(100)),
    everyMinutes: whole(CRM_LIMITS.everyMinutes),
    fromHour: whole({ min: 0, max: 23 }),
    toHour: whole({ min: 0, max: 23 }),
    aheadDays: whole(CRM_LIMITS.aheadDays),
    pastDays: whole(CRM_LIMITS.pastDays),
    staleHours: whole(CRM_LIMITS.staleHours),
    // Opened in the browser of every salesperson, so nothing but a web address.
    recordUrl: z.union([z.literal(''), z.string().trim().max(500).regex(/^https?:\/\/[^\s]+$/, 'آدرس رکورد CRM باید با https:// یا http:// شروع شود').refine((u) => u.includes('{id}'), 'در آدرس رکورد CRM، ‎{id}‎ باید جای شناسه بیاید')]),
    sample: z.boolean(),
  })
  .refine((s) => s.fromHour < s.toHour, { message: 'ساعت پایان خواندن باید بعد از ساعت شروع باشد' });

/** Saves some of the settings (or all of them), the rest staying as they are. */
export async function saveCrmInput(viewer: SessionUser, input: Record<string, unknown>) {
  const next = parse(settingsSchema, { ...(await loadCrmSettings()), ...input });
  const ids = [...new Set(Object.values(next.links))];
  const known = ids.length ? new Set((await db.select({ id: employees.id }).from(employees).where(inArray(employees.id, ids))).map((r) => r.id)) : new Set<string>();
  await saveCrmSettings(viewer, { ...next, links: Object.fromEntries(Object.entries(next.links).filter(([, id]) => known.has(id))) });
}

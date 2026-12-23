import { Router } from 'express';
import { z } from 'zod';
import { RAHKARAN_LIMITS, rahkaranSettings } from '../../shared/rahkaran.js';
import { requirePermission, type SessionUser } from '../auth.js';
import { currentUser, HttpError, parse, route } from '../http.js';
import { keepActive, linkEmployee, RahkaranUnavailableError, rahkaranStatus, saveRahkaranSettings, syncRahkaran } from '../rahkaran.js';
import { serializeEmployee } from '../serializers.js';
import { ensureSettings } from '../settings.js';

// The link between the portal's staff and Rahkaran (server/rahkaran.ts), for whoever manages staff.
export const rahkaranRouter = Router();

rahkaranRouter.get(
  '/rahkaran/status',
  requirePermission('users.manage'),
  route(async (_req, res) => {
    res.json(await rahkaranStatus());
  }),
);

rahkaranRouter.post(
  '/rahkaran/sync',
  requirePermission('users.manage'),
  route(async (req, res) => {
    try {
      const counts = await syncRahkaran(currentUser(req));
      res.json({ counts, status: await rahkaranStatus() });
    } catch (err) {
      if (err instanceof RahkaranUnavailableError) {
        console.error('Rahkaran sync failed:', err.message);
        throw new HttpError(502, 'به سرور راهکاران وصل نشد یا خواندن اطلاعات از آن ممکن نشد. جزئیات در وضعیت آخرین همگام‌سازی آمده است.');
      }
      throw err;
    }
  }),
);

const whole = ({ min, max }: { min: number; max: number }) => z.number().int().min(min).max(max);
const settingsSchema = z.object({
  autoDeactivate: z.boolean(),
  graceDays: whole(RAHKARAN_LIMITS.graceDays),
  maxPeople: whole(RAHKARAN_LIMITS.maxPeople),
  maxDropPercent: whole(RAHKARAN_LIMITS.maxDropPercent),
});

/** Saves some of the rules (or all of them), the rest staying as they are. */
export async function saveRahkaranInput(viewer: SessionUser, input: Record<string, unknown>) {
  const current = rahkaranSettings((await ensureSettings()).rahkaran);
  await saveRahkaranSettings(viewer, parse(settingsSchema, { ...current, ...input }));
}

/** What happens to the accounts of colleagues Rahkaran no longer lists. */
rahkaranRouter.put(
  '/rahkaran/settings',
  requirePermission('users.manage'),
  route(async (req, res) => {
    await saveRahkaranSettings(currentUser(req), parse(settingsSchema, req.body));
    res.json({ status: await rahkaranStatus() });
  }),
);

rahkaranRouter.put(
  '/rahkaran/keep-active/:employeeId',
  requirePermission('users.manage'),
  route(async (req, res) => {
    const { keep } = parse(z.object({ keep: z.boolean() }), req.body);
    await keepActive(currentUser(req), req.params.employeeId, keep);
    res.json({ status: await rahkaranStatus() });
  }),
);

const linkSchema = z.object({ partyId: z.number().int().positive().max(2_147_483_647).nullable() });

rahkaranRouter.put(
  '/rahkaran/links/:employeeId',
  requirePermission('users.manage'),
  route(async (req, res) => {
    const { partyId } = parse(linkSchema, req.body);
    const viewer = currentUser(req);
    const employee = await linkEmployee(viewer, req.params.employeeId, partyId);
    res.json({ employee: serializeEmployee(employee, viewer), status: await rahkaranStatus() });
  }),
);

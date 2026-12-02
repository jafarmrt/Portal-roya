import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth.js';
import { currentUser, HttpError, parse, route } from '../http.js';
import { linkEmployee, RahkaranUnavailableError, rahkaranStatus, syncRahkaran } from '../rahkaran.js';
import { serializeEmployee } from '../serializers.js';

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

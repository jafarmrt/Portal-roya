import { Router } from 'express';
import { z } from 'zod';
import { toJalali } from '../../shared/jalali.js';
import { currentUser, parse, route } from '../http.js';
import { composeDigests, meetingsReport, meetingsWorkbook } from '../meetingsReports.js';

// «صورت‌جلسات»: the report page, its Excel file and a look at this week's digest.

export const meetingsReportsRouter = Router();

const bool = z.preprocess((v) => v === true || v === 'true' || v === '1', z.boolean());

const filtersSchema = z.object({
  from: z.string().max(10).default(''),
  to: z.string().max(10).default(''),
  kind: z.enum(['internal', 'external', '']).default(''),
  location: z.string().max(200).default(''),
  year: z.coerce.number().int().min(0).max(1500).default(0),
  includeArchived: bool.default(false),
  splitByLocation: bool.default(false),
});

meetingsReportsRouter.get(
  '/meetings/reports',
  route(async (req, res) => {
    res.json(await meetingsReport(currentUser(req), parse(filtersSchema, req.query)));
  }),
);

meetingsReportsRouter.get(
  '/meetings/export.xlsx',
  route(async (req, res) => {
    const buffer = await meetingsWorkbook(currentUser(req), parse(filtersSchema, req.query));
    const name = `صورتجلسات-${toJalali(new Date()).replace(/\//g, '-')}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="meetings.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }),
);

/** What the viewer's weekly digest would say if it went out now. */
meetingsReportsRouter.get(
  '/meetings/digest/preview',
  route(async (req, res) => {
    const viewer = currentUser(req);
    res.json({ note: (await composeDigests(new Date(), undefined, viewer.id)).get(viewer.id) ?? null });
  }),
);

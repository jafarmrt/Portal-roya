import { and, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import type { OrgChartData } from '../../shared/orgChart.js';
import { db } from '../db/index.js';
import { applications, staffingRequests } from '../db/schema.js';
import { hiddenFeatures } from '../features.js';
import { viewerOf, route } from '../http.js';
import { guestSettings } from '../settings.js';
import { loadRecruitmentSettings } from './recruitment.js';

export const orgChartRouter = Router();

/**
 * What the org chart draws besides the colleagues themselves: the deputyships and leaders named in the
 * recruitment settings, and the seats being filled. Everyone signed in sees a seat's unit and job title
 * (and how many are open), never its request; visitors see neither seats nor anything when the directory
 * is closed to them. While «جذب و استخدام» is hidden from someone, they see no seats.
 */
orgChartRouter.get(
  '/orgchart',
  route(async (req, res) => {
    const viewer = viewerOf(req);
    if (!viewer && !(await guestSettings()).guestDirectory) {
      res.json({ deputies: [], leaderIds: [], vacancies: [] } satisfies OrgChartData);
      return;
    }
    const settings = await loadRecruitmentSettings();
    const deputies = settings.deputies.flatMap((d) =>
      d.personId ? [{ id: d.id, title: d.title, personId: d.personId, departments: d.departments }] : [],
    );
    let vacancies: OrgChartData['vacancies'] = [];
    if (viewer && !(await hiddenFeatures(viewer)).has('recruitment')) {
      const open = await db
        .select({ id: staffingRequests.id, department: staffingRequests.department, jobTitle: staffingRequests.jobTitle, headcount: staffingRequests.headcount })
        .from(staffingRequests)
        .where(eq(staffingRequests.status, 'approved'));
      const hired = open.length
        ? await db
            .select({ requestId: applications.requestId })
            .from(applications)
            .where(and(inArray(applications.requestId, open.map((r) => r.id)), eq(applications.status, 'hired')))
        : [];
      vacancies = open
        .map((r) => ({ id: r.id, department: r.department, jobTitle: r.jobTitle, open: r.headcount - hired.filter((h) => h.requestId === r.id).length }))
        .filter((v) => v.open > 0);
    }
    res.json({ deputies, leaderIds: settings.finalApproverIds, vacancies } satisfies OrgChartData);
  }),
);

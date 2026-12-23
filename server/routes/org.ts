import { Router } from 'express';
import { can, isAdmin } from '../auth.js';
import { currentUser, route } from '../http.js';
import { loadOrg } from '../org.js';

export const orgRouter = Router();

/**
 * The units, the roles and who holds them today. Everyone signed in reads it: it says who heads a unit or signs
 * for finance, as the org chart and the requests' paths do. What starts later is for those who assign roles.
 */
orgRouter.get(
  '/org',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const org = await loadOrg();
    const assign = isAdmin(viewer) || can(viewer, 'hr.manage');
    res.json({
      units: [...org.units.values()],
      roles: [...org.roles.values()],
      assignments: assign ? org.assignments : org.current,
      canManage: { units: can(viewer, 'settings.manage'), roles: isAdmin(viewer), assign },
    });
  }),
);

import { and, desc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../db/index.js';
import { notifications } from '../db/schema.js';
import { featureOfTab } from '../../shared/features.js';
import { remindersTitle } from '../../shared/morning.js';
import { hiddenFeatures, hiddenNotification } from '../features.js';
import { currentUser, route } from '../http.js';

export const notificationsRouter = Router();

notificationsRouter.get(
  '/notifications',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, viewer.id))
      .orderBy(desc(notifications.createdAt))
      .limit(100);
    // Notifications of a part that is hidden from this person wait until it is introduced.
    const hidden = await hiddenFeatures(viewer);
    const visible = (n: { type: string; linkTab?: string | null }) => {
      const tabFeature = n.linkTab ? featureOfTab(n.linkTab) : undefined;
      return !hiddenNotification(hidden, n.type) && !(tabFeature && hidden.has(tabFeature));
    };
    // A morning message is judged by what is in it, and keeps only what this person may see.
    const shown = rows.flatMap((n) => {
      if (!n.items) return visible(n) ? [n] : [];
      const items = n.items.filter(visible);
      if (visible(n) && n.linkTab) return [{ ...n, items }];
      return items.length > 0 ? [{ ...n, items, linkTab: null, linkId: null, ...(n.linkTab ? { title: remindersTitle(items.length), message: '' } : {}) }] : [];
    });
    res.json(
      shown.map((n) => ({
        id: String(n.id),
        title: n.title,
        message: n.message,
        type: n.type,
        linkTab: n.linkTab ?? undefined,
        linkId: n.linkId ?? undefined,
        items: n.items ?? undefined,
        isRead: n.isRead,
        date: n.createdAt.toISOString(),
      })),
    );
  }),
);

notificationsRouter.post(
  '/notifications/read-all',
  route(async (req, res) => {
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, currentUser(req).id));
    res.json({ success: true });
  }),
);

notificationsRouter.post(
  '/notifications/:id/read',
  route(async (req, res) => {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, Number(req.params.id) || 0), eq(notifications.userId, currentUser(req).id)));
    res.json({ success: true });
  }),
);

notificationsRouter.delete(
  '/notifications/:id',
  route(async (req, res) => {
    await db
      .delete(notifications)
      .where(and(eq(notifications.id, Number(req.params.id) || 0), eq(notifications.userId, currentUser(req).id)));
    res.json({ success: true });
  }),
);

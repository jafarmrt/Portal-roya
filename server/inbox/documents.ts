import { and, eq, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { InboxItem } from '../../shared/inbox.js';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import { audienceIncludes } from '../audience.js';
import { can } from '../auth.js';
import { db } from '../db/index.js';
import { documentAcks, documents, guides } from '../db/schema.js';
import type { InboxSource } from './types.js';

export const documentsInbox: InboxSource = {
  module: 'documents',

  async waiting({ viewer, now }) {
    const forMe = audienceIncludes({ departments: documents.targetDepartments, locations: documents.targetLocations, roles: documents.targetRoles, userIds: documents.targetUserIds }, viewer);
    const [toConfirm, reviews] = await Promise.all([
      db
        .select({ id: documents.id, title: documents.title, version: documents.version, versionNote: documents.versionNote, updatedAt: documents.updatedAt, confirmed: documentAcks.version })
        .from(documents)
        .leftJoin(documentAcks, and(eq(documentAcks.documentId, documents.id), eq(documentAcks.userId, viewer.id)))
        .where(
          and(
            eq(documents.requiresAck, true),
            or(isNull(documents.ownerId), ne(documents.ownerId, viewer.id)),
            forMe,
            or(isNull(documentAcks.version), sql`${documentAcks.version} < ${documents.ackVersion}`),
          ),
        ),
      // A document without an owner is the managers' to look at again.
      db
        .select({ id: documents.id, title: documents.title, reviewAt: documents.reviewAt })
        .from(documents)
        .where(and(isNotNull(documents.reviewAt), lte(documents.reviewAt, now), can(viewer, 'documents.manage') ? or(eq(documents.ownerId, viewer.id), isNull(documents.ownerId)) : eq(documents.ownerId, viewer.id))),
    ]);
    const items: InboxItem[] = toConfirm.map((d) => ({
      key: `document:${d.id}:${d.version}`,
      module: 'documents',
      kind: d.confirmed ? 'نسخهٔ تازهٔ سند' : 'سند خواندنی',
      title: d.title,
      detail: d.confirmed ? `نسخهٔ ${toPersianDigits(d.version)}${d.versionNote ? `: ${d.versionNote}` : ''}` : undefined,
      due: null,
      since: d.updatedAt.toISOString(),
      link: { tab: 'documents', id: d.id },
      open: 'باز کردن سند',
      actions: [{ id: 'read', label: 'خواندم', primary: true, call: { path: `/documents/${d.id}/ack` }, done: 'خواندن سند ثبت شد.' }],
    }));
    for (const d of reviews) {
      items.push({
        key: `document-review:${d.id}`,
        module: 'documents',
        kind: 'بازبینی سند',
        title: d.title,
        due: toJalali(d.reviewAt!),
        since: d.reviewAt!.toISOString(),
        link: { tab: 'documents', id: d.id },
        open: 'بازبینی',
        actions: [],
      });
    }
    return items;
  },
};

export const guidesInbox: InboxSource = {
  module: 'guides',

  async waiting({ viewer, now }) {
    const rows = await db
      .select({ id: guides.id, title: guides.title, reviewAt: guides.reviewAt })
      .from(guides)
      .where(and(isNotNull(guides.reviewAt), lte(guides.reviewAt, now), can(viewer, 'documents.manage') ? or(eq(guides.ownerId, viewer.id), isNull(guides.ownerId)) : eq(guides.ownerId, viewer.id)));
    return rows.map((g) => ({
      key: `guide-review:${g.id}`,
      module: 'guides',
      kind: 'بازبینی راهنما',
      title: g.title,
      due: toJalali(g.reviewAt!),
      since: g.reviewAt!.toISOString(),
      link: { tab: 'guides', id: g.id },
      open: 'بازبینی',
      actions: [],
    }));
  },
};

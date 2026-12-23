import { and, eq, gt, isNull, lte, ne, or } from 'drizzle-orm';
import type { InboxItem } from '../../shared/inbox.js';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import { audienceIncludes } from '../audience.js';
import { can } from '../auth.js';
import { db } from '../db/index.js';
import { employees, news, newsQuestions, newsReads } from '../db/schema.js';
import type { InboxSource } from './types.js';

export const newsInbox: InboxSource = {
  module: 'news',

  async waiting({ viewer, now }) {
    const forMe = audienceIncludes({ departments: news.targetDepartments, locations: news.targetLocations, roles: news.targetRoles, userIds: news.targetUserIds }, viewer);
    const [circulars, questions] = await Promise.all([
      db
        .select({ id: news.id, title: news.title, summary: news.summary, ackDeadline: news.ackDeadline, publishAt: news.publishAt, acknowledgedAt: newsReads.acknowledgedAt })
        .from(news)
        .leftJoin(newsReads, and(eq(newsReads.newsId, news.id), eq(newsReads.userId, viewer.id)))
        .where(
          and(
            eq(news.requiresAck, true),
            eq(news.isDraft, false),
            lte(news.publishAt, now),
            or(isNull(news.expiresAt), gt(news.expiresAt, now)),
            ne(news.authorId, viewer.id),
            isNull(newsReads.acknowledgedAt),
            forMe,
          ),
        ),
      db
        .select({ newsId: news.id, title: news.title, authorId: news.authorId, question: newsQuestions.question, createdAt: newsQuestions.createdAt, active: employees.isActive, hasAccount: employees.hasAccount })
        .from(newsQuestions)
        .innerJoin(news, eq(news.id, newsQuestions.newsId))
        .innerJoin(employees, eq(employees.id, news.authorId))
        .where(isNull(newsQuestions.answer))
        .orderBy(newsQuestions.createdAt),
    ]);
    const items: InboxItem[] = circulars.map((n) => ({
      key: `circular:${n.id}`,
      module: 'news',
      kind: 'بخشنامه',
      title: n.title,
      detail: n.summary || undefined,
      due: n.ackDeadline ? toJalali(n.ackDeadline) : null,
      since: n.publishAt.toISOString(),
      link: { tab: 'news', id: n.id },
      open: 'متن بخشنامه',
      actions: [{ id: 'read', label: 'خواندم', primary: true, call: { path: `/news/${n.id}/ack` }, done: 'خواندن بخشنامه ثبت شد.' }],
    }));
    // The publisher answers; the questions of one who has left fall to the news managers. One row per item.
    const byNews = new Map<string, typeof questions>();
    for (const q of questions) {
      if (q.authorId !== viewer.id && !(can(viewer, 'news.manage') && (!q.active || !q.hasAccount))) continue;
      byNews.set(q.newsId, [...(byNews.get(q.newsId) ?? []), q]);
    }
    for (const [newsId, asked] of byNews) {
      items.push({
        key: `question:${newsId}`,
        module: 'news',
        kind: asked.length > 1 ? `${toPersianDigits(asked.length)} پرسش بی‌پاسخ` : 'پرسش بی‌پاسخ',
        title: asked[0].title,
        detail: asked[0].question,
        due: null,
        since: asked[0].createdAt.toISOString(),
        link: { tab: 'news', id: newsId },
        open: 'پاسخ دادن',
        actions: [],
      });
    }
    return items;
  },
};

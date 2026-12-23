import { and, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { toPersianDigits } from '../../shared/jalali.js';
import { taskOpen } from '../../shared/tasks.js';
import { db } from '../db/index.js';
import { assignedTasks, employees } from '../db/schema.js';
import { fullName } from '../serializers.js';
import { namesInShort } from './names.js';
import type { InboxSource } from './types.js';

const OPEN = ['new', 'accepted', 'in_progress'] as const;
const other = alias(employees, 'inbox_task_person');

export const tasksInbox: InboxSource = {
  module: 'tasks',

  async waiting({ viewer }) {
    const rows = await db
      .select({ t: assignedTasks, from: { firstName: other.firstName, lastName: other.lastName } })
      .from(assignedTasks)
      .innerJoin(other, eq(other.id, assignedTasks.assignerId))
      .where(and(eq(assignedTasks.assigneeId, viewer.id), inArray(assignedTasks.status, [...OPEN])));
    return rows.map(({ t, from }) => {
      const answer = (status: string) => ({ path: `/tasks/${t.id}/status`, body: { status } });
      const done = { id: 'done', label: 'انجام شد', primary: t.status !== 'new', call: answer('done'), done: 'کار انجام‌شده ثبت شد.', undo: answer(t.status === 'new' ? 'accepted' : t.status) };
      return {
        key: `task:${t.id}`,
        module: 'tasks',
        kind: t.status === 'new' ? 'کار ارجاعی تازه' : 'کار ارجاعی',
        title: t.title,
        detail: t.note || undefined,
        from: fullName(from),
        due: t.dueDate,
        since: t.createdAt.toISOString(),
        link: { tab: 'tasks', id: t.groupId },
        open: t.status === 'new' ? 'جزئیات و رد کردن' : 'جزئیات',
        actions: t.status === 'new' ? [{ id: 'accept', label: 'می‌پذیرم', primary: true, call: answer('accepted'), done: 'کار را پذیرفتید.', stays: true }, done] : [done],
      };
    });
  },

  /** One row per task, however many colleagues it went to: who still has it, or who turned it down. */
  async given({ viewer, today }) {
    const rows = await db
      .select({ t: assignedTasks, to: { firstName: other.firstName, lastName: other.lastName } })
      .from(assignedTasks)
      .innerJoin(other, eq(other.id, assignedTasks.assigneeId))
      .where(and(eq(assignedTasks.assignerId, viewer.id), isNull(assignedTasks.assignerHiddenAt)));
    const groups = new Map<string, typeof rows>();
    for (const r of rows) groups.set(r.t.groupId, [...(groups.get(r.t.groupId) ?? []), r]);
    return [...groups.entries()].flatMap(([groupId, copies]) => {
      const open = copies.filter((c) => taskOpen(c.t.status));
      const declined = copies.filter((c) => c.t.status === 'declined' && !c.t.reassignedTo);
      const left = [...declined, ...open];
      if (left.length === 0) return [];
      const { t } = left[0];
      // The nearest date among those who still have it.
      const due = (open.length ? open : declined).map((c) => c.t.dueDate).sort()[0];
      const done = copies.filter((c) => c.t.status === 'done').length;
      const [status, tone] = declined.length
        ? ([declined.length === copies.length || copies.length === 1 ? 'رد شد' : `${toPersianDigits(declined.length)} نفر رد کرده‌اند`, 'stop'] as const)
        : due < today
          ? (['عقب‌افتاده', 'late'] as const)
          : open.every((c) => c.t.status === 'new')
            ? (['منتظر پاسخ', 'wait'] as const)
            : (['در دست انجام', 'busy'] as const);
      return [
        {
          key: `task:${groupId}`,
          module: 'tasks' as const,
          kind: 'کار ارجاعی',
          title: t.title,
          detail: copies.length > 1 ? `${toPersianDigits(done)} از ${toPersianDigits(copies.length)} نفر انجام داده‌اند` : declined[0]?.t.reply || undefined,
          to: namesInShort(left.map((c) => fullName(c.to))),
          status,
          tone,
          due,
          since: t.createdAt.toISOString(),
          link: { tab: 'tasks' as const, id: groupId },
        },
      ];
    });
  },
};

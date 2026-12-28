import { HR_FORMS } from '../../shared/hrServices.js';
import type { InboxItem, RequestItem } from '../../shared/inbox.js';
import { toPersianDigits } from '../../shared/jalali.js';
import { accessOf, openRequestsOf, tripLine, waitingItems } from '../routes/hr.js';
import { caseWaitingItems, openCasesOf } from '../routes/hrCases.js';
import { namesInShort } from './names.js';
import type { InboxSource } from './types.js';

/** The words of the button that opens what is waiting. */
const openLabel = (returned: boolean, detail: string) => (returned ? 'اصلاح' : /گزارش/.test(detail) ? 'نوشتن گزارش' : 'بررسی');

export const hrInbox: InboxSource = {
  module: 'hr',

  async waiting({ viewer }) {
    const [items, cases] = await Promise.all([accessOf(viewer).then(waitingItems), caseWaitingItems(viewer)]);
    return [
      ...items.map(
        (i): InboxItem => ({
          key: `hr:${i.kind}:${i.id}`,
          module: 'hr',
          kind: i.returned ? 'درخواست برگشت‌خورده' : i.detail === 'منتظر تأیید شما' ? 'تأیید درخواست' : i.detail,
          title: i.title,
          detail: i.plain?.about,
          due: null,
          since: i.since,
          link: { tab: 'hr', id: i.kind === 'batch' ? `list-${i.id}` : i.id },
          open: i.plain ? 'جزئیات' : openLabel(i.returned, i.detail),
          // Anything with an amount or a colleague's own papers is opened before it is approved.
          actions: i.plain
            ? [{ id: 'approve', label: 'تأیید', primary: true, wait: true, call: { path: `/hr/requests/${i.id}/decision`, body: { decision: 'approve' } }, done: 'درخواست تأیید شد.' }]
            : [],
          standingFor: i.standingFor || undefined,
        }),
      ),
      ...cases.map(
        (c): InboxItem => ({
          key: `hr:case:${c.id}`,
          module: 'hr',
          kind: c.returned ? 'فرم برگشت‌خورده' : 'فرم مدیران',
          title: c.title,
          detail: c.returned ? undefined : c.detail || undefined,
          from: c.requester !== `${viewer.firstName} ${viewer.lastName}`.trim() ? c.requester : undefined,
          due: null,
          since: c.since,
          link: { tab: 'hr', id: c.id },
          open: openLabel(c.returned, ''),
          actions: [],
          standingFor: c.standingFor || undefined,
        }),
      ),
    ];
  },

  async requests({ viewer }) {
    const [requests, cases] = await Promise.all([accessOf(viewer).then(openRequestsOf), openCasesOf(viewer)]);
    return [
      ...requests.map((r): RequestItem => {
        const step = r.steps.find((s) => s.step === r.currentStep);
        const inFinance = r.status === 'approved';
        return {
          key: `hr:request:${r.id}`,
          module: 'hr',
          kind: `درخواست ${toPersianDigits(r.number)}`,
          title: r.subject.id === viewer.id ? HR_FORMS[r.form].title.replace(/^فرم /, '') : `${HR_FORMS[r.form].label} ${r.subject.name}`,
          detail: r.form === 'mission' ? tripLine(r) : undefined,
          with: r.status === 'returned' ? 'خودتان' : inFinance ? (r.batch ? 'مالی' : 'منابع انسانی') : r.waitingOnMe ? 'خودتان' : namesInShort(r.waitingOn.map((p) => p?.name ?? '')),
          step: r.status === 'returned' ? 'برگشت برای اصلاح' : inFinance ? (r.batch ? 'در فهرست مساعده' : `منتظر فهرست ${toPersianDigits(r.nextListDate ?? '')}`) : (step?.label ?? ''),
          returned: r.status === 'returned',
          stuck: r.stuck,
          due: null,
          since: r.stepSince,
          link: { tab: 'hr', id: r.id },
        };
      }),
      ...cases.map(
        (c): RequestItem => ({
          key: `hr:case:${c.id}`,
          module: 'hr',
          kind: `فرم مدیران ${toPersianDigits(c.number)}`,
          title: c.title,
          with: c.waitingOnMe ? 'خودتان' : c.startsLater ? (c.steps.find((s) => s.step === c.currentStep)?.signer ?? '') : namesInShort(c.waitingOn.map((p) => p.name)),
          step:
            c.status === 'returned'
              ? 'برگشت برای اصلاح'
              : [c.steps.find((s) => s.step === c.currentStep)?.label ?? '', c.startsLater ? `(از ${toPersianDigits(c.startsLater)})` : ''].filter(Boolean).join(' '),
          returned: c.status === 'returned',
          stuck: c.stuck,
          due: null,
          since: c.stepSince,
          link: { tab: 'hr', id: `case-${c.id}` },
        }),
      ),
    ];
  },
};

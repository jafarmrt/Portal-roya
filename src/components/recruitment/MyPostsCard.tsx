import React from 'react';
import { Briefcase, ChevronLeft } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { STEP_SIGNERS, type ApprovalStep, type RequestStatus } from '../../../shared/recruitment';
import { useLive, useRecruitmentSummary, type NamedPerson } from './recruitmentStore';

interface MyPost {
  id: string;
  number: string;
  jobTitle: string;
  department: string;
  status: RequestStatus;
  headcount: number;
  currentStep: ApprovalStep | null;
  waitingOn: NamedPerson[];
  waitingOnMe: boolean;
  daysWaiting: number;
  candidates: { total: number; screening: number; interviews: number; decision: number; hired: number; reviewsForMe: number };
}

/** Where the post is: in its approval chain (with whom, since when), back for correction, or open with its candidates. */
function whereItIs(p: MyPost): { text: string; mine: boolean } {
  if (p.status === 'returned') return { text: p.waitingOnMe ? 'برای اصلاح نزد شماست' : 'برگشت برای اصلاح', mine: p.waitingOnMe };
  if (p.status === 'pending') {
    if (p.waitingOnMe) return { text: 'منتظر تأیید شما', mine: true };
    const who = p.waitingOn.map((w) => w.name).join('، ');
    const step = p.currentStep ? STEP_SIGNERS[p.currentStep] : 'تأیید';
    return { text: `نزد ${step}${who ? ` (${who})` : ''}${p.daysWaiting > 0 ? ` · ${toPersianDigits(p.daysWaiting)} روز` : ''}`, mine: false };
  }
  const c = p.candidates;
  if (c.reviewsForMe > 0) return { text: `${toPersianDigits(c.reviewsForMe)} رزومه منتظر نظر شما`, mine: true };
  const parts = [
    c.total === 0 ? 'هنوز متقاضی ندارد' : `${toPersianDigits(c.total)} متقاضی`,
    c.interviews > 0 ? `${toPersianDigits(c.interviews)} در مصاحبه` : '',
    c.decision > 0 ? `${toPersianDigits(c.decision)} در تصمیم نهایی` : '',
  ].filter(Boolean);
  return { text: parts.join(' · '), mine: false };
}

/**
 * «درخواست‌های نیروی من» on the dashboard: only for those who can ask for staff (unit heads, deputies), and
 * only while a request of theirs is open. One line per request; a tap opens it.
 */
export const MyPostsCard: React.FC = () => {
  const { setActiveTab, currentUser } = usePortal();
  const summary = useRecruitmentSummary();
  const enabled = Boolean(summary?.canCreate);
  const { data } = useLive(enabled, () => api.get<MyPost[]>('/api/recruitment/my-posts'), currentUser?.id);
  if (!enabled || !data || data.length === 0) return null;
  const posts = [...data].sort((a, b) => Number(whereItIs(b).mine) - Number(whereItIs(a).mine));
  return (
    <section className="bg-white border border-line/70 shadow-card rounded-3xl p-4 space-y-2.5" aria-labelledby="my-posts-title">
      <div className="flex items-center gap-2">
        <span className="p-1.5 bg-surface-strong text-brand-strong rounded-xl">
          <Briefcase className="w-4 h-4" />
        </span>
        <h2 id="my-posts-title" className="text-sm font-black text-ink">درخواست‌های نیروی من</h2>
      </div>
      <ul className="space-y-1">
        {posts.map((p) => {
          const where = whereItIs(p);
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setActiveTab('recruitment', p.id)}
                className={`w-full text-right flex items-center gap-2 px-2 py-2 rounded-xl hover:bg-surface ${where.mine ? 'bg-amber-50' : ''}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-ink truncate">
                    {p.jobTitle}
                    <span className="text-xs font-normal text-muted"> · {p.department}</span>
                  </span>
                  <span className={`block text-xs ${where.mine ? 'text-amber-800 font-bold' : 'text-muted'}`}>{where.text}</span>
                </span>
                {p.status === 'approved' && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-900" title="استخدام‌شده از تعداد درخواستی">
                    {toPersianDigits(p.candidates.hired)} از {toPersianDigits(p.headcount)}
                  </span>
                )}
                <ChevronLeft className="w-4 h-4 text-faint shrink-0" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

import React from 'react';
import { Briefcase, ChevronLeft } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { sharedRequest } from '../../lib/sharedRequest';
import { toPersianDigits } from '../../lib/jalali';
import type { RequestStatus } from '../../../shared/recruitment';
import { HomeCard } from '../dashboard/home/HomeCard';
import { useLive, useRecruitmentSummary, type NamedPerson } from './recruitmentStore';

interface MyPost {
  id: string;
  number: string;
  jobTitle: string;
  department: string;
  status: RequestStatus;
  headcount: number;
  currentSigner: string | null;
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
    const step = p.currentSigner ?? 'تأیید';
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

const loadPosts = sharedRequest(() => api.get<MyPost[]>('/api/recruitment/my-posts'));

/** The person's open staffing requests; none for someone who may not ask for staff, undefined while they are being read. */
export function useMyPosts(): MyPost[] | undefined {
  const { currentUser, featureOn } = usePortal();
  const summary = useRecruitmentSummary();
  const enabled = Boolean(summary?.canCreate);
  const { data, error } = useLive(enabled, () => loadPosts('mine'), currentUser?.id);
  if (featureOn('recruitment') && (!summary || (enabled && !data && !error))) return undefined;
  return data ?? [];
}

/**
 * «درخواست‌های نیروی من» on the dashboard: only for those who can ask for staff (unit heads, deputies), and
 * only while a request of theirs is open. One line per request; a tap opens it.
 */
export const MyPostsCard: React.FC = () => {
  const { setActiveTab } = usePortal();
  const data = useMyPosts();
  if (!data?.length) return null;
  const posts = [...data].sort((a, b) => Number(whereItIs(b).mine) - Number(whereItIs(a).mine));
  return (
    <HomeCard icon={<Briefcase />} title="درخواست‌های نیروی من" action={{ label: 'همه', onClick: () => setActiveTab('recruitment') }}>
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
    </HomeCard>
  );
};

import React from 'react';
import { AlertTriangle, CalendarClock, ClipboardCheck, FilePen, MessageSquareWarning, ShieldCheck, UserX } from 'lucide-react';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { card, meetingNo } from './parts';
import { useMeetingsLive } from './meetingsStore';

interface DeskMeeting {
  id: string;
  number: string;
  title: string;
  date: string | null;
  note: string;
}

export interface Desk {
  runs: boolean;
  toFix: DeskMeeting[];
  ready: DeskMeeting[];
  drafts: DeskMeeting[];
  extensions: number;
  noResponder: number;
  late: number;
}

const Group: React.FC<{ icon: React.ReactNode; title: string; tone: string; items: DeskMeeting[]; onOpen: (id: string) => void }> = ({ icon, title, tone, items, onOpen }) =>
  items.length === 0 ? null : (
    <section className={`${card} p-4 space-y-2`}>
      <h3 className={`text-sm font-black flex items-center gap-1.5 ${tone}`}>
        {icon} {title} ({toPersianDigits(items.length)})
      </h3>
      <ul className="space-y-1.5">
        {items.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => onOpen(m.id)} className="w-full text-right rounded-xl border border-line px-3 py-2 hover:border-brand-deep">
              <span className="text-xs font-black text-ink tabular-nums">{meetingNo(m.number)}</span> <span className="text-sm font-bold text-ink">{m.title}</span>
              <span className="block text-xs text-muted">
                {m.date ? `${toPersianDigits(m.date)} · ` : ''}
                {m.note}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

const Count: React.FC<{ icon: React.ReactNode; n: number; label: string; action: string; onClick: () => void }> = ({ icon, n, label, action, onClick }) =>
  n === 0 ? null : (
    <button type="button" onClick={onClick} className={`${card} p-4 text-right hover:border-brand-deep flex items-center gap-3`}>
      <span className="text-faint">{icon}</span>
      <span className="flex-1">
        <span className="block text-sm font-black text-ink">
          {toPersianDigits(n)} {label}
        </span>
        <span className="block text-xs text-sky-800">{action}</span>
      </span>
    </button>
  );

/**
 * «کارتابل دبیر»: the next things a secretary has to do, in one place, so nothing waits unseen: comments to
 * fix, minutes ready to be made final, new dates to decide, actions without anyone to answer them, late
 * actions and meetings held whose minutes were never sent.
 */
export const DeskView: React.FC<{ onOpenMeeting: (id: string) => void; onFollowUp: (filter: 'extension' | 'late' | 'open') => void }> = ({ onOpenMeeting, onFollowUp }) => {
  const { data, error } = useMeetingsLive(true, () => api.get<Desk>('/api/meetings/desk'));
  if (error) return <p className="text-sm text-danger-700">کارتابل بار نشد.</p>;
  if (!data) return <SkeletonRows rows={4} tall />;
  const empty = !data.toFix.length && !data.ready.length && !data.drafts.length && !data.extensions && !data.noResponder && !data.late;
  if (empty) return <EmptyState icon={<ClipboardCheck />} title="کاری منتظر شما نیست" hint="صورت‌جلسه‌هایی که دبیرشان هستید همه به‌روزند." />;
  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-3 gap-3">
        <Count icon={<CalendarClock className="w-5 h-5" />} n={data.extensions} label="درخواست تمدید منتظر تصمیم شما" action="بررسی درخواست‌ها" onClick={() => onFollowUp('extension')} />
        <Count icon={<UserX className="w-5 h-5" />} n={data.noResponder} label="اقدام باز بی‌پاسخ‌گو" action="واگذاری به همکار دیگر" onClick={() => onFollowUp('open')} />
        <Count icon={<AlertTriangle className="w-5 h-5" />} n={data.late} label="اقدام عقب‌افتاده در جلسه‌های شما" action="دیدن و پیگیری" onClick={() => onFollowUp('late')} />
      </div>
      <Group icon={<MessageSquareWarning className="w-4 h-4" />} title="نظر حاضران؛ صورت‌جلسه را اصلاح کنید" tone="text-red-800" items={data.toFix} onOpen={onOpenMeeting} />
      <Group icon={<ShieldCheck className="w-4 h-4" />} title="آمادهٔ نهایی شدن" tone="text-emerald-800" items={data.ready} onOpen={onOpenMeeting} />
      <Group icon={<FilePen className="w-4 h-4" />} title="جلسهٔ برگزارشده‌ای که صورت‌جلسه‌اش فرستاده نشده" tone="text-amber-900" items={data.drafts} onOpen={onOpenMeeting} />
    </div>
  );
};

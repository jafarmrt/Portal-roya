import React, { lazy, Suspense, useState } from 'react';
import { CalendarClock, ChevronDown, ChevronUp, Download, Eye, History, Loader2, Lock, Paperclip } from 'lucide-react';
import moment from 'moment-jalaali';
import { Avatar } from '../common/Avatar';
import { loadModule } from '../common/ErrorBoundary';
import { usePortal } from '../../context/PortalContext';
import { dayOccasions } from '../../lib/occasions';
import { formatDateTime, toPersianDigits, todayJalali } from '../../lib/jalali';
import { ACTION_EVENT_LABELS, actionOpen, actionStatus, meetingKindLabel, meetingStatus } from '../../../shared/meetings';
import type { ActionEventView, ActionOwnerView, MeetingFileView, MeetingPerson } from './meetingsStore';

/** A meeting's number (5032, 1405-01) kept left to right inside Persian text. */
export const meetingNo = (n: string) => (n ? `\u2066${toPersianDigits(n)}\u2069` : 'بی‌شماره');

export const pill = 'px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap';

export const MeetingStatusPill: React.FC<{ status: string }> = ({ status }) => {
  const s = meetingStatus(status);
  return <span className={`${pill} ${s.tone}`}>{s.label}</span>;
};

export const ActionStatusPill: React.FC<{ status: string; late?: number }> = ({ status, late = 0 }) => {
  const s = actionStatus(status);
  if (status === 'open' && late > 0) return <span className={`${pill} bg-red-100 text-red-800`}>{toPersianDigits(late)} روز گذشته</span>;
  return <span className={`${pill} ${s.tone}`}>{s.label}</span>;
};

export const KindPill: React.FC<{ kind: string; confidential?: boolean }> = ({ kind, confidential }) => (
  <span className="inline-flex items-center gap-1">
    <span className={`${pill} ${kind === 'external' ? 'bg-sky-100 text-sky-800' : 'bg-stone-100 text-stone-700'}`}>{meetingKindLabel(kind)}</span>
    {confidential && (
      <span className={`${pill} bg-stone-800 text-white inline-flex items-center gap-1`}>
        <Lock className="w-3 h-3" /> محرمانه
      </span>
    )}
  </span>
);

export const PersonChip: React.FC<{ person: MeetingPerson | null; prefix?: string; fallback?: string }> = ({ person, prefix, fallback = '—' }) => {
  if (!person) return <span className="text-xs text-muted">{prefix ? `${prefix}: ` : ''}{fallback}</span>;
  const [first, ...rest] = person.name.split(' ');
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft min-w-0">
      <Avatar src={person.avatarUrl} firstName={first ?? ''} lastName={rest.join(' ')} className="w-5 h-5 rounded-full text-[10px]" />
      <span className="truncate">
        {prefix ? `${prefix}: ` : ''}
        {person.name}
      </span>
    </span>
  );
};

/** The due date of an action, red once it has passed and the action is still open. */
export const DueText: React.FC<{ owner: Pick<ActionOwnerView, 'dueDate' | 'status' | 'originalDue' | 'extensions'> }> = ({ owner }) => {
  const today = todayJalali();
  if (!owner.dueDate) return <span className="text-xs text-muted">بدون موعد</span>;
  const open = actionOpen(owner.status);
  const tone = open && owner.dueDate < today ? 'text-red-700' : open && owner.dueDate === today ? 'text-amber-800' : 'text-muted';
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap ${tone}`}>
      <CalendarClock className="w-3.5 h-3.5" />
      موعد {toPersianDigits(owner.dueDate)}
      {owner.extensions > 0 && owner.originalDue && owner.originalDue !== owner.dueDate && (
        <span className="font-normal text-faint">(اول {toPersianDigits(owner.originalDue)}، {toPersianDigits(owner.extensions)} تمدید)</span>
      )}
    </span>
  );
};

/** Who an action belongs to: a colleague, a unit (and who answers for it) or an outside party (and its follower). */
export const OwnerLabel: React.FC<{ owner: ActionOwnerView }> = ({ owner }) => {
  if (owner.kind === 'person') return <PersonChip person={owner.responder} fallback={owner.label} />;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
      <span className="font-bold">{owner.kind === 'unit' ? `واحد ${owner.label.replace(/^واحد\s+/, '')}` : owner.label}</span>
      {owner.responder && <PersonChip person={owner.responder} prefix={owner.kind === 'unit' ? 'پاسخ‌گو' : 'پیگیر داخلی'} />}
    </span>
  );
};

export const History_: React.FC<{ events: ActionEventView[] }> = ({ events }) => {
  const [open, setOpen] = useState(false);
  if (events.length === 0) return null;
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 text-xs font-bold text-muted hover:text-ink" aria-expanded={open}>
        <History className="w-3.5 h-3.5" /> سابقه ({toPersianDigits(events.length)}) {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <ol className="mt-2 space-y-1.5 border-r-2 border-line pr-3">
          {events.map((e) => (
            <li key={e.id} className="text-xs text-ink-soft leading-relaxed">
              <span className="font-bold">{ACTION_EVENT_LABELS[e.kind] ?? e.kind}</span>
              {e.by && <span className="text-muted"> · {e.by}</span>}
              {e.onBehalf && <span className={`${pill} bg-violet-50 text-violet-900 mr-1`}>ثبت از طرف دبیر</span>}
              <span className="text-faint"> · {formatDateTime(e.at)}</span>
              {e.newDue && (
                <span className="text-muted">
                  {' '}
                  · {e.oldDue ? `${toPersianDigits(e.oldDue)} ← ` : ''}
                  {toPersianDigits(e.newDue)}
                </span>
              )}
              {e.reason && <div className="text-ink">{e.reason}</div>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

const PdfViewer = lazy(loadModule(() => import('../common/PdfViewer')));

const isPdf = (f: MeetingFileView) => f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.name);
const fileChip = 'inline-flex items-center gap-1 px-2 py-1 bg-surface border border-line text-xs text-ink hover:border-brand-deep';

/** One attached file: a PDF opens inside the portal, with its download beside it; any other file is a link. */
export const FileLink: React.FC<{ file: MeetingFileView }> = ({ file }) => {
  const [open, setOpen] = useState(false);
  if (!isPdf(file)) {
    return (
      <a href={file.url} target="_blank" rel="noreferrer" className={`${fileChip} rounded-lg`}>
        <Paperclip className="w-3.5 h-3.5" /> {file.name}
      </a>
    );
  }
  return (
    <span className="inline-flex max-w-full">
      <button type="button" className={`${fileChip} rounded-s-lg min-w-0`} aria-label={`نمایش ${file.name}`} title="نمایش در پرتال" onClick={() => setOpen(true)}>
        <Eye className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{file.name}</span>
      </button>
      <a href={file.url} download={file.name} className={`${fileChip} rounded-e-lg -ms-px shrink-0`} aria-label={`دانلود ${file.name}`} title="دانلود">
        <Download className="w-3.5 h-3.5" />
      </a>
      {open && (
        <Suspense fallback={<Loader2 className="w-4 h-4 m-1 animate-spin text-muted" />}>
          <PdfViewer file={file} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </span>
  );
};

export const FileLinks: React.FC<{ files: MeetingFileView[] }> = ({ files }) =>
  files.length === 0 ? null : (
    <div className="flex flex-wrap gap-1.5">
      {files.map((f) => (
        <FileLink key={f.url} file={f} />
      ))}
    </div>
  );

/** Tabs drawn as pills, as on the other pages of the portal. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; badge?: number }[]; value: T; onChange: (id: T) => void; label: string }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`px-4 py-2 text-sm font-bold rounded-full border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            value === t.id ? 'bg-action border-action text-white' : 'bg-white border-line text-ink-soft hover:border-brand-deep'
          }`}
        >
          {t.label}
          {t.badge ? <span className="min-w-5 h-5 px-1 rounded-full bg-amber-400 text-amber-950 text-xs flex items-center justify-center">{toPersianDigits(t.badge)}</span> : null}
        </button>
      ))}
    </div>
  );
}

export const card = 'bg-white border border-line rounded-2xl shadow-xs';

/** Why a Jalali day is not a working day (a Friday, an official or the organisation's holiday), or ''. */
export function useDayOff() {
  const { customHolidays } = usePortal();
  return (date: string) => {
    if (!/^\d{4}\/\d{2}\/\d{2}$/.test(date)) return '';
    const m = moment(date, 'jYYYY/jMM/jDD');
    if (!m.isValid()) return '';
    const day = dayOccasions(customHolidays, m.jYear(), m.jMonth() + 1, m.jDate());
    if (day?.isHoliday) return `تعطیل است (${day.title})`;
    return m.day() === 5 ? 'جمعه است' : '';
  };
}

/** A due date on a day off is allowed, with a word about it (reminders then wait for the next working day). */
export const HolidayHint: React.FC<{ date: string; className?: string }> = ({ date, className = '' }) => {
  const off = useDayOff()(date);
  if (!off) return null;
  return <p className={`text-xs text-amber-800 ${className}`}>این روز {off}؛ اگر عمدی نیست، روز کاری دیگری انتخاب کنید.</p>;
};

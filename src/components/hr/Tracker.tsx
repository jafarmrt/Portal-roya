import React from 'react';
import { AlarmClock, AlertTriangle, Check, ChevronLeft, CornerUpLeft, Smile } from 'lucide-react';
import { JALALI_MONTH_NAMES, toPersianDigits } from '../../lib/jalali';
import { formatRial, type HrStep, isSettlementStep, type MissionData, REMIND_AFTER_WORKDAYS, type AdvanceData } from '../../../shared/hrServices';
import { RATING_LABELS, type RatingScore } from '../../../shared/hrRating';
import type { HrRequestView, HrStepView } from './hrStore';
import { HrStatusPill, monthLabel, requestTitle, tripOver, whereItIs } from './parts';
import { FormTile } from './Catalog';

/** «۸ دی» for a Jalali 'YYYY/MM/DD'. */
export function shortDay(value: string | undefined | null) {
  const [, m, d] = (value ?? '').split('/').map(Number);
  return m && d ? `${toPersianDigits(d)} ${JALALI_MONTH_NAMES[m - 1]}` : toPersianDigits(value ?? '');
}

/** The tracker's short names for the steps (the full ones are in the request itself). */
const TRACK_LABELS: Record<HrStep, string> = {
  unitHead: 'مدیر واحد',
  deputy: 'معاونت',
  hr: 'منابع انسانی',
  finance: 'مدیر مالی',
  payment: 'پرداخت مالی',
  receipt: 'تأیید دریافت',
  report: 'گزارش هزینه‌ها',
  reportHead: 'تأیید مدیر واحد',
  reportHr: 'تأیید منابع انسانی',
  settle: 'تسویهٔ مالی',
};

interface Node {
  key: string;
  label: string;
  state: 'done' | 'current' | 'later';
  sub: string;
}

const names = (people: { name: string }[]) => people.slice(0, 2).map((p) => p.name).join('، ');
const since = (days: number) => (days <= 0 ? 'از امروز' : days === 1 ? 'از دیروز' : `از ${toPersianDigits(days)} روز پیش`);

/** What a step's node says under its name: who did it and when, with whom it waits, or who comes next. */
function stepNode(r: HrRequestView, s: HrStepView, ended: boolean): Node {
  const state = ended && s.state !== 'done' ? 'later' : s.state === 'skipped' ? 'later' : s.state;
  const sub =
    state === 'done'
      ? s.doneBy
        ? `${s.doneBy} · ${shortDay(s.doneAt)}`
        : ''
      : state === 'current'
        ? r.waitingOnMe || (s.step === 'report' && !tripOver(r)) || r.stuck
          ? whereItIs(r).text
          : `نزد ${names(r.waitingOn) || 'ایشان'} ${since(r.daysWaiting)}`
        : names(s.approvers);
  return { key: s.step, label: TRACK_LABELS[s.step], state, sub };
}

/**
 * The way of a request as nodes, like a parcel tracker. A mission's settlement after the trip is one node
 * until the trip is over; once it starts, the approvals and the advance before it become one done node.
 */
function nodesOf(r: HrRequestView): Node[] {
  const ended = r.status === 'rejected' || r.status === 'cancelled';
  const steps = r.steps.filter((s) => s.state !== 'skipped');
  const before = steps.filter((s) => !isSettlementStep(s.step));
  const after = steps.filter((s) => isSettlementStep(s.step));
  const settling = Boolean(r.currentStep && isSettlementStep(r.currentStep)) || (after.length > 0 && after.some((s) => s.state === 'done'));
  const sent: Node = { key: 'sent', label: 'ثبت', state: 'done', sub: shortDay(r.requestDate) };
  if (settling) {
    const last = [...before].reverse().find((s) => s.doneAt);
    return [
      sent,
      { key: 'trip', label: r.advancePaid > 0 ? 'مأموریت و مساعده' : 'تأیید مأموریت', state: 'done', sub: last ? shortDay(last.doneAt) : '' },
      ...after.map((s) => stepNode(r, s, ended)),
    ];
  }
  const nodes = [sent, ...before.map((s) => stepNode(r, s, ended))];
  if (after.length > 0) nodes.push({ key: 'settle', label: 'تسویه بعد از برگشت', state: 'later', sub: '' });
  // An advance goes on with HR's list to finance once it is approved.
  if (r.form === 'advance') {
    const approved = r.status === 'approved';
    nodes.push({ key: 'list', label: 'پرداخت مالی', state: approved ? 'current' : 'later', sub: approved ? whereItIs(r).text : 'با فهرست مساعده' });
  }
  return nodes;
}

const Dot: React.FC<{ state: Node['state'] }> = ({ state }) =>
  state === 'done' ? (
    <span className="relative z-10 w-6 h-6 rounded-full bg-emerald-500 text-white grid place-items-center">
      <Check className="w-3.5 h-3.5" strokeWidth={3} />
    </span>
  ) : state === 'current' ? (
    <span className="relative z-10 w-6 h-6 rounded-full bg-amber-100 border-[3px] border-amber-400" />
  ) : (
    <span className="relative z-10 w-6 h-6 rounded-full bg-white border-[3px] border-line-strong" />
  );

/** The nodes in one row; on a narrow screen the row scrolls sideways. */
export const TrackSteps: React.FC<{ request: HrRequestView }> = ({ request }) => {
  const nodes = nodesOf(request);
  return (
    <div className="overflow-x-auto -mx-1 px-1">
      <ol className="flex min-w-max sm:min-w-0" aria-label="مسیر درخواست">
        {nodes.map((n, i) => (
          <li key={n.key} className="relative flex-1 min-w-[6.5rem] flex flex-col items-center gap-1 text-center px-1">
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-[10.5px] h-[3px] ${n.state === 'later' ? 'bg-line' : 'bg-emerald-500'}`}
                style={{ left: '50%', width: '100%' }}
              />
            )}
            <Dot state={n.state} />
            <span className={`text-xs font-bold ${n.state === 'current' ? 'text-amber-800' : n.state === 'done' ? 'text-ink' : 'text-muted'}`}>{n.label}</span>
            {n.sub && <span className="text-[11px] text-faint leading-snug max-w-[9rem]">{n.sub}</span>}
            <span className="sr-only">{n.state === 'done' ? 'انجام شد' : n.state === 'current' ? 'در جریان' : 'بعداً'}</span>
          </li>
        ))}
      </ol>
    </div>
  );
};

/** One line under the title: the dates and the money, and for whom when someone else sent it. */
export function requestMeta(r: HrRequestView, me: string | undefined) {
  const parts: string[] = [];
  if (r.form === 'mission') {
    const d = r.data as Partial<MissionData>;
    if (d.fromDate && d.toDate) parts.push(`${toPersianDigits(d.fromDate.slice(5))} تا ${toPersianDigits(d.toDate.slice(5))}`);
    if (r.amount > 0) parts.push(`مساعده ${formatRial(r.amount)} ریال`);
  } else if (r.form === 'advance') {
    const d = r.data as Partial<AdvanceData>;
    if (d.month) parts.push(`از حقوق ${monthLabel(d.month)}`);
  }
  if (r.subject.id && me && r.subject.id !== me) parts.push(`برای ${r.subject.name}`);
  return parts.join(' · ');
}

/** A request on its way in «درخواست‌های من»: the tracker, and a strip on what happens next. */
export const RequestTracker: React.FC<{ request: HrRequestView; me: string | undefined; onOpen: () => void }> = ({
  request: r,
  me,
  onOpen,
}) => {
  const where = whereItIs(r);
  const preTrip = r.currentStep === 'report' && !tripOver(r);
  const remindable = r.status === 'pending' && !r.waitingOnMe && !r.stuck && !preTrip;
  const note =
    r.status === 'returned'
      ? { icon: <CornerUpLeft className="w-4 h-4" />, text: r.waitingOnMe ? 'برای اصلاح برگشته است؛ باز کنید، درست کنید و دوباره بفرستید.' : where.text, strong: r.waitingOnMe }
      : r.stuck
        ? { icon: <AlertTriangle className="w-4 h-4" />, text: `${where.text}؛ منابع انسانی باید آن را در تنظیمات تعیین کند.`, strong: true }
        : r.waitingOnMe
          ? { icon: <AlarmClock className="w-4 h-4" />, text: where.text, strong: true }
          : remindable
            ? { icon: <AlarmClock className="w-4 h-4" />, text: `اگر کار بیش از ${toPersianDigits(REMIND_AFTER_WORKDAYS)} روز کاری نزد ${names(r.waitingOn) || 'ایشان'} بماند، پرتال خودش یادآوری می‌کند.`, strong: false }
            : { icon: <AlarmClock className="w-4 h-4" />, text: where.text, strong: false };
  const strong = note.strong || r.waitingOnMe;
  return (
    <li className={`rounded-3xl border bg-white overflow-hidden transition-colors hover:border-red-200 ${strong ? 'border-amber-300' : 'border-line'}`}>
      <button type="button" onClick={onOpen} className="w-full text-right p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <FormTile form={r.form} />
          <span className="text-sm sm:text-base font-black text-ink">{requestTitle(r)}</span>
          <span className="text-xs text-muted">{requestMeta(r, me)}</span>
          <span className="flex-1" />
          <HrStatusPill request={r} />
        </div>
        <TrackSteps request={r} />
      </button>
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 sm:px-5 py-2.5 text-xs ${strong ? 'bg-amber-50 text-amber-900' : 'bg-surface-soft text-muted'}`}>
        <span className="shrink-0">{note.icon}</span>
        <span className={`flex-1 min-w-0 ${strong ? 'font-bold' : ''}`}>{note.text}</span>
        <button type="button" onClick={onOpen} className="flex items-center gap-0.5 font-bold text-red-800 hover:underline">
          جزئیات، لغو و چاپ <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      </div>
    </li>
  );
};

/** A finished request in «درخواست‌های من»: one line, with the rating it asks for. */
export const DoneRow: React.FC<{ request: HrRequestView; me: string | undefined; onOpen: () => void; rating?: RatingScore | 'pending' }> = ({ request: r, me, onOpen, rating }) => (
  <li>
    <button type="button" onClick={onOpen} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 p-3 sm:px-4 rounded-2xl border border-line bg-white hover:border-red-200 text-right">
      <FormTile form={r.form} />
      <span className="text-sm font-black text-ink">{requestTitle(r)}</span>
      <span className="text-xs text-faint">{[requestMeta(r, me), shortDay(r.requestDate)].filter(Boolean).join(' · ')}</span>
      <span className="flex-1" />
      {rating === 'pending' ? (
        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 text-violet-900 text-xs font-bold">
          <Smile className="w-3.5 h-3.5" /> امتیاز بدهید
        </span>
      ) : rating ? (
        <span className="flex items-center gap-1 text-xs text-muted">
          <Smile className="w-3.5 h-3.5" /> نظر شما: {RATING_LABELS[rating]}
        </span>
      ) : null}
      <HrStatusPill request={r} />
    </button>
  </li>
);

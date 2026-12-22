import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, CheckCheck, FileText, History, MessageCircleQuestion, Pencil, Plus, Printer, RotateCcw, Send, Trash2, Undo2, UserRoundCheck, X } from 'lucide-react';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { inputClass, labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { Letterhead, PrintPortal } from '../common/PrintSheet';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime, todayJalali, toPersianDigits } from '../../lib/jalali';
import { PROBATION_MAX, PROBATION_MIN } from '../../../shared/candidates';
import {
  CONCERN_MAX,
  DOCUMENTS,
  DOCUMENTS_FORM,
  dueDateOf,
  INTRO_FORM,
  ITEM_DETAILS_MAX,
  ITEM_TITLE_MAX,
  ITEMS_MAX,
  NOTE_MAX,
  ONBOARDING_ACTION_LABELS,
  ONBOARDING_FORM,
  ONBOARDING_STATUS_LABELS,
  type Phase,
  phaseLabel,
  PHASES,
  type PlanStatus,
  type Responsible,
  RESPONSIBLES,
} from '../../../shared/onboarding';
import { recruitmentChanged, useCloseWhenGone } from './recruitmentStore';
import { type OnboardingDetail, type OnboardingItemView, useOnboardingPlan, useProbationReview } from './onboardingStore';
import { ProbationSection, ReviewSheet } from './ProbationSection';
import { PersonSelect } from './HiringPlanPanel';
import { InPlaceOf, PeoplePicker } from './parts';

// Phase 3: one colleague's onboarding plan (F-HR-033): who does what by when, the documents to bring
// (F-HR-002), the letter to the unit (F-HR-007), the colleague's concerns, and its history.

const TONES: Record<PlanStatus, string> = {
  draft: 'bg-stone-200 text-stone-700',
  pending: 'bg-amber-100 text-amber-900',
  active: 'bg-sky-100 text-sky-900',
  returned: 'bg-orange-100 text-orange-900',
  done: 'bg-emerald-100 text-emerald-900',
  cancelled: 'bg-stone-200 text-stone-600',
};

export const OnboardingStatusPill: React.FC<{ status: PlanStatus }> = ({ status }) => (
  <span className={`px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap ${TONES[status]}`}>{ONBOARDING_STATUS_LABELS[status]}</span>
);

async function act(url: string, body: unknown, done?: string) {
  try {
    await api.post(url, body);
    if (done) toast.success(done);
    recruitmentChanged();
    return true;
  } catch (err) {
    toast.error(errorMessage(err));
    return false;
  }
}

const responsibleLabel = (r: Responsible) => RESPONSIBLES.find((x) => x.id === r)?.label ?? '';

// ---- Editing (HR) ----

interface ItemDraft {
  id?: string;
  title: string;
  details: string;
  phase: Phase;
  responsible: Responsible;
  assigneeId: string | null;
  dueDate: string;
}

const Editor: React.FC<{ plan: OnboardingDetail; onDone: () => void }> = ({ plan, onDone }) => {
  const id = useId();
  const [form, setForm] = useState({
    employeeId: plan.ids.employeeId,
    startDate: plan.startDate,
    probationMonths: plan.probationMonths,
    ownerId: plan.ids.ownerId,
    buddyId: plan.ids.buddyId,
    followUpId: plan.ids.followUpId,
    meetingDate: plan.meetingDate,
    attendeeIds: plan.attendeeIds,
    guests: plan.guests,
    documents: plan.documents,
    documentsDue: plan.documentsDue,
  });
  const [items, setItems] = useState<ItemDraft[]>(
    plan.items.map((i) => ({ id: i.id, title: i.title, details: i.details, phase: i.phase, responsible: i.responsible, assigneeId: i.assigneeId, dueDate: i.dueDate })),
  );
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(key: K, v: (typeof form)[K]) => setForm({ ...form, [key]: v });
  const setItem = (i: number, next: Partial<ItemDraft>) => setItems(items.map((it, j) => (j === i ? { ...it, ...next } : it)));
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/api/recruitment/onboarding/${plan.id}`, { ...form, items });
      toast.success('برنامه ذخیره شد.');
      recruitmentChanged();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5">
      <section className="grid sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor={`${id}-start`} className={labelClass}>تاریخ شروع به کار</label>
          <JalaliDateInput id={`${id}-start`} value={form.startDate} onChange={(v) => set('startDate', v)} required />
        </div>
        <div>
          <label htmlFor={`${id}-months`} className={labelClass}>دورهٔ آزمایشی (ماه)</label>
          <select id={`${id}-months`} value={form.probationMonths} onChange={(e) => set('probationMonths', Number(e.target.value))} className={inputClass}>
            {Array.from({ length: PROBATION_MAX - PROBATION_MIN + 1 }, (_, i) => PROBATION_MIN + i).map((m) => (
              <option key={m} value={m}>
                {toPersianDigits(m)} ماه
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-employee`} className={labelClass}>حساب پرتال همکار</label>
          <PersonSelect id={`${id}-employee`} value={form.employeeId} onChange={(v) => set('employeeId', v)} empty="هنوز حساب ندارد" />
        </div>
        <div>
          <label htmlFor={`${id}-owner`} className={labelClass}>متولی جامعه‌پذیری در واحد</label>
          <PersonSelect id={`${id}-owner`} value={form.ownerId} onChange={(v) => set('ownerId', v)} empty="تعیین نشده" />
        </div>
        <div>
          <label htmlFor={`${id}-buddy`} className={labelClass}>همراه</label>
          <PersonSelect id={`${id}-buddy`} value={form.buddyId} onChange={(v) => set('buddyId', v)} empty="تعیین نشده" />
        </div>
        <div>
          <label htmlFor={`${id}-follow`} className={labelClass}>مسئول پیگیری (منابع انسانی)</label>
          <PersonSelect id={`${id}-follow`} value={form.followUpId} onChange={(v) => set('followUpId', v)} empty="تعیین نشده" />
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-black text-ink">جلسهٔ طرح‌ریزی</h3>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor={`${id}-meeting`} className={labelClass}>تاریخ جلسه</label>
            <JalaliDateInput id={`${id}-meeting`} value={form.meetingDate} onChange={(v) => set('meetingDate', v)} />
          </div>
          <div className="sm:col-span-2">
            <span className={labelClass}>حاضران</span>
            <PeoplePicker value={form.attendeeIds} onChange={(v) => set('attendeeIds', v)} max={15} label="حاضران جلسه" />
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-black text-ink">مدارک مورد نیاز ({DOCUMENTS_FORM.code})</h3>
        <div className="grid sm:grid-cols-2 gap-1.5">
          {DOCUMENTS.map((d) => (
            <label key={d.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={Boolean(form.documents[d.id])} onChange={(e) => set('documents', { ...form.documents, [d.id]: e.target.checked })} />
              {d.label}
              {d.menOnly && <span className="text-xs text-faint">(آقایان)</span>}
            </label>
          ))}
        </div>
        <div className="w-52">
          <label htmlFor={`${id}-docs`} className={labelClass}>مهلت تحویل مدارک</label>
          <JalaliDateInput id={`${id}-docs`} value={form.documentsDue} onChange={(v) => set('documentsDue', v)} />
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-black text-ink">آیتم‌های جامعه‌پذیری</h3>
        <ul className="space-y-2">
          {items.map((it, i) => (
            <li key={it.id ?? `new-${i}`} className="p-3 rounded-xl border border-line bg-white grid sm:grid-cols-6 gap-2">
              <div className="sm:col-span-3">
                <label htmlFor={`${id}-t${i}`} className={labelClass}>عنوان</label>
                <input id={`${id}-t${i}`} value={it.title} maxLength={ITEM_TITLE_MAX} onChange={(e) => setItem(i, { title: e.target.value })} className={inputClass} />
              </div>
              <div className="sm:col-span-1">
                <label htmlFor={`${id}-p${i}`} className={labelClass}>زمان</label>
                <select id={`${id}-p${i}`} value={it.phase} onChange={(e) => setItem(i, { phase: e.target.value as Phase, dueDate: dueDateOf(form.startDate, e.target.value as Phase) })} className={inputClass}>
                  {PHASES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`${id}-a${i}`} className={labelClass}>مسئول</label>
                <PersonSelect id={`${id}-a${i}`} value={it.assigneeId} onChange={(v) => setItem(i, { assigneeId: v })} empty="انتخاب کنید" />
              </div>
              <div className="sm:col-span-4">
                <label htmlFor={`${id}-d${i}`} className={labelClass}>شرح</label>
                <input id={`${id}-d${i}`} value={it.details} maxLength={ITEM_DETAILS_MAX} onChange={(e) => setItem(i, { details: e.target.value })} className={inputClass} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`${id}-due${i}`} className={labelClass}>موعد</label>
                <JalaliDateInput id={`${id}-due${i}`} value={it.dueDate} onChange={(v) => setItem(i, { dueDate: v })} />
              </div>
              <div className="sm:col-span-6 flex justify-end">
                <button type="button" onClick={() => setItems(items.filter((_, j) => j !== i))} className="flex items-center gap-1 text-xs font-bold text-danger-800 hover:underline">
                  <Trash2 className="w-3.5 h-3.5" /> حذف آیتم
                </button>
              </div>
            </li>
          ))}
        </ul>
        {items.length < ITEMS_MAX && (
          <button
            type="button"
            onClick={() => setItems([...items, { title: '', details: '', phase: 'W1', responsible: 'hr', assigneeId: form.followUpId, dueDate: dueDateOf(form.startDate, 'W1') }])}
            className="flex items-center gap-1 text-sm font-bold text-brand-strong hover:underline"
          >
            <Plus className="w-4 h-4" /> افزودن آیتم
          </button>
        )}
      </section>

      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> ذخیره
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          انصراف
        </button>
      </div>
    </div>
  );
};

// ---- Reading and doing ----

const ItemRow: React.FC<{ plan: OnboardingDetail; item: OnboardingItemView }> = ({ plan, item }) => {
  const late = !item.done && item.dueDate < todayJalali();
  const base = `/api/recruitment/onboarding/${plan.id}/items/${item.id}`;
  return (
    <li className="p-3 rounded-xl border border-line bg-white space-y-1.5">
      <div className="flex flex-wrap items-start gap-2">
        <span className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${item.confirmed ? 'bg-emerald-600 text-white' : item.done ? 'bg-sky-500 text-white' : 'bg-surface border border-line-strong'}`} aria-hidden>
          {item.confirmed ? <CheckCheck className="w-3.5 h-3.5" /> : item.done ? <Check className="w-3.5 h-3.5" /> : null}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-ink">{item.title}</p>
          {item.details && <p className="text-xs text-muted">{item.details}</p>}
          <p className={`text-xs ${late ? 'text-danger-700 font-bold' : 'text-faint'}`}>
            {item.assignee?.name ?? responsibleLabel(item.responsible)} · تا {formatDate(item.dueDate)}
            {late && ' · عقب افتاده'}
          </p>
          {item.done && (
            <p className="text-xs text-muted">
              انجام شد: {item.done.by} · {formatDateTime(item.done.at)}
              {item.confirmed ? ` · تأیید همکار: ${item.confirmed.by}` : ' · منتظر تأیید همکار'}
            </p>
          )}
          {item.note && <p className="text-xs text-muted">«{item.note}»</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {item.can.done && !item.done && (
            <button type="button" onClick={() => act(`${base}/done`, {}, 'ثبت شد.')} className={secondaryButtonClass}>
              <Check className="w-4 h-4" /> انجام شد
            </button>
          )}
          {item.can.done && item.done && !item.confirmed && (
            <button type="button" onClick={() => act(`${base}/done`, { undo: true })} className="flex items-center gap-1 text-xs font-bold text-muted hover:underline">
              <Undo2 className="w-3.5 h-3.5" /> برگرداندن
            </button>
          )}
          {item.can.confirm && (
            <button type="button" onClick={() => act(`${base}/confirm`, {}, 'تأیید شد.')} className={primaryButtonClass}>
              <UserRoundCheck className="w-4 h-4" /> تأیید می‌کنم
            </button>
          )}
        </div>
      </div>
    </li>
  );
};

const Concerns: React.FC<{ plan: OnboardingDetail }> = ({ plan }) => {
  const [text, setText] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  if (!plan.can.concern && plan.concerns.length === 0) return null;
  return (
    <section>
      <h3 className="text-sm font-black text-ink mb-2 flex items-center gap-1.5">
        <MessageCircleQuestion className="w-4 h-4" /> دغدغه‌ها
      </h3>
      <ul className="space-y-2">
        {plan.concerns.map((c) => (
          <li key={c.id} className="p-3 rounded-xl bg-surface text-sm space-y-1">
            <p className="whitespace-pre-line text-ink">{c.text}</p>
            <p className="text-xs text-faint">
              {c.byName} · {formatDateTime(c.at)}
            </p>
            {c.answer ? (
              <p className="text-sm text-ink border-r-2 border-brand pr-2 whitespace-pre-line">
                {c.answer}
                <span className="block text-xs text-faint">
                  {c.answeredBy} · {formatDateTime(c.answeredAt)}
                </span>
              </p>
            ) : (
              plan.can.answer && (
                <div className="flex gap-2">
                  <input
                    aria-label="پاسخ"
                    value={answers[c.id] ?? ''}
                    maxLength={CONCERN_MAX}
                    onChange={(e) => setAnswers({ ...answers, [c.id]: e.target.value })}
                    placeholder="پاسخ منابع انسانی…"
                    className={`${inputClass} flex-1`}
                  />
                  <button type="button" onClick={() => act(`/api/recruitment/onboarding/${plan.id}/concerns/${c.id}/answer`, { answer: answers[c.id] ?? '' }, 'پاسخ ثبت شد.')} className={secondaryButtonClass}>
                    پاسخ
                  </button>
                </div>
              )
            )}
          </li>
        ))}
      </ul>
      {plan.can.concern && (
        <div className="mt-2 space-y-2">
          <label htmlFor={`concern-${plan.id}`} className={labelClass}>
            دغدغه یا مشکلی دارید؟ برای مدیر منابع انسانی بنویسید.
          </label>
          <textarea id={`concern-${plan.id}`} rows={2} value={text} maxLength={CONCERN_MAX} onChange={(e) => setText(e.target.value)} className={inputClass} />
          <button
            type="button"
            disabled={!text.trim()}
            onClick={async () => {
              if (await act(`/api/recruitment/onboarding/${plan.id}/concerns`, { text }, 'دغدغهٔ شما برای منابع انسانی فرستاده شد.')) setText('');
            }}
            className={secondaryButtonClass}
          >
            <Send className="w-4 h-4" /> فرستادن
          </button>
        </div>
      )}
    </section>
  );
};

const Decision: React.FC<{ plan: OnboardingDetail }> = ({ plan }) => {
  const [comment, setComment] = useState('');
  return (
    <section className="p-3 rounded-2xl border border-amber-300 bg-amber-50 space-y-2">
      <p className="text-sm font-bold text-ink">این برنامه منتظر تأیید شماست.</p>
      <InPlaceOf name={plan.approvesInPlaceOf} />
      <textarea aria-label="نظر" rows={2} value={comment} maxLength={NOTE_MAX} onChange={(e) => setComment(e.target.value)} placeholder="نظر (برای برگشت لازم است)" className={inputClass} />
      <div className="flex gap-2">
        <button type="button" onClick={() => act(`/api/recruitment/onboarding/${plan.id}/decision`, { decision: 'approve', comment }, 'برنامه تأیید شد.')} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> تأیید
        </button>
        <button type="button" onClick={() => act(`/api/recruitment/onboarding/${plan.id}/decision`, { decision: 'return', comment }, 'برنامه برگشت داده شد.')} className={secondaryButtonClass}>
          <RotateCcw className="w-4 h-4" /> برگشت برای اصلاح
        </button>
      </div>
    </section>
  );
};

// ---- Printed forms ----

type Sheet = 'plan' | 'documents' | 'intro' | 'review';

const PlanSheet: React.FC<{ plan: OnboardingDetail }> = ({ plan }) => (
  <div className="sheet-page staff-form">
    <Letterhead title={ONBOARDING_FORM.title} />
    <div className="staff-meta">
      شمارهٔ سند: {ONBOARDING_FORM.code} · شمارهٔ بازنگری: {toPersianDigits(plan.formRevision)} · {plan.personName} · {plan.jobTitle} ({plan.department}) · شروع {formatDate(plan.startDate)} · پایان دورهٔ آزمایشی {formatDate(plan.probationEnd)}
    </div>
    <div className="staff-meta">
      متولی جامعه‌پذیری: {plan.owner?.name ?? '—'} · همراه: {plan.buddy?.name ?? '—'} · مسئول پیگیری: {plan.followUp?.name ?? '—'}
      {plan.meetingDate && ` · جلسهٔ طرح‌ریزی ${formatDate(plan.meetingDate)}`}
      {plan.attendees.length > 0 && ` (حاضران: ${plan.attendees.map((a) => a.name).join('، ')})`}
    </div>
    <table className="staff-grid">
      <thead>
        <tr>
          <th>ردیف</th>
          <th>شرح</th>
          <th>متولی انجام</th>
          {PHASES.map((p) => (
            <th key={p.id}>{p.id === 'before' ? 'پیش از ورود' : p.id === 'day1' ? 'روز نخست' : p.id}</th>
          ))}
          <th>وضعیت انجام</th>
        </tr>
      </thead>
      <tbody>
        {plan.items.map((i, n) => (
          <tr key={i.id}>
            <td>{toPersianDigits(n + 1)}</td>
            <td>
              <b>{i.title}</b>
              {i.details && <div>{i.details}</div>}
            </td>
            <td>{i.assignee?.name ?? responsibleLabel(i.responsible)}</td>
            {PHASES.map((p) => (
              <td key={p.id} className={p.id === i.phase ? 'staff-grid-on' : ''}>
                {p.id === i.phase ? '●' : ''}
              </td>
            ))}
            <td>{i.confirmed ? 'انجام و تأیید شد' : i.done ? 'انجام شد' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
    <section className="staff-box">
      <div className="staff-box-title">تأیید مدیرعامل:</div>
      <div className="staff-sign">
        {plan.approvedBy ? <span>تأیید الکترونیکی: {plan.approvedBy.name} · {formatDateTime(plan.approvedBy.at)}</span> : <span className="staff-sign-empty">تاریخ و امضاء</span>}
      </div>
    </section>
  </div>
);

const DocumentsSheet: React.FC<{ plan: OnboardingDetail }> = ({ plan }) => (
  <div className="sheet-page staff-form">
    <Letterhead title={DOCUMENTS_FORM.title} />
    <div className="staff-meta">
      شمارهٔ سند: {DOCUMENTS_FORM.code} · شمارهٔ بازنگری: {toPersianDigits(DOCUMENTS_FORM.revision)}
    </div>
    <section className="staff-box">
      <div className="staff-box-body">
        همکار گرامی {plan.personName}، لطفاً مدارک مشخص‌شدهٔ زیر را{plan.documentsDue ? ` حداکثر تا ${formatDate(plan.documentsDue)}` : ''} به واحد اداری ارائه فرمایید. با سپاس، واحد اداری و منابع انسانی
      </div>
    </section>
    <ul className="staff-checklist">
      {DOCUMENTS.map((d) => (
        <li key={d.id}>
          <span>{plan.documents[d.id] ? '☑' : '☐'}</span> {d.label}
        </li>
      ))}
    </ul>
    <p className="staff-meta">توجه: ارائهٔ اصل مدارک به هنگام ارائهٔ کپی جهت تطبیق الزامی است.</p>
  </div>
);

const IntroSheet: React.FC<{ plan: OnboardingDetail }> = ({ plan }) => (
  <div className="sheet-page staff-form">
    <Letterhead title={INTRO_FORM.title} />
    <div className="staff-meta">
      شمارهٔ سند: {INTRO_FORM.code} · شمارهٔ بازنگری: {toPersianDigits(INTRO_FORM.revision)}
    </div>
    <section className="staff-box">
      <div className="staff-box-body">
        <p>مدیر محترم واحد {plan.department}{plan.owner ? ` (${plan.owner.name})` : ''}</p>
        <p>
          احتراماً {plan.personName} جهت گذراندن دورهٔ آزمایشی به مدت {toPersianDigits(plan.probationMonths)} ماه در سمت {plan.jobTitle} از تاریخ {formatDate(plan.startDate)} به حضورتان معرفی می‌گردد.
        </p>
      </div>
      <div className="staff-sign">
        <span className="staff-sign-empty">امضاء مدیر اداری و منابع انسانی · تاریخ</span>
      </div>
    </section>
  </div>
);

// ---- The modal ----

export const OnboardingModal: React.FC<{ id: string; onClose: () => void }> = ({ id, onClose }) => {
  const { data: plan, error, gone } = useOnboardingPlan(id);
  useCloseWhenGone(gone, plan, onClose);
  // Phase 4: HR and the CEO read the review from the start; a reviewer once it opens.
  const reviewReadable = Boolean(plan?.review) && (plan?.can.full || plan?.review?.status !== 'none');
  const { data: review } = useProbationReview(reviewReadable ? id : null);
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<Sheet>('plan');
  const print = (s: Sheet) => {
    setSheet(s);
    window.setTimeout(() => window.print(), 50);
  };
  const close = async (path: 'finish' | 'cancel' | 'reopen', confirmText: string, done: string) => {
    if (!window.confirm(confirmText)) return;
    await act(`/api/recruitment/onboarding/${id}/${path}`, {}, done);
  };
  const byPhase = PHASES.map((p) => ({ phase: p, items: (plan?.items ?? []).filter((i) => i.phase === p.id) })).filter((g) => g.items.length > 0);
  return (
    <Modal
      title={plan ? `جامعه‌پذیری ${plan.personName}` : 'برنامهٔ جامعه‌پذیری'}
      subtitle={plan ? `${plan.jobTitle} · ${plan.department} · شروع ${formatDate(plan.startDate)} · پایان دورهٔ آزمایشی ${formatDate(plan.probationEnd)}` : undefined}
      icon={<UserRoundCheck className="w-5 h-5" />}
      onClose={onClose}
      size="xl"
      footer={
        <div className="flex flex-wrap justify-between gap-2 w-full">
          <div className="flex flex-wrap gap-2">
            {plan?.can.edit && !editing && (
              <button type="button" onClick={() => setEditing(true)} className={secondaryButtonClass}>
                <Pencil className="w-4 h-4" /> اصلاح برنامه
              </button>
            )}
            {plan?.can.submit && !editing && (
              <button type="button" onClick={() => act(`/api/recruitment/onboarding/${id}/submit`, {}, 'برنامه برای تأیید مدیرعامل فرستاده شد.')} className={primaryButtonClass}>
                <Send className="w-4 h-4" /> ارسال برای تأیید
              </button>
            )}
            {plan?.can.finish && !editing && (
              <button type="button" onClick={() => close('finish', 'برنامهٔ جامعه‌پذیری پایان یابد؟', 'برنامه پایان یافت.')} className={secondaryButtonClass}>
                <CheckCheck className="w-4 h-4" /> پایان برنامه
              </button>
            )}
            {plan?.can.cancel && !editing && (
              <button type="button" onClick={() => close('cancel', 'این برنامه لغو شود؟', 'برنامه لغو شد.')} className={secondaryButtonClass}>
                <X className="w-4 h-4" /> لغو
              </button>
            )}
            {plan?.can.reopen && (
              <button type="button" onClick={() => close('reopen', 'برنامه دوباره باز شود؟', 'برنامه باز شد.')} className={secondaryButtonClass}>
                <RotateCcw className="w-4 h-4" /> بازگشایی
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {plan?.can.full && (
              <>
                <button type="button" onClick={() => print('plan')} className={secondaryButtonClass}>
                  <Printer className="w-4 h-4" /> چاپ {ONBOARDING_FORM.code}
                </button>
                <button type="button" onClick={() => print('documents')} className={secondaryButtonClass}>
                  <FileText className="w-4 h-4" /> مدارک {DOCUMENTS_FORM.code}
                </button>
                <button type="button" onClick={() => print('intro')} className={secondaryButtonClass}>
                  <FileText className="w-4 h-4" /> معرفی به کار {INTRO_FORM.code}
                </button>
              </>
            )}
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              بستن
            </button>
          </div>
        </div>
      }
    >
      {!plan ? (
        <p className="py-10 text-center text-sm text-muted" role="status">
          {error ? 'این برنامه پیدا نشد یا اجازهٔ دیدن آن را ندارید.' : 'در حال دریافت…'}
        </p>
      ) : editing ? (
        <Editor plan={plan} onDone={() => setEditing(false)} />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <OnboardingStatusPill status={plan.status} />
            <span className="text-xs text-muted">
              {toPersianDigits(plan.progress.done)} از {toPersianDigits(plan.progress.total)} آیتم کامل
              {plan.progress.overdue > 0 && <span className="text-danger-700 font-bold"> · {toPersianDigits(plan.progress.overdue)} عقب افتاده</span>}
            </span>
          </div>
          {plan.status === 'returned' && plan.returnNote && <p className="p-3 rounded-xl bg-orange-50 text-sm text-orange-900">علت برگشت: {plan.returnNote}</p>}
          {plan.can.decide && <Decision plan={plan} />}
          {plan.can.full && (
            <dl className="grid grid-cols-1 sm:grid-cols-4 gap-x-6 gap-y-3 text-sm">
              <div>
                <dt className="text-xs font-bold text-muted">متولی جامعه‌پذیری</dt>
                <dd className="text-ink">{plan.owner?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold text-muted">همراه</dt>
                <dd className="text-ink">{plan.buddy?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold text-muted">مسئول پیگیری</dt>
                <dd className="text-ink">{plan.followUp?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold text-muted">حساب پرتال همکار</dt>
                <dd className="text-ink">{plan.employee?.name ?? 'هنوز وصل نشده'}</dd>
              </div>
              <div className="sm:col-span-4">
                <dt className="text-xs font-bold text-muted">مدارک ({DOCUMENTS_FORM.code})</dt>
                <dd className="text-ink">
                  {toPersianDigits(DOCUMENTS.filter((d) => plan.documents[d.id]).length)} از {toPersianDigits(DOCUMENTS.length)} رسیده
                  {plan.documentsDue && ` · مهلت ${formatDate(plan.documentsDue)}`}
                </dd>
              </div>
            </dl>
          )}
          {byPhase.map((g) => (
            <section key={g.phase.id}>
              <h3 className="text-sm font-black text-ink mb-2">{phaseLabel(g.phase.id)}</h3>
              <ul className="space-y-2">
                {g.items.map((i) => (
                  <ItemRow key={i.id} plan={plan} item={i} />
                ))}
              </ul>
            </section>
          ))}
          <ProbationSection plan={plan} view={review} onPrint={() => print('review')} />
          <Concerns plan={plan} />
          {plan.events.length > 0 && (
            <section>
              <h3 className="text-sm font-black text-ink mb-2 flex items-center gap-1.5">
                <History className="w-4 h-4" /> تاریخچه
              </h3>
              <ol className="space-y-1 text-sm">
                {plan.events.map((e) => (
                  <li key={e.id}>
                    <span className="font-bold text-ink">{ONBOARDING_ACTION_LABELS[e.action]}</span>
                    {e.comment && <span className="text-ink">: {e.comment}</span>}
                    <span className="text-xs text-muted"> · {e.actorName} · {formatDateTime(e.at)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
      {plan?.can.full && (
        <PrintPortal>
          {sheet === 'review' && review ? (
            <ReviewSheet plan={plan} view={review} />
          ) : sheet === 'documents' ? (
            <DocumentsSheet plan={plan} />
          ) : sheet === 'intro' ? (
            <IntroSheet plan={plan} />
          ) : (
            <PlanSheet plan={plan} />
          )}
        </PrintPortal>
      )}
    </Modal>
  );
};

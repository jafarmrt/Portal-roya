import React, { useEffect, useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ClipboardList, Pencil, RotateCcw, Save, Send } from 'lucide-react';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { Letterhead } from '../common/PrintSheet';
import { SearchableSelect } from '../common/SearchableSelect';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { RESUME_GRADES, INTERVIEWERS_MAX, PROBATION_MAX, PROBATION_MIN } from '../../../shared/candidates';
import {
  CRITERIA,
  DECIDERS,
  emptyPlan,
  type HiringPlanData,
  PANEL_ROLES,
  PLAN_ACTION_LABELS,
  PLAN_FORM,
  PLAN_SHORT_MAX,
  PLAN_STATUS_LABELS,
  PLAN_TEXT_MAX,
  type PlanStatus,
  RESUME_CHANNELS,
  WEIGHT_LABELS,
} from '../../../shared/hiring';
import { COMMENT_MAX } from '../../../shared/recruitment';
import { recruitmentChanged, waitingNames } from './recruitmentStore';
import type { PlanEventView, PlanResponse, PlanView } from './hiringStore';
import { InPlaceOf, PeoplePicker, useAccountHolders, useNameOf } from './parts';

const TONES: Record<PlanStatus, string> = {
  draft: 'bg-stone-200 text-stone-700',
  chair: 'bg-amber-100 text-amber-900',
  final: 'bg-amber-100 text-amber-900',
  approved: 'bg-emerald-100 text-emerald-900',
  returned: 'bg-orange-100 text-orange-900',
};

export const PlanStatusPill: React.FC<{ status: PlanStatus }> = ({ status }) => (
  <span className={`px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap ${TONES[status]}`}>{PLAN_STATUS_LABELS[status]}</span>
);

const Stage: React.FC<{ n: number; title: string; children: React.ReactNode }> = ({ n, title, children }) => (
  <fieldset className="p-4 rounded-2xl border border-line bg-white space-y-3">
    <legend className="px-1 text-sm font-black text-ink">
      {toPersianDigits(n)}. {title}
    </legend>
    {children}
  </fieldset>
);

export const PersonSelect: React.FC<{ id: string; value: string | null; onChange: (v: string | null) => void; empty: string }> = ({ id, value, onChange, empty }) => {
  const people = useAccountHolders();
  return (
    <SearchableSelect id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={inputClass}>
      <option value="">{empty}</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {p.firstName} {p.lastName} ({p.position || p.department})
        </option>
      ))}
    </SearchableSelect>
  );
};

const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? [...new Set([...list, item])] : list.filter((x) => x !== item));

/** The twelve stages of F-HR-011, as HR fills them in. */
const PlanForm: React.FC<{ requestId: string; initial: HiringPlanData; sources: string[]; onDone: () => void }> = ({ requestId, initial, sources, onDone }) => {
  const id = useId();
  const [form, setForm] = useState<HiringPlanData>(initial);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof HiringPlanData>(key: K, value: HiringPlanData[K]) => setForm((f) => ({ ...f, [key]: value }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put(`/api/recruitment/requests/${requestId}/plan`, form);
      toast.success('طرح‌ریزی ذخیره شد.');
      recruitmentChanged();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const text = (key: 'salaryRange' | 'workplace' | 'startTime' | 'resumeChannelOther' | 'interviewerNotes' | 'psychNotes', label: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} className={labelClass}>{label}</label>
      <input id={`${id}-${key}`} value={form[key]} onChange={(e) => set(key, e.target.value)} maxLength={PLAN_SHORT_MAX} className={inputClass} />
    </div>
  );
  const area = (key: 'callNotes' | 'requirements' | 'onboardingMethod', label: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} className={labelClass}>{label}</label>
      <textarea id={`${id}-${key}`} rows={3} value={form[key]} onChange={(e) => set(key, e.target.value)} maxLength={PLAN_TEXT_MAX} className={inputClass} />
    </div>
  );
  return (
    <form onSubmit={save} className="space-y-3" aria-label="فرم طرح‌ریزی و کنترل مسیر جذب">
      <Stage n={1} title="تعیین شرایط کاری">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {text('salaryRange', 'محدودهٔ حقوق پرداختی')}
          {text('workplace', 'محل کار')}
          {text('startTime', 'زمان شروع به کار')}
          <div>
            <span className={labelClass}>وضعیت استاندارد شغل</span>
            <div className="flex gap-4 text-sm py-2">
              {(
                [
                  ['exists', 'موجود'],
                  ['missing', 'ناموجود'],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name={`${id}-standard`} checked={form.jobStandard === value} onChange={() => set('jobStandard', value)} className="accent-red-700" />
                  {label}
                </label>
              ))}
            </div>
          </div>
        </div>
      </Stage>
      <Stage n={2} title="تعیین مدل فراخوانی (S-HR-001)">
        <div className="flex flex-wrap gap-2">
          {sources.map((s) => (
            <label key={s} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer ${form.callMethods.includes(s) ? 'border-red-600 bg-brand-soft font-bold' : 'border-line-strong'}`}>
              <input type="checkbox" checked={form.callMethods.includes(s)} onChange={(e) => set('callMethods', toggle(form.callMethods, s, e.target.checked))} className="accent-red-700" />
              {s}
            </label>
          ))}
        </div>
        {area('callNotes', 'روش و مبادی اعلام فراخوان (توضیح)')}
      </Stage>
      <Stage n={3} title="شیوهٔ دریافت رزومه‌ها">
        <div className="flex flex-wrap gap-2">
          {RESUME_CHANNELS.map((c) => (
            <label key={c.id} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer ${form.resumeChannels.includes(c.id) ? 'border-red-600 bg-brand-soft font-bold' : 'border-line-strong'}`}>
              <input type="checkbox" checked={form.resumeChannels.includes(c.id)} onChange={(e) => set('resumeChannels', toggle(form.resumeChannels, c.id, e.target.checked))} className="accent-red-700" />
              {c.label}
            </label>
          ))}
        </div>
        {form.resumeChannels.includes('other') && text('resumeChannelOther', 'سایر')}
      </Stage>
      <Stage n={4} title="الزامات اساسی شغل">
        {area('requirements', 'الزاماتی اضافه بر مفاد استاندارد شغلی')}
      </Stage>
      <Stage n={5} title="گریدبندی رزومه‌ها">
        <p className="text-xs text-muted">
          وزن هر معیار: {RESUME_GRADES.map((g) => `${g}: ${WEIGHT_LABELS[g]}`).join('، ')}
        </p>
        <div className="space-y-2">
          {CRITERIA.map((c) => (
            <div key={c.id} className="grid grid-cols-[7rem_1fr_7rem] gap-2 items-center">
              <label htmlFor={`${id}-c-${c.id}`} className="text-xs font-bold text-ink">{c.label}</label>
              <input
                id={`${id}-c-${c.id}`}
                value={form.criteria[c.id].value}
                onChange={(e) => set('criteria', { ...form.criteria, [c.id]: { ...form.criteria[c.id], value: e.target.value } })}
                maxLength={PLAN_SHORT_MAX}
                className={inputClass}
              />
              <select
                aria-label={`وزن ${c.label}`}
                value={form.criteria[c.id].weight}
                onChange={(e) => set('criteria', { ...form.criteria, [c.id]: { ...form.criteria[c.id], weight: e.target.value as HiringPlanData['criteria'][typeof c.id]['weight'] } })}
                className={inputClass}
              >
                <option value="">بی‌وزن</option>
                {RESUME_GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g}: {WEIGHT_LABELS[g]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </Stage>
      <Stage n={6} title="مصاحبه">
        <span className={labelClass}>مصاحبه توسط چه افرادی انجام شود؟</span>
        <PeoplePicker value={form.interviewerIds} onChange={(ids) => set('interviewerIds', ids)} max={INTERVIEWERS_MAX} label="مصاحبه‌کنندگان" />
        {text('interviewerNotes', 'مصاحبه‌کنندگانی که حساب پرتال ندارند (با نام)')}
      </Stage>
      <Stage n={7} title="کارگروه ارزیابی">
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" checked={form.panelNeeded} onChange={(e) => set('panelNeeded', e.target.checked)} className="accent-red-700" />
          نیاز به تشکیل کارگروه جذب وجود دارد
        </label>
        {form.panelNeeded && (
          <div className="flex flex-wrap gap-2">
            {PANEL_ROLES.map((r) => (
              <label key={r.id} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer ${form.panelRoles.includes(r.id) ? 'border-red-600 bg-brand-soft font-bold' : 'border-line-strong'}`}>
                <input type="checkbox" checked={form.panelRoles.includes(r.id)} onChange={(e) => set('panelRoles', toggle(form.panelRoles, r.id, e.target.checked))} className="accent-red-700" />
                {r.label}
              </label>
            ))}
          </div>
        )}
      </Stage>
      <Stage n={8} title="مصاحبه و آزمون روانشناسی سازمانی">
        <span className={labelClass}>کارشناس روانشناسی</span>
        <PeoplePicker value={form.psychologistIds} onChange={(ids) => set('psychologistIds', ids)} max={INTERVIEWERS_MAX} label="کارشناسان روانشناسی" />
        {text('psychNotes', 'کارشناس بیرونی بدون حساب پرتال (با نام)')}
      </Stage>
      <Stage n={9} title="تصمیم‌گیرنده">
        <div className="flex flex-wrap gap-4 text-sm">
          {DECIDERS.map((d) => (
            <label key={d.id} className="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name={`${id}-decider`} checked={form.decider === d.id} onChange={() => set('decider', d.id)} className="accent-red-700" />
              {d.label}
            </label>
          ))}
        </div>
        {form.decider === 'committee' && <p className="text-xs text-muted">نظر کمیتهٔ عالی روی هر متقاضی، با تأیید صورتجلسه توسط رئیس کمیته، تصمیم نهایی ثبت می‌شود.</p>}
      </Stage>
      <Stage n={10} title="دورهٔ آزمایشی">
        <label htmlFor={`${id}-probation`} className={labelClass}>مدت زمان دورهٔ آزمایشی</label>
        <select id={`${id}-probation`} value={form.probationMonths} onChange={(e) => set('probationMonths', Number(e.target.value))} className={inputClass}>
          {Array.from({ length: PROBATION_MAX - PROBATION_MIN + 1 }, (_, n) => PROBATION_MIN + n).map((m) => (
            <option key={m} value={m}>
              {toPersianDigits(m)} ماه
            </option>
          ))}
        </select>
      </Stage>
      <Stage n={11} title="جامعه‌پذیری">
        {area('onboardingMethod', 'روش جامعه‌پذیری')}
        <div>
          <label htmlFor={`${id}-owner`} className={labelClass}>مسئول جامعه‌پذیری</label>
          <PersonSelect id={`${id}-owner`} value={form.onboardingOwnerId} onChange={(v) => set('onboardingOwnerId', v)} empty="تعیین نشده" />
        </div>
      </Stage>
      <Stage n={12} title="ارزیابی پس از دورهٔ آزمایشی">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${id}-tech`} className={labelClass}>مسئول ارزیابی فنی</label>
            <PersonSelect id={`${id}-tech`} value={form.technicalEvaluatorId} onChange={(v) => set('technicalEvaluatorId', v)} empty="تعیین نشده" />
          </div>
          <div>
            <label htmlFor={`${id}-psych`} className={labelClass}>مسئول ارزیابی روانشناسی</label>
            <PersonSelect id={`${id}-psych`} value={form.psychEvaluatorId} onChange={(v) => set('psychEvaluatorId', v)} empty="تعیین نشده" />
          </div>
        </div>
      </Stage>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          <Save className="w-4 h-4" /> ذخیرهٔ پیش‌نویس
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>انصراف</button>
      </div>
    </form>
  );
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[10rem_1fr] gap-2 py-1.5 border-b border-line last:border-0 text-sm">
    <dt className="text-xs font-bold text-muted">{label}</dt>
    <dd className="text-ink whitespace-pre-line">{children || <span className="text-faint">—</span>}</dd>
  </div>
);

const names = (list: { name: string }[], extra = '') => [...list.map((p) => p.name), extra].filter(Boolean).join('، ');

/** The plan as it reads, stage by stage. */
const PlanReadout: React.FC<{ plan: PlanView }> = ({ plan }) => {
  const d = plan.data;
  return (
    <dl className="p-4 rounded-2xl border border-line bg-white">
      <Row label="محدودهٔ حقوق">{d.salaryRange}</Row>
      <Row label="محل کار">{d.workplace}</Row>
      <Row label="استاندارد شغل">{d.jobStandard === 'exists' ? 'موجود' : d.jobStandard === 'missing' ? 'ناموجود' : ''}</Row>
      <Row label="زمان شروع به کار">{d.startTime}</Row>
      <Row label="فراخوان">{[d.callMethods.join('، '), d.callNotes].filter(Boolean).join('\n')}</Row>
      <Row label="دریافت رزومه">{[...d.resumeChannels.map((c) => RESUME_CHANNELS.find((x) => x.id === c)?.label ?? c), d.resumeChannelOther].filter(Boolean).join('، ')}</Row>
      <Row label="الزامات اساسی">{d.requirements}</Row>
      <Row label="معیارهای گریدبندی">
        {CRITERIA.filter((c) => d.criteria[c.id].value || d.criteria[c.id].weight)
          .map((c) => `${c.label}: ${d.criteria[c.id].value || '—'}${d.criteria[c.id].weight ? ` (${d.criteria[c.id].weight}: ${WEIGHT_LABELS[d.criteria[c.id].weight as keyof typeof WEIGHT_LABELS]})` : ''}`)
          .join('\n')}
      </Row>
      <Row label="مصاحبه‌کنندگان">{names(plan.people.interviewers, d.interviewerNotes)}</Row>
      <Row label="کارگروه ارزیابی">{d.panelNeeded ? d.panelRoles.map((r) => PANEL_ROLES.find((x) => x.id === r)?.label ?? r).join('، ') || 'بله' : 'خیر'}</Row>
      <Row label="روانشناسی">{names(plan.people.psychologists, d.psychNotes)}</Row>
      <Row label="تصمیم‌گیرنده">{DECIDERS.find((x) => x.id === d.decider)?.label}</Row>
      <Row label="دورهٔ آزمایشی">{`${toPersianDigits(d.probationMonths)} ماه`}</Row>
      <Row label="جامعه‌پذیری">{[d.onboardingMethod, plan.people.onboardingOwner ? `مسئول: ${plan.people.onboardingOwner.name}` : ''].filter(Boolean).join('\n')}</Row>
      <Row label="ارزیابی پس از دوره">
        {[plan.people.technicalEvaluator ? `فنی: ${plan.people.technicalEvaluator.name}` : '', plan.people.psychEvaluator ? `روانشناسی: ${plan.people.psychEvaluator.name}` : ''].filter(Boolean).join('، ')}
      </Row>
    </dl>
  );
};

/** The chair's or the CEO's decision on the plan: approve, or send back with what to correct. */
const PlanDecision: React.FC<{ requestId: string; inPlaceOf?: string }> = ({ requestId, inPlaceOf }) => {
  const id = useId();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (decision: 'approve' | 'return') => {
    setBusy(true);
    try {
      await api.post(`/api/recruitment/requests/${requestId}/plan/decision`, { decision, comment });
      toast.success(decision === 'approve' ? 'طرح‌ریزی تأیید شد.' : 'طرح‌ریزی برای اصلاح برگشت.');
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="p-4 rounded-2xl border-2 border-amber-300 bg-amber-50/60 space-y-2">
      <InPlaceOf name={inPlaceOf} />
      <label htmlFor={`${id}-comment`} className={labelClass}>نظر شما (برای برگشت، نوشتن آن لازم است)</label>
      <textarea id={`${id}-comment`} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={COMMENT_MAX} className={inputClass} />
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => decide('approve')} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> تأیید
        </button>
        <button type="button" disabled={busy} onClick={() => decide('return')} className={secondaryButtonClass}>
          <RotateCcw className="w-4 h-4" /> برگشت برای اصلاح
        </button>
      </div>
    </div>
  );
};

const History: React.FC<{ events: PlanEventView[] }> = ({ events }) =>
  events.length === 0 ? null : (
    <section>
      <h3 className="text-sm font-black text-ink mb-2">تاریخچهٔ طرح‌ریزی</h3>
      <ol className="space-y-1.5 text-xs">
        {events.map((e) => (
          <li key={e.id} className="text-ink-soft">
            <span className="font-bold text-ink">{PLAN_ACTION_LABELS[e.action]}</span>
            {e.step === 'chair' ? ' (رئیس کمیتهٔ فنی)' : e.step === 'final' ? ' (مدیرعامل / قائم‌مقام)' : ''} · {e.actorName} · {formatDateTime(e.at)}
            {e.comment && <span className="block text-muted">«{e.comment}»</span>}
          </li>
        ))}
      </ol>
    </section>
  );

/** «طرح‌ریزی مسیر جذب» of a grade-1 post: HR writes it, the committee's chair and the CEO sign it. */
export const HiringPlanPanel: React.FC<{ requestId: string; data: PlanResponse | null; error: boolean }> = ({ requestId, data, error }) => {
  const { currentUser } = usePortal();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setEditing(false), [data?.plan?.status]);
  if (!data) return <p className="py-6 text-center text-sm text-muted" role="status">{error ? 'طرح‌ریزی دریافت نشد.' : 'در حال دریافت…'}</p>;
  if (!data.applies) return <p className="py-6 text-center text-sm text-muted">طبق P-HR-001، پست‌های ردهٔ ۲ بدون کمیته و بدون فرم طرح‌ریزی جذب می‌شوند.</p>;
  const post = async (path: string, body: unknown, done: string) => {
    setBusy(true);
    try {
      await api.post(`/api/recruitment/requests/${requestId}/plan/${path}`, body);
      toast.success(done);
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const plan = data.plan;
  if (editing) {
    return <PlanForm requestId={requestId} initial={plan?.data ?? emptyPlan()} sources={data.sources} onDone={() => setEditing(false)} />;
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ClipboardList className="w-4 h-4 text-muted" />
        <span className="text-sm font-black text-ink">{PLAN_FORM.title}</span>
        <span className="text-xs text-muted">
          {PLAN_FORM.code}، بازنگری {toPersianDigits(PLAN_FORM.revision)}
        </span>
        <span className="flex-1" />
        {plan && <PlanStatusPill status={plan.status} />}
      </div>
      {!plan ? (
        <div className="p-4 rounded-2xl border border-dashed border-line-strong text-sm text-muted space-y-3">
          <p>برای این پست هنوز طرح‌ریزی مسیر جذب ثبت نشده است. مصاحبه‌کنندگان، تصمیم‌گیرنده، دورهٔ آزمایشی و مسئول جامعه‌پذیری از همین فرم می‌آیند.</p>
          {data.can.edit && (
            <button type="button" onClick={() => setEditing(true)} className={primaryButtonClass}>
              <Pencil className="w-4 h-4" /> نوشتن طرح‌ریزی
            </button>
          )}
        </div>
      ) : (
        <>
          {plan.waitingOn.length > 0 && (
            <p className="text-xs text-amber-800 font-bold">منتظر {waitingNames(plan.waitingOn)}</p>
          )}
          {!data.chair && (plan.status === 'draft' || plan.status === 'returned') && (
            <p role="alert" className="p-2.5 rounded-xl bg-amber-50 text-amber-900 text-xs font-bold">رئیس کمیتهٔ فنی منابع انسانی در «مرکز تنظیمات» تعیین نشده است؛ تا تعیین نشود، طرح‌ریزی فرستاده نمی‌شود.</p>
          )}
          {data.can.decide && <PlanDecision requestId={requestId} inPlaceOf={plan.waitingOn.find((p) => p.id === currentUser?.id)?.for} />}
          <PlanReadout plan={plan} />
          <div className="flex flex-wrap gap-2">
            {data.can.edit && (
              <button type="button" onClick={() => setEditing(true)} className={secondaryButtonClass}>
                <Pencil className="w-4 h-4" /> ویرایش
              </button>
            )}
            {data.can.submit && (
              <button type="button" disabled={busy} onClick={() => post('submit', {}, 'طرح‌ریزی برای تأیید فرستاده شد.')} className={primaryButtonClass}>
                <Send className="w-4 h-4" /> ارسال برای تأیید
              </button>
            )}
            {data.can.reopen && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const comment = window.prompt('علت بازنگری طرح‌ریزی؟')?.trim();
                  if (comment) void post('reopen', { comment }, 'طرح‌ریزی برای بازنگری باز شد.');
                }}
                className={secondaryButtonClass}
              >
                <RotateCcw className="w-4 h-4" /> بازنگری
              </button>
            )}
          </div>
        </>
      )}
      <History events={data.events} />
    </div>
  );
};

/** F-HR-011 on paper: the stages, with the electronic approvals where the signatures were. */
export const HiringPlanSheet: React.FC<{ data: PlanResponse; number: string; jobTitle: string }> = ({ data, number, jobTitle }) => {
  const nameOf = useNameOf();
  const plan = data.plan;
  if (!plan) return null;
  const last = (step: string) => [...data.events].reverse().find((e) => (e.action === 'plan_approved' || e.action === 'plan_auto_approved') && e.step === step);
  const chair = last('chair');
  const final = last('final');
  return (
    <div className="sheet-page staff-form">
      <Letterhead title={PLAN_FORM.title} />
      <div className="staff-meta">
        شمارهٔ سند: {PLAN_FORM.code} · شمارهٔ بازنگری: {toPersianDigits(plan.formRevision)} · شمارهٔ فرم طرح‌ریزی: {toPersianDigits(number)} · عنوان شغل: {jobTitle} · وضعیت: {PLAN_STATUS_LABELS[plan.status]}
      </div>
      <PlanReadout plan={plan} />
      <section className="staff-box">
        <div className="staff-box-title">تأیید کمیتهٔ منابع انسانی:</div>
        <div className="staff-sign">
          {chair ? <span>تأیید الکترونیکی رئیس کمیتهٔ فنی: {chair.actorName} · {formatDateTime(chair.at)}</span> : <span className="staff-sign-empty">امضاء رئیس کمیتهٔ فنی منابع انسانی {data.chair ? `(${nameOf(data.chair.id)})` : ''}</span>}
        </div>
      </section>
      <section className="staff-box">
        <div className="staff-box-title">تأیید مدیرعامل / قائم‌مقام:</div>
        <div className="staff-sign">{final ? <span>تأیید الکترونیکی: {final.actorName} · {formatDateTime(final.at)}</span> : <span className="staff-sign-empty">تاریخ و امضاء</span>}</div>
      </section>
    </div>
  );
};

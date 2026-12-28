import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, ArrowLeftRight, Ban, Check, Circle, Clock, Pencil, Printer, RotateCcw, XCircle } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { Letterhead, PrintPortal } from '../../common/PrintSheet';
import { api, errorMessage } from '../../../lib/api';
import { showFieldErrors } from '../../../lib/fieldErrors';
import { formatDateTime, jalaliMonthLabel, toPersianDigits } from '../../../lib/jalali';
import { CASE_STATUS_LABELS, EXECUTION_LABEL, caseAbout, type CaseDecision, type CaseStatus, type CaseValues, groupFields, isExecution, partsToSign, salaryTotal, scoreTotal, stepApplies, stepDef, valueProblems } from '../../../../shared/hrCases';
import { formatRial } from '../../../../shared/hrServices';
import { hrChanged } from '../hrStore';
import { CASE_ACTION_LABELS, type CaseDetail, type CaseEventView, type CaseStepView, type CaseView, useCase } from './caseStore';
import { CaseFieldsEditor, CaseFieldsView } from './CaseFields';
import { caseIcon } from './CaseFormModal';
import { CloseAccount, NewCourses, TransferNote } from './ExecutionParts';

const STATUS_STYLES: Record<CaseStatus, string> = {
  pending: 'bg-amber-100 text-amber-900',
  returned: 'bg-orange-100 text-orange-900',
  rejected: 'bg-danger-100 text-danger-900',
  cancelled: 'bg-surface-strong text-muted',
  done: 'bg-emerald-100 text-emerald-900',
};

export const CaseStatusPill: React.FC<{ status: CaseStatus; executing?: boolean }> = ({ status, executing }) => (
  <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-bold ${executing ? 'bg-sky-100 text-sky-900' : STATUS_STYLES[status]}`}>{executing ? EXECUTION_LABEL : CASE_STATUS_LABELS[status]}</span>
);

/** «آموزش واحدی فروش», «جابه‌جایی علی رضایی». */
export const caseTitle = (c: Pick<CaseView, 'def' | 'subject' | 'requester' | 'department'>) =>
  `${c.def.label} ${caseAbout(c.def, { subject: c.subject?.name, requester: c.requester.name, department: c.department })}`;

/** One short line on where a case is: with whom and for how long, or what happened to it. */
export function caseWhere(c: CaseView): { text: string; mine: boolean } {
  if (c.status === 'returned') return { text: c.waitingOnMe ? 'برای اصلاح نزد شماست' : 'برگشت برای اصلاح', mine: c.waitingOnMe };
  if (c.status === 'pending') {
    const step = c.steps.find((s) => s.state === 'current');
    if (c.startsLater) return { text: `${step?.label ?? ''}: از ${toPersianDigits(c.startsLater)} با ${step?.signer ?? ''}`, mine: false };
    if (c.waitingOnMe) return { text: `منتظر شما: ${step?.label ?? ''}`, mine: true };
    if (c.stuck) return { text: `برای «${step?.signer ?? ''}» کسی تعیین نشده است`, mine: false };
    if (step?.parts) {
      const left = step.parts.filter((p) => !p.signed);
      return { text: `مانده: ${left.map((p) => p.label).join('، ')}`, mine: false };
    }
    const days = c.daysWaiting > 0 ? ` · ${toPersianDigits(c.daysWaiting)} روز` : '';
    return { text: `نزد ${c.waitingOn.map((p) => p.name).join('، ') || step?.signer}${days}`, mine: false };
  }
  return { text: c.status === 'done' ? c.def.doneText : CASE_STATUS_LABELS[c.status], mine: false };
}

const StepIcon: React.FC<{ state: CaseStepView['state'] }> = ({ state }) =>
  state === 'done' ? (
    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
      <Check className="w-3.5 h-3.5" />
    </span>
  ) : state === 'current' ? (
    <span className="w-5 h-5 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
      <Clock className="w-3.5 h-3.5" />
    </span>
  ) : (
    <Circle className="w-5 h-5 text-line-strong shrink-0" />
  );

/** The case's way like a parcel tracker; `compact` draws only the dots. */
export const CaseProgress: React.FC<{ c: CaseView; compact?: boolean }> = ({ c, compact }) => {
  const ended = c.status === 'rejected' || c.status === 'cancelled';
  return (
    <ol className={`flex ${compact ? 'gap-1' : 'flex-wrap gap-x-1 gap-y-2'} items-center`} aria-label="مسیر فرم">
      <li className="flex items-center gap-1 text-xs text-emerald-800 font-bold">
        <StepIcon state="done" /> {compact ? '' : 'ارسال'}
      </li>
      {c.steps.filter((s) => !s.skipped).map((s) => {
        const state = ended && s.state !== 'done' ? 'later' : s.state;
        return (
          <li key={s.step} className="flex items-center gap-1 text-xs min-w-0">
            <span className={`h-0.5 ${compact ? 'w-3' : 'w-4'} ${state === 'done' ? 'bg-emerald-600' : 'bg-line-strong'}`} aria-hidden="true" />
            <StepIcon state={state} />
            {!compact && <span className={state === 'current' ? 'font-bold text-amber-900' : state === 'done' ? 'text-ink-soft' : 'text-faint'}>{s.execution ? `اجرا: ${s.signer}` : s.signer}</span>}
            <span className="sr-only">
              {s.label}: {state === 'done' ? 'انجام شد' : state === 'current' ? 'در جریان' : 'بعداً'}
            </span>
          </li>
        );
      })}
    </ol>
  );
};

const Box: React.FC<{ title: string; tone?: 'amber' | 'plain'; children: React.ReactNode }> = ({ title, tone = 'amber', children }) => (
  <section className={`p-4 rounded-2xl border space-y-3 ${tone === 'amber' ? 'border-amber-300 bg-amber-50/60' : 'border-line bg-white'}`}>
    <h4 className="text-sm font-black text-ink">{title}</h4>
    {children}
  </section>
);

/** The units that sign in any order: who signed, when and with what note, and who is left. */
const PartsList: React.FC<{ step: CaseStepView }> = ({ step }) => (
  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2" aria-label={step.label}>
    {step.parts!.map((p) => (
      <li key={p.key} className={`p-3 rounded-xl border text-xs ${p.signed ? 'border-emerald-200 bg-emerald-50/60' : 'border-line bg-white'}`}>
        <div className="flex items-center gap-2">
          <StepIcon state={p.signed ? 'done' : 'current'} />
          <b className="text-ink">{p.label}</b>
        </div>
        {p.signed ? (
          <p className="mt-1 text-ink-soft">
            {p.signed.auto ? 'بدون امضا (خود همکار)' : `${p.signed.name} · ${formatDateTime(p.signed.at)}`}
            {p.signed.comment && <span className="block text-ink">«{p.signed.comment}»</span>}
          </p>
        ) : (
          <p className="mt-1 text-muted">{p.approvers.length ? `منتظر ${p.approvers.map((a) => a.name).join('، ')}` : 'کسی تعیین نشده است'}</p>
        )}
      </li>
    ))}
  </ul>
);

const DECISION_TEXT: Record<CaseDecision, string> = { approve: 'تأیید شما ثبت شد.', reject: 'فرم رد شد.', return: 'فرم برای اصلاح برگشت.' };

/** The signer's box: the fields this step fills in, a note, and the decisions this step allows. */
const DecisionBox: React.FC<{ detail: CaseDetail }> = ({ detail }) => {
  const id = useId();
  const { currentUser, employees } = usePortal();
  const def = stepDef(detail.def, detail.currentStep!)!;
  const [fields, setFields] = useState<CaseValues>(() => {
    const saved = detail.stepData[def.key] ?? {};
    // The CEO's payment starts from the amount finance worked out.
    if (detail.form === 'exit' && def.key === 'pay' && saved.payAmount === undefined) return { ...saved, payAmount: detail.stepData.finance?.settlement ?? null };
    return saved;
  });
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const execution = isExecution(def) ? detail.execution : null;
  const alreadyMoved = Boolean(execution?.move && execution.subject?.department === execution.move.department && execution.subject.position === execution.move.position);
  const moves = Boolean(execution?.move) && !alreadyMoved;
  const decide = async (decision: CaseDecision, move = false) => {
    const why = decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.';
    const people = { departments: [], hasPerson: (pid: string) => employees.some((e) => e.id === pid) };
    const checked = decision === 'approve' && def.fields ? valueProblems(groupFields(def.fields), fields, people) : [];
    const wrong = showFieldErrors({
      ...Object.fromEntries(checked.map((p) => [`${id}-f-${p.path}`, p.error])),
      [`${id}-comment`]: decision !== 'approve' && !comment.trim() && why,
    });
    if (wrong) return;
    setBusy(true);
    try {
      await api.post(`/api/hr/cases/${detail.id}/decision`, { decision, comment: comment.trim(), ...(move ? { move } : {}), ...(def.fields && decision === 'approve' ? { fields } : {}) });
      toast.success(isExecution(def) ? (move ? 'واحد و سمت همکار عوض شد و فرم بسته شد.' : 'ثبت شد. به فرستنده خبر داده شد.') : DECISION_TEXT[decision]);
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const current = detail.steps.find((s) => s.state === 'current');
  const myParts = partsToSign(current?.parts, currentUser?.id);
  return (
    <Box title={`${def.label}${current?.parts ? '' : ' (با شما)'}`}>
      {def.hint && <p className="text-sm text-ink-soft">{def.hint}</p>}
      {execution && detail.form === 'transfer' && <TransferNote detail={detail} execution={execution} done={alreadyMoved} />}
      {execution && detail.form === 'training' && <NewCourses detail={detail} />}
      {execution && detail.form === 'salary' && typeof detail.stepData.hr?.effectiveMonth === 'string' && (
        <p className="text-sm font-bold text-ink">از حقوق {jalaliMonthLabel(detail.stepData.hr.effectiveMonth)}</p>
      )}
      {execution && detail.form === 'exit' && <CloseAccount subject={execution.subject} name={detail.subject?.name ?? ''} />}
      {current?.parts && myParts.length > 0 && <p className="text-xs text-muted">به نام {myParts.map((p) => p.label).join(' و ')} امضا می‌کنید.</p>}
      {def.fields && (
        <CaseFieldsEditor idPrefix={`${id}-f`} groups={def.fields} values={fields} onChange={setFields} options={{ departments: () => [] }} />
      )}
      {detail.form === 'salary' && def.key === 'hr' && (
        <p className="text-xs text-ink-soft">
          جمع دریافتی فعلی: <b>{formatRial(salaryTotal(fields))} ریال</b> · جمع امتیاز: <b>{toPersianDigits(scoreTotal(fields))}</b>
        </p>
      )}
      <div>
        <label htmlFor={`${id}-comment`} className={labelClass}>
          {def.decisions.length > 1 ? 'نظر و توضیح (برای برگشت یا رد لازم است)' : 'توضیح (اختیاری)'}
        </label>
        <textarea id={`${id}-comment`} rows={2} value={comment} maxLength={1500} onChange={(e) => setComment(e.target.value)} className={inputClass} />
      </div>
      <div className="flex flex-wrap gap-2">
        {moves && (
          <button type="button" onClick={() => decide('approve', true)} disabled={busy} className={primaryButtonClass}>
            <ArrowLeftRight className="w-4 h-4" /> واحد و سمت عوض شود
          </button>
        )}
        <button type="button" onClick={() => decide('approve')} disabled={busy} className={moves ? secondaryButtonClass : primaryButtonClass}>
          <Check className="w-4 h-4" /> {moves ? 'قبلاً انجام شده، فقط ثبت شود' : (def.approveLabel ?? 'تأیید')}
        </button>
        {def.decisions.includes('return') && (
          <button type="button" onClick={() => decide('return')} disabled={busy} className={secondaryButtonClass}>
            <RotateCcw className="w-4 h-4" /> برگشت برای اصلاح
          </button>
        )}
        {def.decisions.includes('reject') && (
          <button type="button" onClick={() => decide('reject')} disabled={busy} className={`${secondaryButtonClass} text-danger-800`}>
            <XCircle className="w-4 h-4" /> رد
          </button>
        )}
      </div>
    </Box>
  );
};

const CancelBox: React.FC<{ detail: CaseDetail; onDone: () => void }> = ({ detail, onDone }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${secondaryButtonClass} text-danger-800`}>
        <Ban className="w-4 h-4" /> لغو فرم
      </button>
    );
  }
  const cancel = async () => {
    if (showFieldErrors({ [`${id}-why`]: !comment.trim() && 'علت لغو را بنویسید.' })) return;
    setBusy(true);
    try {
      await api.post(`/api/hr/cases/${detail.id}/cancel`, { comment: comment.trim() });
      toast.success('فرم لغو شد.');
      hrChanged();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box title="لغو فرم" tone="plain">
      <div>
        <label htmlFor={`${id}-why`} className={labelClass}>
          علت لغو
        </label>
        <textarea id={`${id}-why`} rows={2} value={comment} maxLength={1500} onChange={(e) => setComment(e.target.value)} className={inputClass} />
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={cancel} disabled={busy} className={primaryButtonClass}>
          <Ban className="w-4 h-4" /> لغو شود
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondaryButtonClass}>
          نه، بماند
        </button>
      </div>
    </Box>
  );
};

/** «کمیته (شاهین مرادی)» for a step key like 'clearance:it'. */
function stepName(detail: CaseView, key: string | null) {
  if (!key) return '';
  const [stepKey, part] = key.split(':');
  const step = detail.steps.find((s) => s.step === stepKey);
  const def = stepDef(detail.def, stepKey);
  const partLabel = part ? (def?.parts?.find((p) => p.key === part)?.label ?? '') : '';
  return partLabel ? `${def?.signer ?? ''}: ${partLabel}` : (step?.signer ?? def?.signer ?? '');
}

const History: React.FC<{ detail: CaseDetail; events: CaseEventView[] }> = ({ detail, events }) => (
  <ol className="space-y-2 text-xs" aria-label="تاریخچه">
    {events.map((e) => (
      <li key={e.id} className="flex flex-wrap gap-x-2 gap-y-0.5 border-r-2 border-line pr-2.5">
        <span className="font-bold text-ink">{CASE_ACTION_LABELS[e.action]}</span>
        {e.step && <span className="text-muted">({stepName(detail, e.step)})</span>}
        <span className="text-ink-soft">{e.actorName}</span>
        <span className="text-faint">{formatDateTime(e.at)}</span>
        {e.comment && <span className="basis-full text-ink-soft whitespace-pre-line">«{e.comment}»</span>}
      </li>
    ))}
  </ol>
);

/** What the form says: who it is about, what its sender filled in, and what each signer filled in. */
const Details: React.FC<{ detail: CaseDetail }> = ({ detail }) => {
  const def = detail.def;
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {detail.subject && (
          <div className="col-span-2">
            <dt className="text-xs font-bold text-muted">{def.subjectLabel ?? 'همکار'}</dt>
            <dd className="text-sm text-ink">
              {detail.subject.name}
              {detail.subject.code && <span className="text-muted"> · کد {toPersianDigits(detail.subject.code)}</span>}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-xs font-bold text-muted">واحد</dt>
          <dd className="text-sm text-ink">{detail.department}</dd>
        </div>
        <div>
          <dt className="text-xs font-bold text-muted">فرستنده</dt>
          <dd className="text-sm text-ink">{detail.requester.name}</dd>
        </div>
      </dl>
      <CaseFieldsView groups={def.fields} values={detail.data} names={detail.names} skip={def.subject === 'none' ? ['department'] : []} />
      {def.steps
        .filter((s) => s.fields && detail.stepData[s.key])
        .map((s) => (
          <section key={s.key} className="space-y-2 p-3 rounded-2xl bg-surface">
            <h4 className="text-xs font-black text-ink">{s.label}</h4>
            <CaseFieldsView groups={s.fields!} values={detail.stepData[s.key]} />
            {detail.form === 'salary' && s.key === 'hr' && (
              <p className="text-xs text-ink-soft">
                جمع دریافتی فعلی: <b>{formatRial(salaryTotal(detail.stepData.hr))} ریال</b> · جمع امتیاز: <b>{toPersianDigits(scoreTotal(detail.stepData.hr))}</b>
              </p>
            )}
          </section>
        ))}
    </div>
  );
};

/** The events since the case was last sent: what the printed form shows as signed. */
const currentRound = (events: CaseEventView[]) => {
  let start = 0;
  events.forEach((e, i) => {
    if (e.action === 'submitted' || e.action === 'resubmitted') start = i;
  });
  return events.slice(start);
};

const PAYMENTS = ['حقوق', 'سنوات', 'عیدی', 'بازخرید مرخصی', 'حق عضویت صندوق', 'سایر'];
const DEDUCTIONS = ['مساعده', 'وام', 'علی‌الحساب', 'بدهی مرخصی', 'بیمه', 'مالیات', 'سایر'];

/** Page 2 of F-HR-008: the colleague's receipt, signed and fingerprinted on paper. */
const ExitReceipt: React.FC<{ detail: CaseDetail }> = ({ detail }) => {
  const work = detail.stepData.work ?? {};
  const pay = detail.stepData.pay?.payAmount;
  const line = '…………………………';
  return (
    <section className="staff-box" style={{ breakBefore: 'page' }}>
      <div className="staff-box-title">فرم تسویه حساب، صفحهٔ ۲ از ۲ (رسید همکار)</div>
      <div className="staff-box-body">
        <p>
          اینجانب {detail.subject?.name ?? line} از پرسنل شرکت رویا طرح داخلی واحد {detail.department} به کد ملی {line} صادره از {line} کلیهٔ حقوق و مزایای ناشی از روابط کار و
          مزایای قطع رابطهٔ کارگری و کارفرمایی خود را از شرکت از تاریخ {work.fromDate ? toPersianDigits(String(work.fromDate)) : line} لغایت{' '}
          {work.toDate ? toPersianDigits(String(work.toDate)) : line} به شرح ذیل دریافت و هیچ‌گونه ادعایی نسبت به موارد ذکرشده ندارم.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 2rem' }}>
          <div>
            <b>پرداختی‌ها</b>
            {PAYMENTS.map((p, i) => (
              <p key={p}>
                {toPersianDigits(i + 1)}- {p}: {line} ریال
              </p>
            ))}
            <p>جمع پرداخت‌ها: {line} ریال</p>
          </div>
          <div>
            <b>کسورات</b>
            {DEDUCTIONS.map((p, i) => (
              <p key={p}>
                {toPersianDigits(i + 1)}- {p}: {line} ریال
              </p>
            ))}
            <p>جمع کسورات: {line} ریال</p>
          </div>
        </div>
        <p>
          مبلغ قابل پرداخت: <b>{typeof pay === 'number' ? `${formatRial(pay)} ریال` : `${line} ریال`}</b>
        </p>
        <span className="staff-sign-empty">تاریخ، امضا و اثر انگشت</span>
      </div>
    </section>
  );
};

/** The form as paper: its head, its fields, and each step's electronic signature. */
const CaseSheet: React.FC<{ detail: CaseDetail }> = ({ detail }) => {
  const def = detail.def;
  const round = currentRound(detail.events);
  return (
    <div className="staff-sheet">
      <Letterhead title={def.title} />
      <div className="staff-meta">
        {detail.formCode && `شمارهٔ سند: ${detail.formCode} · شمارهٔ بازنگری: ${toPersianDigits(detail.formRevision)} · `}شمارهٔ فرم: {toPersianDigits(detail.number)} · تاریخ:{' '}
        {toPersianDigits(detail.requestDate)} · وضعیت: {detail.executing ? EXECUTION_LABEL : CASE_STATUS_LABELS[detail.status]}
      </div>
      <Details detail={detail} />
      {def.steps.filter((s) => stepApplies(def, s, detail.data) && (!isExecution(s) || detail.status === 'done')).map((s, i) => {
        const signed = round.filter((e) => e.step === s.key || e.step?.startsWith(`${s.key}:`));
        return (
          <section key={s.key} className="staff-box">
            <div className="staff-box-title">
              {toPersianDigits(i + 1)}- {s.label}
            </div>
            <div className="staff-box-body">
              {signed.length === 0 ? (
                <span className="staff-sign-empty">تاریخ / امضا {s.signer}</span>
              ) : (
                signed.map((e) => (
                  <p key={e.id}>
                    {e.action === 'rejected' ? 'مخالفت' : e.action === 'returned' ? 'برگشت' : e.action === 'auto_approved' ? 'بدون این مرحله' : e.action === 'executed' ? 'ثبت انجام' : 'تأیید'} الکترونیکی
                    {e.step?.includes(':') ? ` (${stepName(detail, e.step)})` : ''}: {e.actorName}
                    {e.actorPosition ? ` (${e.actorPosition})` : ''} · {formatDateTime(e.at)}
                    {e.comment ? ` · «${e.comment}»` : ''}
                  </p>
                ))
              )}
            </div>
          </section>
        );
      })}
      {detail.form === 'exit' && <ExitReceipt detail={detail} />}
      <p className="staff-foot">این برگه از پرتال رویا چاپ شده است. تأییدها به‌صورت الکترونیکی و با نام، زمان و نظر هر تأییدکننده در پرتال ثبت شده‌اند.</p>
    </div>
  );
};

/** One managers' form: where it is, what it says, what this person may do with it now, and its history. */
export const CaseModal: React.FC<{ id: string; onClose: () => void; onEdit: (detail: CaseDetail) => void }> = ({ id, onClose, onEdit }) => {
  const { setActiveTab } = usePortal();
  const { data: detail, error } = useCase(id);
  if (!detail) {
    return (
      <Modal title="فرم" onClose={onClose} size="lg">
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'این فرم پیدا نشد یا دیدن آن برای شما نیست.' : 'در حال دریافت…'}
        </p>
      </Modal>
    );
  }
  const def = detail.def;
  const where = caseWhere(detail);
  const current = detail.steps.find((s) => s.state === 'current');
  return (
    <Modal
      title={caseTitle(detail)}
      subtitle={[`شمارهٔ ${toPersianDigits(detail.number)}`, def.code, toPersianDigits(detail.requestDate)].filter(Boolean).join(' · ')}
      icon={caseIcon(detail.form, 'w-5 h-5')}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" onClick={() => window.print()} className={secondaryButtonClass}>
            <Printer className="w-4 h-4" /> چاپ فرم {def.code}
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            بستن
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <CaseStatusPill status={detail.status} executing={detail.executing} />
            <span className={`text-xs ${where.mine ? 'font-bold text-amber-800' : 'text-muted'}`}>{where.text}</span>
          </div>
          <CaseProgress c={detail} />
        </div>
        {detail.stuck && (
          <p role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-danger-50 text-danger-800 text-xs font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            برای این مرحله کسی تعیین نشده است. مدیر اداری و منابع انسانی باید آن را در «نقش‌ها»ی «مرکز تنظیمات» تعیین کند.
          </p>
        )}
        {current?.parts && (
          <section className="space-y-2">
            <h4 className="text-sm font-black text-ink">{current.label}</h4>
            <PartsList step={current} />
          </section>
        )}
        {detail.can.decide && <DecisionBox key={`${detail.id}:${detail.updatedAt}`} detail={detail} />}
        {detail.can.edit && (
          <Box title="این فرم برای اصلاح برگشته است">
            <p className="text-sm text-ink-soft">{[...detail.events].reverse().find((e) => e.action === 'returned')?.comment}</p>
            <button type="button" onClick={() => onEdit(detail)} className={primaryButtonClass}>
              <Pencil className="w-4 h-4" /> اصلاح و ارسال دوباره
            </button>
          </Box>
        )}

        {detail.related.length > 0 && (
          <ul className="space-y-1.5" aria-label="فرم‌های مرتبط">
            {detail.related.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setActiveTab('hr', `case-${r.id}`)} className="flex flex-wrap items-center gap-2 w-full text-right p-3 rounded-xl border border-line hover:border-red-300 text-xs">
                  <span className="font-bold text-ink">
                    {r.label} شمارهٔ {toPersianDigits(r.number)}
                  </span>
                  <CaseStatusPill status={r.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {detail.form === 'exit' && detail.subject && detail.related.length === 0 && detail.status === 'pending' && (
          <p className="text-xs text-muted p-3 rounded-xl bg-surface">برای این همکار هنوز «صورتجلسهٔ تحویل کار» (F-HR-050) فرستاده نشده است.</p>
        )}

        <Details detail={detail} />

        <section className="space-y-2">
          <h4 className="text-sm font-black text-ink">تاریخچه</h4>
          <History detail={detail} events={detail.events} />
        </section>

        {detail.can.cancel && <CancelBox detail={detail} onDone={onClose} />}
      </div>
      <PrintPortal>
        <CaseSheet detail={detail} />
      </PrintPortal>
    </Modal>
  );
};

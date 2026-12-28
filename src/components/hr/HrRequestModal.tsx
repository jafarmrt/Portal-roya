import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, Ban, Banknote, Check, CheckCircle2, Eye, Pencil, Plane, Printer, Receipt, RotateCcw, Scale, ShieldPlus, XCircle } from 'lucide-react';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { PrintPortal } from '../common/PrintSheet';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { showFieldErrors } from '../../lib/fieldErrors';
import { formatDateTime, todayJalali, toJalali, toPersianDigits } from '../../lib/jalali';
import {
  ADVANCE_CAP_HINT,
  type AdvanceData,
  balanceLabel,
  batchLabel,
  COMMENT_MAX,
  formatRial,
  HR_ACTION_LABELS,
  HR_FORMS,
  type HrDecision,
  IDENTITY_FORMS,
  type MissionCost,
  type MissionData,
  missionTotal,
  NOTE_MAX,
  REFERENCE_MAX,
  rialWords,
  settlementBalance,
} from '../../../shared/hrServices';
import { currentOf, hrChanged, type HrRequestDetail, useHrRequest } from './hrStore';
import { AmountInput, HrStatusPill, monthLabel, ProgressLine, requestTitle, tripOver, whereItIs } from './parts';
import { CostRows, emptyCost, filledCosts } from './CostRows';
import { AdvanceSheet, InsuranceSheet, MissionSheet } from './HrSheets';
import { CorrectPayment, FixButtons, ReasonForm } from './PaymentFix';
import { InsuranceDetails } from './InsuranceDetails';
import { RatingBox } from './RatingParts';

const Field: React.FC<{ label: string; children: React.ReactNode; wide?: boolean }> = ({ label, children, wide }) => (
  <div className={wide ? 'sm:col-span-2' : undefined}>
    <dt className="text-xs font-bold text-muted">{label}</dt>
    <dd className="text-sm text-ink whitespace-pre-line">{children || <span className="text-faint">—</span>}</dd>
  </div>
);

const Box: React.FC<{ title: string; tone?: 'amber' | 'plain'; children: React.ReactNode }> = ({ title, tone = 'amber', children }) => (
  <section className={`p-4 rounded-2xl border space-y-3 ${tone === 'amber' ? 'border-amber-300 bg-amber-50/60' : 'border-line bg-white'}`}>
    <h4 className="text-sm font-black text-ink">{title}</h4>
    {children}
  </section>
);

/** What the request asks for: for an advance the months, for a mission the trip and its costs. */
const Details: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  if (detail.form === 'insurance') return <InsuranceDetails detail={detail} />;
  const changed = detail.amount !== detail.requestedAmount;
  const amountField = (
    <Field label={detail.form === 'advance' ? 'مبلغ مساعده' : 'مساعدهٔ مأموریت'}>
      {detail.amount > 0 || detail.requestedAmount > 0 ? (
        <>
          <b className="tabular-nums">{formatRial(detail.amount)} ریال</b>
          <span className="block text-xs text-muted">{rialWords(detail.amount)}</span>
          {changed && <span className="block text-xs text-amber-800 font-bold">درخواستی: {formatRial(detail.requestedAmount)} ریال</span>}
        </>
      ) : (
        'بدون مساعده'
      )}
    </Field>
  );
  if (detail.form === 'advance') {
    const d = detail.data as unknown as AdvanceData;
    return (
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="درخواست‌کننده">
          {detail.subject.name}
          {detail.subject.code && <span className="text-muted"> · کد {toPersianDigits(detail.subject.code)}</span>}
        </Field>
        <Field label="واحد">{detail.department}</Field>
        {amountField}
        <Field label="از حقوق ماه / کسر از حقوق ماه">
          {monthLabel(d.month)} / {monthLabel(d.deductMonth)}
        </Field>
        {d.note && (
          <Field label="توضیحات" wide>
            {d.note}
          </Field>
        )}
        {detail.batch && (
          <Field label="فهرست مساعده" wide>
            {batchLabel(detail.batch.number)} · بسته‌شده در {toPersianDigits(detail.batch.listDate)}
            {detail.paidDate && ` · واریز ${toPersianDigits(detail.paidDate)}`}
          </Field>
        )}
      </dl>
    );
  }
  const d = detail.data as unknown as MissionData;
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="مأمور">
          {detail.subject.name}
          {detail.subject.position && <span className="text-muted"> · {detail.subject.position}</span>}
        </Field>
        <Field label="واحد">{detail.department}</Field>
        <Field label="مقصد">{d.destination}</Field>
        <Field label="تاریخ">
          {toPersianDigits(d.fromDate)} تا {toPersianDigits(d.toDate)}
        </Field>
        <Field label="موضوع مأموریت" wide>
          {d.purpose}
        </Field>
        {detail.requester.id !== detail.subject.id && <Field label="فرستنده">{detail.requester.name}</Field>}
        {amountField}
        {detail.paidDate && (
          <Field label="پرداخت مساعده" wide={detail.can.fix.payment.correct}>
            {toPersianDigits(detail.paidDate)}
            {detail.paymentRef && ` · سند ${toPersianDigits(detail.paymentRef)}`}
            <FixPayment detail={detail} of="payment" />
          </Field>
        )}
      </dl>
      {d.costs.length > 0 && <CostTable costs={d.costs} basis="مبنا" caption="برآورد هزینه‌ها پیش از سفر" />}
      {d.settlement && <SettlementView detail={detail} />}
    </div>
  );
};

/** Under a recorded payment of a mission: correcting it, or taking it back, for whoever recorded it and the finance manager. */
const FixPayment: React.FC<{ detail: HrRequestDetail; of: 'payment' | 'settlement' }> = ({ detail, of }) => {
  const [open, setOpen] = useState<'correct' | 'undo' | null>(null);
  const can = detail.can.fix[of];
  if (!can.correct) return null;
  const settlement = (detail.data as unknown as MissionData).settlement;
  const saved =
    of === 'payment'
      ? { date: detail.paidDate, reference: detail.paymentRef }
      : { date: settlement?.settledDate ?? toJalali(new Date(settlement?.settledAt ?? Date.now())), reference: settlement?.reference ?? '' };
  return (
    <div className="mt-1.5 space-y-2">
      <FixButtons onCorrect={() => setOpen('correct')} onUndo={can.undo ? () => setOpen('undo') : undefined} />
      {open === 'correct' && <CorrectPayment {...saved} onClose={() => setOpen(null)} save={(input) => api.put(`/api/hr/requests/${detail.id}/payment`, { of, ...input })} />}
      {open === 'undo' && can.undo && (
        <ReasonForm
          title={of === 'payment' ? 'این پرداخت انجام نشده است؟' : 'این تسویه انجام نشده است؟'}
          hint={`درخواست دوباره منتظر ${of === 'payment' ? 'پرداخت' : 'تسویه'} می‌شود و علت به همکار و مدیر مالی گفته می‌شود.`}
          submit="برگرداندن ثبت"
          done="ثبت قبلی برگشت."
          onClose={() => setOpen(null)}
          save={(comment) => api.post(`/api/hr/requests/${detail.id}/unpaid`, { of, comment })}
        />
      )}
    </div>
  );
};

const CostTable: React.FC<{ costs: MissionCost[]; basis: string; caption: string }> = ({ costs, basis, caption }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-xs">
      <caption className="text-right text-xs font-bold text-muted pb-1">{caption}</caption>
      <thead>
        <tr className="text-right text-muted border-b border-line">
          <th className="py-1.5 font-bold">شرح هزینه</th>
          <th className="py-1.5 font-bold">{basis}</th>
          <th className="py-1.5 font-bold">مبلغ (ریال)</th>
        </tr>
      </thead>
      <tbody>
        {costs.map((c, i) => (
          <tr key={i} className="border-b border-line last:border-0">
            <td className="py-1.5">
              {c.title}
              {c.note && <span className="block text-muted">{c.note}</span>}
            </td>
            <td className="py-1.5 text-ink-soft">{c.basis || '—'}</td>
            <td className="py-1.5 tabular-nums font-bold">{formatRial(c.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** F-HR-009's «گزارش تسویه مأموریت»: the real costs, the advance received, what was approved and what is left. */
const SettlementView: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const s = (detail.data as unknown as MissionData).settlement!;
  return (
    <section className="space-y-3 p-4 rounded-2xl bg-surface" aria-label="گزارش تسویهٔ مأموریت">
      <h4 className="text-sm font-black text-ink">گزارش تسویهٔ مأموریت</h4>
      {s.costs.length > 0 ? <CostTable costs={s.costs} basis="مستند" caption="هزینه‌های واقعی" /> : <p className="text-xs text-muted">هزینه‌ای گزارش نشده است.</p>}
      {s.note && <p className="text-xs text-ink-soft whitespace-pre-line">«{s.note}»</p>}
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="مبلغ علی‌الحساب دریافتی">{formatRial(detail.advancePaid)} ریال</Field>
        <Field label="هزینه‌های گزارش‌شده">{formatRial(s.reportedTotal)} ریال</Field>
        <Field label="مجموع هزینه‌های تأییدشده">
          <b>{formatRial(s.approvedTotal)} ریال</b>
          {s.approvedTotal !== s.reportedTotal && <span className="block text-xs text-amber-800 font-bold">کمتر از گزارش؛ دلیل در تاریخچه است.</span>}
        </Field>
        <Field label="وضعیت نهایی">
          <b>{balanceLabel(detail.balance ?? 0)}</b>
          {s.settledAt && <span className="block text-xs text-emerald-800 font-bold">تسویه شد{s.reference ? ` · سند ${toPersianDigits(s.reference)}` : ''}{s.settledDate ? ` · ${toPersianDigits(s.settledDate)}` : ''}</span>}
          <FixPayment detail={detail} of="settlement" />
        </Field>
      </dl>
    </section>
  );
};

/**
 * Back from the trip: the real costs with their vouchers. Lines start from the estimate's titles (amounts
 * empty, so nothing is sent as spent by mistake); sent again after a return, they start from the last report.
 */
const ReportBox: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const id = useId();
  const d = detail.data as unknown as MissionData;
  const [costs, setCosts] = useState<MissionCost[]>(
    d.settlement?.costs.length ? d.settlement.costs : d.costs.length ? d.costs.map((c) => emptyCost(c.title)) : [emptyCost()],
  );
  const [note, setNote] = useState(d.settlement?.note ?? '');
  const [busy, setBusy] = useState(false);
  const total = missionTotal(costs);
  // The settlement's last word: sent back by an approver, or the report itself.
  const lastReturn = [...detail.events].reverse().find((e) => e.action === 'reported' || (e.action === 'returned' && detail.steps.some((s) => s.step === e.step && s.settlement)));
  const send = async () => {
    setBusy(true);
    try {
      await api.post(`/api/hr/requests/${detail.id}/report`, { costs: filledCosts(costs), note: note.trim() });
      toast.success('گزارش تسویه فرستاده شد.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box title="گزارش تسویهٔ مأموریت">
      {lastReturn?.action === 'returned' && (
        <p className="text-sm text-orange-900 bg-orange-50 rounded-xl p-2.5">
          برای اصلاح برگشت ({lastReturn.actorName}): «{lastReturn.comment}»
        </p>
      )}
      {!tripOver(detail) && <p className="text-xs text-ink-soft">مأموریت تا {toPersianDigits(d.toDate)} است. گزارش را بعد از برگشت بفرستید؛ اگر زودتر برگشتید همین حالا هم می‌شود.</p>}
      <p className="text-xs text-ink-soft">هزینه‌هایی را که واقعاً شد بنویسید، هر کدام با مستندش (شمارهٔ فاکتور، بلیت، رسید). مستندهای کاغذی را به مالی بدهید.</p>
      <CostRows costs={costs} onChange={setCosts} basisLabel="مستند (فاکتور، بلیت، رسید)" basisPlaceholder="مثلاً فاکتور هتل ۹۱۲" />
      <div>
        <label htmlFor={`${id}-note`} className={labelClass}>
          توضیح (اختیاری)
        </label>
        <textarea id={`${id}-note`} rows={2} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-xl bg-white text-sm">
        <Field label="جمع هزینه‌ها">{formatRial(total)} ریال</Field>
        <Field label="مساعدهٔ دریافتی">{formatRial(detail.advancePaid)} ریال</Field>
        <Field label="نتیجه">
          <b>{balanceLabel(settlementBalance(total, detail.advancePaid))}</b>
        </Field>
      </dl>
      <button type="button" onClick={send} disabled={busy} className={primaryButtonClass}>
        <Receipt className="w-4 h-4" /> {total > 0 ? 'ارسال گزارش تسویه' : 'هزینه‌ای نداشتم؛ ارسال'}
      </button>
    </Box>
  );
};

/** Finance records how the difference with the advance was settled, with its document in Rahkaran. */
const SettleBox: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const id = useId();
  const [date, setDate] = useState(todayJalali());
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const balance = detail.balance ?? 0;
  const settle = async () => {
    setBusy(true);
    try {
      await api.post(`/api/hr/requests/${detail.id}/settled`, { date, reference: reference.trim() });
      toast.success('تسویه ثبت شد.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box title="تسویهٔ نهایی مأموریت">
      <p className="text-sm">
        {balanceLabel(balance)} ({detail.subject.name}).
        {balance < 0 && <span className="block text-xs text-ink-soft">برگشت مبلغ یا کسر آن از حقوق را در راهکاران ثبت کنید.</span>}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-date`} className={labelClass}>
            تاریخ تسویه
          </label>
          <JalaliDateInput id={`${id}-date`} value={date} onChange={setDate} />
        </div>
        <div>
          <label htmlFor={`${id}-ref`} className={labelClass}>
            شمارهٔ سند در راهکاران (اختیاری)
          </label>
          <input id={`${id}-ref`} value={reference} maxLength={REFERENCE_MAX} onChange={(e) => setReference(e.target.value)} className={inputClass} dir="ltr" />
        </div>
      </div>
      <button type="button" onClick={settle} disabled={busy} className={primaryButtonClass}>
        <Scale className="w-4 h-4" /> تسویه شد
      </button>
    </Box>
  );
};

/** The approver's box: the amount where this step may change it, a comment, and approve, return or reject. */
const DecisionBox: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const id = useId();
  const { currentUser } = usePortal();
  const step = currentOf(detail)!;
  // A substitute is told whose place they take; what they sign says so too.
  const standsFor = detail.waitingOn.find((p) => p.id === currentUser?.id)?.for;
  const behalf = standsFor ? <p className="text-xs font-bold text-sky-900">به جانشینی از {standsFor} تصمیم می‌گیرید.</p> : null;
  // On a settlement the amount is the approved costs; it may only go down, and the settlement is never rejected.
  const settlement = step.settlement ? (detail.data as unknown as MissionData).settlement : undefined;
  const base = settlement ? settlement.approvedTotal : detail.amount;
  const [comment, setComment] = useState('');
  const [amount, setAmount] = useState(base);
  const canChange = settlement ? detail.can.setApproved : detail.can.setAmount;
  const [busy, setBusy] = useState<HrDecision | null>(null);
  const decide = async (decision: HrDecision) => {
    const why = decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.';
    const approving = decision === 'approve';
    const wrong = showFieldErrors({
      [`${id}-amount`]: approving && detail.form === 'advance' && amount <= 0 && 'مبلغ مساعده باید بیشتر از صفر باشد. برای نپذیرفتن، درخواست را رد کنید.',
      [`${id}-approved`]: approving && settlement && amount > settlement.reportedTotal && 'هزینه‌های تأییدشده از هزینه‌های گزارش‌شده بیشتر نمی‌شود.',
      [`${id}-comment`]: !approving && !comment.trim() && why,
    });
    if (wrong) return;
    setBusy(decision);
    try {
      await api.post(`/api/hr/requests/${detail.id}/decision`, { decision, comment: comment.trim(), ...(canChange && amount !== base ? { amount } : {}) });
      toast.success(decision === 'approve' ? 'تأیید شما ثبت شد.' : decision === 'reject' ? 'درخواست رد شد.' : 'درخواست برای اصلاح برگشت.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  if (settlement) {
    return (
      <Box title={`تأیید هزینه‌های مأموریت (${step.signer})`}>
        {behalf}
        <p className="text-xs text-ink-soft">هزینه‌های گزارش‌شده و مستندهایشان پایین‌تر آمده است. {canChange && 'اگر بخشی پذیرفته نیست، مبلغ تأییدشده را کم کنید و دلیلش را بنویسید.'}</p>
        {step.hint && <p className="text-xs text-ink-soft">{step.hint}</p>}
        {canChange && (
          <AmountInput id={`${id}-approved`} label="مجموع هزینه‌های تأییدشده" value={amount} onChange={setAmount} hint={`گزارش‌شده: ${formatRial(settlement.reportedTotal)} ریال`} />
        )}
        <p className="text-sm">
          نتیجه: <b>{balanceLabel(settlementBalance(amount, detail.advancePaid))}</b>
        </p>
        <div>
          <label htmlFor={`${id}-comment`} className={labelClass}>
            نظر (برای برگشت لازم است)
          </label>
          <textarea id={`${id}-comment`} rows={2} value={comment} maxLength={COMMENT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => decide('approve')} disabled={busy !== null} className={primaryButtonClass}>
            <Check className="w-4 h-4" /> {amount !== base ? 'تأیید با مبلغ کمتر' : step.approveLabel || 'تأیید هزینه‌ها'}
          </button>
          {detail.can.decisions.includes('return') && (
            <button type="button" onClick={() => decide('return')} disabled={busy !== null} className={secondaryButtonClass}>
              <RotateCcw className="w-4 h-4" /> برگشت به همکار برای اصلاح
            </button>
          )}
        </div>
      </Box>
    );
  }
  return (
    <Box title={`تصمیم شما (${step.signer})`}>
      {behalf}
      {step.hint && <p className="text-xs text-ink-soft">{step.hint}</p>}
      {detail.can.setAmount && detail.form === 'advance' && <p className="text-xs text-amber-900">یادآوری: {ADVANCE_CAP_HINT}. پیش از تأیید بررسی کنید.</p>}
      {detail.can.setAmount && (
        <AmountInput
          id={`${id}-amount`}
          label={detail.form === 'advance' ? 'مبلغ مساعدهٔ تأییدشده' : 'مبلغ مساعدهٔ مأموریت'}
          value={amount}
          onChange={setAmount}
          hint={detail.form === 'mission' ? 'اگر مساعده لازم نیست، صفر بگذارید.' : undefined}
        />
      )}
      <div>
        <label htmlFor={`${id}-comment`} className={labelClass}>
          نظر (برای برگشت یا رد لازم است)
        </label>
        <textarea id={`${id}-comment`} rows={2} value={comment} maxLength={COMMENT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => decide('approve')} disabled={busy !== null} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> {detail.can.setAmount && amount !== detail.amount ? 'تأیید با مبلغ تازه' : step.approveLabel || 'تأیید'}
        </button>
        {detail.can.decisions.includes('return') && (
          <button type="button" onClick={() => decide('return')} disabled={busy !== null} className={secondaryButtonClass}>
            <RotateCcw className="w-4 h-4" /> برگشت برای اصلاح
          </button>
        )}
        {detail.can.decisions.includes('reject') && (
          <button type="button" onClick={() => decide('reject')} disabled={busy !== null} className={`${secondaryButtonClass} text-danger-800`}>
            <XCircle className="w-4 h-4" /> رد
          </button>
        )}
      </div>
    </Box>
  );
};

/** Finance records the mission advance as paid, with its document number in Rahkaran. */
const PayBox: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const id = useId();
  const [date, setDate] = useState(todayJalali());
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const pay = async () => {
    setBusy(true);
    try {
      await api.post(`/api/hr/requests/${detail.id}/paid`, { date, reference: reference.trim() });
      toast.success('پرداخت ثبت شد.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box title="ثبت پرداخت مساعده">
      <p className="text-sm">
        مبلغ <b className="tabular-nums">{formatRial(detail.amount)} ریال</b> به {detail.subject.name}.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-date`} className={labelClass}>
            تاریخ پرداخت
          </label>
          <JalaliDateInput id={`${id}-date`} value={date} onChange={setDate} />
        </div>
        <div>
          <label htmlFor={`${id}-ref`} className={labelClass}>
            شمارهٔ سند در راهکاران (اختیاری)
          </label>
          <input id={`${id}-ref`} value={reference} maxLength={REFERENCE_MAX} onChange={(e) => setReference(e.target.value)} className={inputClass} dir="ltr" />
        </div>
      </div>
      <button type="button" onClick={pay} disabled={busy} className={primaryButtonClass}>
        <Banknote className="w-4 h-4" /> پرداخت شد
      </button>
    </Box>
  );
};

const ReceiveBox: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const [busy, setBusy] = useState(false);
  const receive = async () => {
    setBusy(true);
    try {
      await api.post(`/api/hr/requests/${detail.id}/received`, {});
      toast.success('دریافت مساعده ثبت شد.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box title="دریافت مساعدهٔ مأموریت">
      <p className="text-sm">
        مالی پرداخت <b className="tabular-nums">{formatRial(detail.amount)} ریال</b> را ثبت کرده است. اگر به دستتان رسیده، تأیید کنید.
      </p>
      <button type="button" onClick={receive} disabled={busy} className={primaryButtonClass}>
        <CheckCircle2 className="w-4 h-4" /> دریافت کردم
      </button>
    </Box>
  );
};

const CancelBox: React.FC<{ detail: HrRequestDetail; onDone: () => void }> = ({ detail, onDone }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${secondaryButtonClass} text-danger-800`}>
        <Ban className="w-4 h-4" /> لغو درخواست
      </button>
    );
  }
  const cancel = async () => {
    if (showFieldErrors({ [`${id}-why`]: !comment.trim() && 'علت لغو را بنویسید.' })) return;
    setBusy(true);
    try {
      await api.post(`/api/hr/requests/${detail.id}/cancel`, { comment: comment.trim() });
      toast.success('درخواست لغو شد.');
      hrChanged();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box title="لغو درخواست" tone="plain">
      <div>
        <label htmlFor={`${id}-why`} className={labelClass}>
          علت لغو
        </label>
        <textarea id={`${id}-why`} rows={2} value={comment} maxLength={COMMENT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={cancel} disabled={busy} className={`${primaryButtonClass}`}>
          <Ban className="w-4 h-4" /> لغو شود
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondaryButtonClass}>
          نه، بماند
        </button>
      </div>
    </Box>
  );
};

const History: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => (
  <ol className="space-y-2 text-xs" aria-label="تاریخچه">
    {detail.events.map((e) => (
      <li key={e.id} className="flex flex-wrap gap-x-2 gap-y-0.5 border-r-2 border-line pr-2.5">
        <span className="font-bold text-ink">{HR_ACTION_LABELS[e.action]}</span>
        {e.signer && <span className="text-muted">({e.signer})</span>}
        <span className="text-ink-soft">{e.actorName}</span>
        <span className="text-faint">{formatDateTime(e.at)}</span>
        {e.amount !== null && e.action !== 'list_paid' && <span className="text-amber-800 font-bold">مبلغ: {formatRial(e.amount)} ریال</span>}
        {e.comment && <span className="basis-full text-ink-soft whitespace-pre-line">«{e.comment}»</span>}
      </li>
    ))}
  </ol>
);

const VIEWS_FIRST = 5;

/** Who opened a request that carries national IDs, latest first; only HR has this list. */
const Views: React.FC<{ views: NonNullable<HrRequestDetail['views']> }> = ({ views }) => {
  const [all, setAll] = useState(false);
  return (
    <section className="space-y-2" aria-label="سابقهٔ دیدن">
      <h4 className="text-sm font-black text-ink">سابقهٔ دیدن</h4>
      <p className="text-xs text-muted">چون این فرم کد ملی و شمارهٔ حساب دارد. فقط منابع انسانی و مدیر سامانه این فهرست را می‌بینند.</p>
      <ul className="space-y-1.5 text-xs">
        {(all ? views : views.slice(0, VIEWS_FIRST)).map((v) => (
          <li key={v.id} className="flex flex-wrap gap-x-2">
            <span className="font-bold text-ink">{v.name}</span>
            {v.position && <span className="text-muted">{v.position}</span>}
            <span className="text-faint">{formatDateTime(v.at)}</span>
          </li>
        ))}
      </ul>
      {!all && views.length > VIEWS_FIRST && (
        <button type="button" onClick={() => setAll(true)} className="text-xs font-bold text-red-800 hover:underline">
          همه ({toPersianDigits(views.length)})
        </button>
      )}
    </section>
  );
};

/** One request: where it is, what it asks, what this person may do with it now, and its history. */
export const HrRequestModal: React.FC<{ id: string; onClose: () => void; onEdit: (detail: HrRequestDetail) => void }> = ({ id, onClose, onEdit }) => {
  const { data: detail, error } = useHrRequest(id);
  if (!detail) {
    return (
      <Modal title="درخواست" onClose={onClose} size="lg">
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'این درخواست پیدا نشد یا دیدن آن برای شما نیست.' : 'در حال دریافت…'}
        </p>
      </Modal>
    );
  }
  const info = HR_FORMS[detail.form];
  const where = whereItIs(detail);
  return (
    <Modal
      title={requestTitle(detail)}
      subtitle={`شمارهٔ ${toPersianDigits(detail.number)} · ${info.code} · ${toPersianDigits(detail.requestDate)}`}
      icon={detail.form === 'advance' ? <Banknote className="w-5 h-5" /> : detail.form === 'insurance' ? <ShieldPlus className="w-5 h-5" /> : <Plane className="w-5 h-5" />}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" onClick={() => window.print()} className={secondaryButtonClass}>
            <Printer className="w-4 h-4" /> چاپ فرم {info.code}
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
            <HrStatusPill request={detail} />
            <span className={`text-xs ${where.mine ? 'font-bold text-amber-800' : 'text-muted'}`}>{where.text}</span>
          </div>
          <ProgressLine request={detail} />
        </div>
        {detail.stuck && (
          <p role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-danger-50 text-danger-800 text-xs font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            برای این مرحله کسی تعیین نشده است. مدیر اداری و منابع انسانی باید آن را در «نقش‌ها»ی «مرکز تنظیمات» تعیین کند.
          </p>
        )}

        {detail.can.decide && <DecisionBox key={`${detail.id}:${detail.updatedAt}`} detail={detail} />}
        {detail.can.pay && <PayBox detail={detail} />}
        {detail.can.receive && <ReceiveBox detail={detail} />}
        {detail.can.report && <ReportBox key={`${detail.id}:${detail.updatedAt}`} detail={detail} />}
        {detail.can.settle && <SettleBox detail={detail} />}
        {detail.can.edit && (
          <Box title="این درخواست برای اصلاح برگشته است">
            <p className="text-sm text-ink-soft">{[...detail.events].reverse().find((e) => e.action === 'returned')?.comment}</p>
            <button type="button" onClick={() => onEdit(detail)} className={primaryButtonClass}>
              <Pencil className="w-4 h-4" /> اصلاح و ارسال دوباره
            </button>
          </Box>
        )}

        <RatingBox requestId={detail.id} enabled={detail.mine && (detail.status === 'done' || detail.status === 'rejected')} />

        {IDENTITY_FORMS.includes(detail.form) && !detail.mine && (
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Eye className="w-3.5 h-3.5 shrink-0" /> این فرم کد ملی و شمارهٔ حساب دارد؛ باز کردن آن با نام شما ثبت شد.
          </p>
        )}
        <Details detail={detail} />

        <section className="space-y-2">
          <h4 className="text-sm font-black text-ink">تاریخچه</h4>
          <History detail={detail} />
        </section>

        {detail.views && <Views views={detail.views} />}

        {detail.can.cancel && <CancelBox detail={detail} onDone={onClose} />}
      </div>
      <PrintPortal>
        {detail.form === 'advance' ? <AdvanceSheet detail={detail} /> : detail.form === 'insurance' ? <InsuranceSheet detail={detail} /> : <MissionSheet detail={detail} />}
      </PrintPortal>
    </Modal>
  );
};

import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, Ban, Banknote, Check, CheckCircle2, Pencil, Plane, Printer, RotateCcw, ShieldPlus, XCircle } from 'lucide-react';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { PrintPortal } from '../common/PrintSheet';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import {
  ADVANCE_CAP_HINT,
  type AdvanceData,
  batchLabel,
  COMMENT_MAX,
  formatRial,
  HR_ACTION_LABELS,
  HR_FORMS,
  HR_STEP_SIGNERS,
  type HrDecision,
  type MissionData,
  REFERENCE_MAX,
  rialWords,
} from '../../../shared/hrServices';
import { hrChanged, type HrRequestDetail, useHrRequest } from './hrStore';
import { AmountInput, HrStatusPill, monthLabel, ProgressLine, requestTitle, whereItIs } from './parts';
import { AdvanceSheet, InsuranceSheet, MissionSheet } from './HrSheets';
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
            {detail.batch.paidDate && ` · واریز ${toPersianDigits(detail.batch.paidDate)}`}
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
        {detail.paymentRef && <Field label="شمارهٔ سند پرداخت">{toPersianDigits(detail.paymentRef)}</Field>}
      </dl>
      {d.costs.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-right text-muted border-b border-line">
                <th className="py-1.5 font-bold">شرح هزینه</th>
                <th className="py-1.5 font-bold">مبنا</th>
                <th className="py-1.5 font-bold">مبلغ (ریال)</th>
              </tr>
            </thead>
            <tbody>
              {d.costs.map((c, i) => (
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
      )}
    </div>
  );
};

/** The approver's box: the amount where this step may change it, a comment, and approve, return or reject. */
const DecisionBox: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const id = useId();
  const [comment, setComment] = useState('');
  const [amount, setAmount] = useState(detail.amount);
  const [busy, setBusy] = useState<HrDecision | null>(null);
  const decide = async (decision: HrDecision) => {
    if (decision !== 'approve' && !comment.trim()) {
      toast.error(decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.');
      return;
    }
    if (decision === 'approve' && detail.form === 'advance' && amount <= 0) {
      toast.error('مبلغ مساعده باید بیشتر از صفر باشد. برای نپذیرفتن، درخواست را رد کنید.');
      return;
    }
    setBusy(decision);
    try {
      await api.post(`/api/hr/requests/${detail.id}/decision`, { decision, comment: comment.trim(), ...(detail.can.setAmount && amount !== detail.amount ? { amount } : {}) });
      toast.success(decision === 'approve' ? 'تأیید شما ثبت شد.' : decision === 'reject' ? 'درخواست رد شد.' : 'درخواست برای اصلاح برگشت.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const step = detail.currentStep!;
  return (
    <Box title={`تصمیم شما (${HR_STEP_SIGNERS[step]})`}>
      {detail.form === 'advance' && step === 'hr' && <p className="text-xs text-amber-900">یادآوری: {ADVANCE_CAP_HINT}. پیش از تأیید بررسی کنید.</p>}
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
          <Check className="w-4 h-4" /> {detail.can.setAmount && amount !== detail.amount ? 'تأیید با مبلغ تازه' : 'تأیید'}
        </button>
        <button type="button" onClick={() => decide('return')} disabled={busy !== null} className={secondaryButtonClass}>
          <RotateCcw className="w-4 h-4" /> برگشت برای اصلاح
        </button>
        <button type="button" onClick={() => decide('reject')} disabled={busy !== null} className={`${secondaryButtonClass} text-red-800`}>
          <XCircle className="w-4 h-4" /> رد
        </button>
      </div>
    </Box>
  );
};

/** Finance records the mission advance as paid, with its document number in Rahkaran. */
const PayBox: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const id = useId();
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const pay = async () => {
    setBusy(true);
    try {
      await api.post(`/api/hr/requests/${detail.id}/paid`, { reference: reference.trim() });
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
      <div>
        <label htmlFor={`${id}-ref`} className={labelClass}>
          شمارهٔ سند در راهکاران (اختیاری)
        </label>
        <input id={`${id}-ref`} value={reference} maxLength={REFERENCE_MAX} onChange={(e) => setReference(e.target.value)} className={`${inputClass} sm:w-60`} dir="ltr" />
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
      <button type="button" onClick={() => setOpen(true)} className={`${secondaryButtonClass} text-red-800`}>
        <Ban className="w-4 h-4" /> لغو درخواست
      </button>
    );
  }
  const cancel = async () => {
    if (!comment.trim()) {
      toast.error('علت لغو را بنویسید.');
      return;
    }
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
        {e.step && <span className="text-muted">({HR_STEP_SIGNERS[e.step]})</span>}
        <span className="text-ink-soft">{e.actorName}</span>
        <span className="text-faint">{formatDateTime(e.at)}</span>
        {e.amount !== null && e.action !== 'list_paid' && <span className="text-amber-800 font-bold">مبلغ: {formatRial(e.amount)} ریال</span>}
        {e.comment && <span className="basis-full text-ink-soft whitespace-pre-line">«{e.comment}»</span>}
      </li>
    ))}
  </ol>
);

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
          <p role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-red-50 text-red-800 text-xs font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            برای این مرحله کسی تعیین نشده است. مدیر اداری و منابع انسانی باید آن را در «ساختار سازمانی» این بخش تعیین کند.
          </p>
        )}

        {detail.can.decide && <DecisionBox key={`${detail.id}:${detail.updatedAt}`} detail={detail} />}
        {detail.can.pay && <PayBox detail={detail} />}
        {detail.can.receive && <ReceiveBox detail={detail} />}
        {detail.can.edit && (
          <Box title="این درخواست برای اصلاح برگشته است">
            <p className="text-sm text-ink-soft">{[...detail.events].reverse().find((e) => e.action === 'returned')?.comment}</p>
            <button type="button" onClick={() => onEdit(detail)} className={primaryButtonClass}>
              <Pencil className="w-4 h-4" /> اصلاح و ارسال دوباره
            </button>
          </Box>
        )}

        <RatingBox requestId={detail.id} enabled={detail.mine && (detail.status === 'done' || detail.status === 'rejected')} />

        <Details detail={detail} />

        <section className="space-y-2">
          <h4 className="text-sm font-black text-ink">تاریخچه</h4>
          <History detail={detail} />
        </section>

        {detail.can.cancel && <CancelBox detail={detail} onDone={onClose} />}
      </div>
      <PrintPortal>
        {detail.form === 'advance' ? <AdvanceSheet detail={detail} /> : detail.form === 'insurance' ? <InsuranceSheet detail={detail} /> : <MissionSheet detail={detail} />}
      </PrintPortal>
    </Modal>
  );
};

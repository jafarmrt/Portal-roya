import React, { useId, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Banknote, Check, ClipboardList, Download, Printer, Send, Undo2, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { EmptyState } from '../common/Placeholder';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { PrintPortal } from '../common/PrintSheet';
import { api, errorMessage } from '../../lib/api';
import { showFieldErrors } from '../../lib/fieldErrors';
import { downloadCsv } from '../../lib/download';
import { formatDateTime, todayJalali, toPersianDigits } from '../../lib/jalali';
import { type AdvanceData, ADVANCE_LIST_FORM, BATCH_STATUS_LABELS, batchLabel, type BatchStatus, COMMENT_MAX, formatRial, HR_ACTION_LABELS, REFERENCE_MAX, rialWords } from '../../../shared/hrServices';
import { type BatchDetail, type BatchView, hrChanged, type HrRequestView, useAdvanceLists, useBatch } from './hrStore';
import { monthLabel } from './parts';
import { AdvanceListSheet } from './HrSheets';

const BATCH_TONES: Record<BatchStatus, string> = {
  finance: 'bg-amber-100 text-amber-900',
  payment: 'bg-sky-100 text-sky-900',
  paid: 'bg-emerald-100 text-emerald-900',
  closed: 'bg-surface-strong text-muted',
};

export const BatchStatusPill: React.FC<{ status: BatchStatus }> = ({ status }) => (
  <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-bold ${BATCH_TONES[status]}`}>{BATCH_STATUS_LABELS[status]}</span>
);

/** The list as finance takes it into Excel (F-FI-007's columns, with the months and the request numbers). */
function exportBatch(batch: BatchDetail) {
  const rows = batch.items.map((r, i) => {
    const d = r.data as unknown as AdvanceData;
    return [
      String(i + 1),
      r.subject.name,
      r.subject.code,
      r.department,
      String(r.amount),
      monthLabel(d.month),
      monthLabel(d.deductMonth),
      r.number,
      r.status === 'rejected' ? 'حذف شد' : r.status === 'done' ? 'واریز شد' : 'تأیید منابع انسانی',
    ];
  });
  downloadCsv(`advance-list-${batch.number.replace(/\//g, '-')}.csv`, [
    ['ردیف', 'نام و نام خانوادگی', 'کد پرسنلی', 'واحد', 'مبلغ (ریال)', 'از حقوق ماه', 'کسر از حقوق ماه', 'شمارهٔ درخواست', 'وضعیت'],
    ...rows,
    ['', 'جمع', '', '', String(batch.items.filter((r) => r.status !== 'rejected').reduce((s, r) => s + r.amount, 0)), '', '', '', ''],
  ]);
}

/** The finance manager approves the list, taking out rows with a reason. */
const ApproveBox: React.FC<{ batch: BatchDetail }> = ({ batch }) => {
  const id = useId();
  const [removed, setRemoved] = useState<Record<string, string>>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const removing = Object.keys(removed);
  const total = batch.items.filter((r) => r.status === 'approved' && !(r.id in removed)).reduce((s, r) => s + r.amount, 0);
  const approve = async () => {
    if (showFieldErrors(Object.fromEntries(removing.map((rid) => [`${id}-why-${rid}`, !removed[rid].trim() && 'علت حذف این ردیف را بنویسید.'])))) return;
    setBusy(true);
    try {
      await api.post(`/api/hr/batches/${batch.id}/approve`, { removed: removing.map((rid) => ({ id: rid, comment: removed[rid].trim() })), comment: comment.trim() });
      toast.success('فهرست تأیید شد و برای واریز رفت.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="p-4 rounded-2xl border border-amber-300 bg-amber-50/60 space-y-3">
      <h4 className="text-sm font-black text-ink">تأیید شما (مدیر مالی)</h4>
      <ul className="divide-y divide-line border border-line rounded-xl bg-white">
        {batch.items
          .filter((r) => r.status === 'approved')
          .map((r) => {
            const out = r.id in removed;
            return (
              <li key={r.id} className={`p-2.5 space-y-2 ${out ? 'bg-danger-50' : ''}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`font-bold ${out ? 'line-through text-muted' : 'text-ink'}`}>{r.subject.name}</span>
                  <span className="text-muted">{r.department}</span>
                  <span className="flex-1" />
                  <span className="tabular-nums font-bold">{formatRial(r.amount)}</span>
                  {out ? (
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...removed };
                        delete next[r.id];
                        setRemoved(next);
                      }}
                      className="flex items-center gap-1 font-bold text-ink hover:underline"
                    >
                      <Undo2 className="w-3.5 h-3.5" /> برگرداندن
                    </button>
                  ) : (
                    <button type="button" onClick={() => setRemoved({ ...removed, [r.id]: '' })} className="flex items-center gap-1 font-bold text-danger-800 hover:underline">
                      <X className="w-3.5 h-3.5" /> حذف از فهرست
                    </button>
                  )}
                </div>
                {out && (
                  <input
                    id={`${id}-why-${r.id}`}
                    aria-label={`علت حذف ${r.subject.name}`}
                    placeholder="علت حذف (به همکار گفته می‌شود)"
                    value={removed[r.id]}
                    maxLength={COMMENT_MAX}
                    onChange={(e) => setRemoved({ ...removed, [r.id]: e.target.value })}
                    className={inputClass}
                  />
                )}
              </li>
            );
          })}
      </ul>
      <div>
        <label htmlFor={`${id}-comment`} className={labelClass}>
          نظر (اختیاری)
        </label>
        <textarea id={`${id}-comment`} rows={2} value={comment} maxLength={COMMENT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
      </div>
      <p className="text-sm">
        جمع برای واریز: <b className="tabular-nums">{formatRial(total)} ریال</b>
        <span className="block text-xs text-muted">{rialWords(total)}</span>
      </p>
      <button type="button" onClick={approve} disabled={busy} className={primaryButtonClass}>
        <Check className="w-4 h-4" /> {removing.length ? `تأیید، بدون ${toPersianDigits(removing.length)} ردیف حذف‌شده` : 'تأیید فهرست'}
      </button>
    </section>
  );
};

/** Whoever records payments in finance says the list was paid, with the date and the document number. */
const PayBox: React.FC<{ batch: BatchDetail }> = ({ batch }) => {
  const id = useId();
  const [date, setDate] = useState(todayJalali());
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const pay = async () => {
    setBusy(true);
    try {
      await api.post(`/api/hr/batches/${batch.id}/paid`, { date, reference: reference.trim() });
      toast.success('واریز فهرست ثبت شد.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="p-4 rounded-2xl border border-amber-300 bg-amber-50/60 space-y-3">
      <h4 className="text-sm font-black text-ink">ثبت واریز</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-date`} className={labelClass}>
            تاریخ واریز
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
        <Banknote className="w-4 h-4" /> واریز شد
      </button>
    </section>
  );
};

/** One list (F-FI-007): its rows, what finance does with it now, Excel and print. */
export const BatchModal: React.FC<{ id: string; onClose: () => void; onOpenRequest: (id: string) => void }> = ({ id, onClose, onOpenRequest }) => {
  const { data: batch, error } = useBatch(id);
  if (!batch) {
    return (
      <Modal title="فهرست مساعده" onClose={onClose}>
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'این فهرست پیدا نشد.' : 'در حال دریافت…'}
        </p>
      </Modal>
    );
  }
  const live = batch.items.filter((r) => r.status !== 'rejected');
  return (
    <Modal
      title={`${batchLabel(batch.number)} مساعده`}
      subtitle={`${ADVANCE_LIST_FORM.title} · ${ADVANCE_LIST_FORM.code} · ${toPersianDigits(batch.listDate)}`}
      icon={<ClipboardList className="w-5 h-5" />}
      onClose={onClose}
      size="xl"
      footer={
        <>
          <button type="button" onClick={() => exportBatch(batch)} className={secondaryButtonClass}>
            <Download className="w-4 h-4" /> خروجی اکسل
          </button>
          <button type="button" onClick={() => window.print()} className={secondaryButtonClass}>
            <Printer className="w-4 h-4" /> چاپ {ADVANCE_LIST_FORM.code}
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            بستن
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <BatchStatusPill status={batch.status} />
          <span className="text-muted">
            {toPersianDigits(live.length)} درخواست · جمع <b className="text-ink tabular-nums">{formatRial(live.reduce((s, r) => s + r.amount, 0))}</b> ریال · تهیه: {batch.preparedBy.name}
          </span>
          {!batch.waitingOnMe && batch.waitingOn.length > 0 && <span className="text-muted">· نزد {batch.waitingOn.map((p) => p.name).join('، ')}</span>}
          {batch.paidDate && (
            <span className="text-emerald-800 font-bold">
              · واریز {toPersianDigits(batch.paidDate)}
              {batch.paymentRef && ` (سند ${toPersianDigits(batch.paymentRef)})`}
            </span>
          )}
        </div>
        {batch.can.approve && <ApproveBox key={batch.id} batch={batch} />}
        {batch.can.pay && <PayBox batch={batch} />}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-right text-muted border-b border-line">
                <th className="py-2 font-bold">ردیف</th>
                <th className="py-2 font-bold">نام</th>
                <th className="py-2 font-bold">کد پرسنلی</th>
                <th className="py-2 font-bold">واحد</th>
                <th className="py-2 font-bold">مبلغ (ریال)</th>
                <th className="py-2 font-bold">کسر از</th>
                <th className="py-2 font-bold">وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {batch.items.map((r, i) => (
                <tr key={r.id} className={`border-b border-line last:border-0 ${r.status === 'rejected' ? 'text-faint line-through' : ''}`}>
                  <td className="py-2">{toPersianDigits(i + 1)}</td>
                  <td className="py-2">
                    <button type="button" onClick={() => onOpenRequest(r.id)} className="font-bold text-ink hover:underline">
                      {r.subject.name}
                    </button>
                  </td>
                  <td className="py-2">{toPersianDigits(r.subject.code) || '—'}</td>
                  <td className="py-2">{r.department}</td>
                  <td className="py-2 tabular-nums font-bold">{formatRial(r.amount)}</td>
                  <td className="py-2">{monthLabel((r.data as unknown as AdvanceData).deductMonth)}</td>
                  <td className="py-2">{r.status === 'rejected' ? 'حذف شد' : r.status === 'done' ? 'واریز شد' : 'در فهرست'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="space-y-2">
          <h4 className="text-sm font-black text-ink">تاریخچه</h4>
          <ol className="space-y-2 text-xs">
            {batch.events.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-2 border-r-2 border-line pr-2.5">
                <span className="font-bold text-ink">{HR_ACTION_LABELS[e.action]}</span>
                <span className="text-ink-soft">{e.actorName}</span>
                <span className="text-faint">{formatDateTime(e.at)}</span>
                {e.comment && <span className="basis-full text-ink-soft">«{e.comment}»</span>}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <PrintPortal>
        <AdvanceListSheet batch={batch} />
      </PrintPortal>
    </Modal>
  );
};

/** HR's pool of approved advances, closed into a list for finance on the list days. */
const PoolBox: React.FC<{ pool: HrRequestView[]; nextListDate: string }> = ({ pool, nextListDate }) => {
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const chosen = pool.filter((r) => !skipped.has(r.id));
  const total = chosen.reduce((s, r) => s + r.amount, 0);
  const { setActiveTab } = usePortal();
  const close = async () => {
    setBusy(true);
    try {
      const batch = await api.post<BatchDetail>('/api/hr/batches', { ids: chosen.map((r) => r.id) });
      toast.success(`${batchLabel(batch.number)} برای مدیر مالی رفت.`);
      hrChanged();
      setActiveTab('hr', `list-${batch.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
      <div>
        <h3 className="text-base font-black text-ink">مساعده‌های تأییدشده، منتظر فهرست</h3>
        <p className="text-xs text-muted">روز بستن فهرست بعدی: {toPersianDigits(nextListDate)}. هر ردیفی را که نمی‌خواهید در این فهرست برود، بردارید؛ در فهرست بعدی می‌ماند.</p>
      </div>
      {pool.length === 0 ? (
        <p className="text-sm text-muted">فعلاً مساعدهٔ تأییدشده‌ای منتظر نیست.</p>
      ) : (
        <>
          <ul className="divide-y divide-line border border-line rounded-2xl overflow-hidden">
            {pool.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={!skipped.has(r.id)}
                  onChange={(e) => {
                    const next = new Set(skipped);
                    if (e.target.checked) next.delete(r.id);
                    else next.add(r.id);
                    setSkipped(next);
                  }}
                  aria-label={`در فهرست: ${r.subject.name}`}
                  className="accent-red-700 w-4 h-4"
                />
                <button type="button" onClick={() => setActiveTab('hr', r.id)} className="font-bold text-ink hover:underline">
                  {r.subject.name}
                </button>
                <span className="text-xs text-muted">{r.department}</span>
                <span className="flex-1" />
                <span className="tabular-nums font-bold">{formatRial(r.amount)}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={close} disabled={busy || chosen.length === 0} className={primaryButtonClass}>
              <Send className="w-4 h-4" /> بستن فهرست و ارسال برای مدیر مالی ({toPersianDigits(chosen.length)})
            </button>
            <span className="text-sm">
              جمع: <b className="tabular-nums">{formatRial(total)} ریال</b>
            </span>
          </div>
        </>
      )}
    </section>
  );
};

const BatchRow: React.FC<{ batch: BatchView; onOpen: () => void }> = ({ batch: b, onOpen }) => (
  <li>
    <button type="button" onClick={onOpen} className={`w-full text-right px-4 py-3 hover:bg-surface flex flex-wrap items-center gap-2 ${b.waitingOnMe ? 'bg-amber-50' : ''}`}>
      <span className="text-sm font-black text-ink">{batchLabel(b.number)}</span>
      <span className="text-xs text-muted">
        {toPersianDigits(b.listDate)} · {toPersianDigits(b.count)} درخواست · {formatRial(b.total)} ریال
      </span>
      <span className="flex-1" />
      {b.waitingOnMe && <span className="text-xs font-bold text-amber-800">منتظر شما</span>}
      {!b.waitingOnMe && b.waitingOn.length > 0 && <span className="text-xs text-muted">نزد {b.waitingOn.map((p) => p.name).join('، ')}</span>}
      <BatchStatusPill status={b.status} />
    </button>
  </li>
);

/** «فهرست مساعده»: for HR the pool to close, and for HR and finance every list with its state. */
export const AdvanceListsView: React.FC<{ openBatch: (id: string) => void }> = ({ openBatch }) => {
  const { data, error } = useAdvanceLists(true);
  const batches = useMemo(() => [...(data?.batches ?? [])].sort((a, b) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.createdAt.localeCompare(a.createdAt)), [data]);
  if (!data) return <p className="text-sm text-muted text-center py-10" role="status">{error ? 'فهرست‌ها دریافت نشد.' : 'در حال دریافت…'}</p>;
  return (
    <div className="space-y-5" role="tabpanel">
      {data.canPrepare && <PoolBox pool={data.pool} nextListDate={data.nextListDate} />}
      <section className="space-y-2">
        <h3 className="text-base font-black text-ink">فهرست‌ها</h3>
        {batches.length === 0 ? (
          <EmptyState icon={<ClipboardList />} title="هنوز فهرستی بسته نشده است." compact />
        ) : (
          <ul className="divide-y divide-line border border-line rounded-2xl overflow-hidden bg-white">
            {batches.map((b) => (
              <BatchRow key={b.id} batch={b} onOpen={() => openBatch(b.id)} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

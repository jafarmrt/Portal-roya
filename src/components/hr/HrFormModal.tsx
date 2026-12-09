import React, { useId, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Banknote, Plane, Plus, Send, Trash2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { SearchableSelect } from '../common/SearchableSelect';
import { api, errorMessage } from '../../lib/api';
import { toJalali, toPersianDigits } from '../../lib/jalali';
import {
  ADVANCE_CAP_HINT,
  type AdvanceData,
  COMMENT_MAX,
  formatRial,
  HR_FORMS,
  type HrFormId,
  MISSION_COST_PRESETS,
  MISSION_COSTS_MAX,
  type MissionCost,
  type MissionData,
  missionTotal,
  NOTE_MAX,
  rialWords,
  SHORT_MAX,
} from '../../../shared/hrServices';
import { hrChanged, type HrRequestView, type HrSummary, useChainPreview } from './hrStore';
import { AmountInput, ChainPreviewList, monthLabel, monthsFrom } from './parts';

const Section: React.FC<{ title: string; children: React.ReactNode; hint?: string }> = ({ title, children, hint }) => (
  <section className="space-y-3">
    <div>
      <h4 className="text-sm font-black text-ink">{title}</h4>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
    {children}
  </section>
);

/** The colleague the request is for, as the form's head shows it. */
const WhoBox: React.FC<{ name: string; code: string; department: string; position: string }> = ({ name, code, department, position }) => (
  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-2xl bg-surface text-xs">
    <div>
      <span className="block text-muted">نام</span>
      <b className="text-ink">{name}</b>
    </div>
    <div>
      <span className="block text-muted">کد پرسنلی</span>
      <b className="text-ink">{code ? toPersianDigits(code) : '—'}</b>
    </div>
    <div>
      <span className="block text-muted">واحد</span>
      <b className="text-ink">{department || '—'}</b>
    </div>
    <div>
      <span className="block text-muted">سمت</span>
      <b className="text-ink">{position || '—'}</b>
    </div>
  </div>
);

const emptyCost = (title = ''): MissionCost => ({ title, basis: '', amount: 0, note: '' });

/**
 * A new request, or a returned one being corrected: «مساعدهٔ حقوق» (F-FI-006) or «مأموریت برون‌شهری»
 * (F-HR-009). The way it will go, with names, is shown before it is sent.
 */
export const HrFormModal: React.FC<{
  form: HrFormId;
  summary: HrSummary;
  request?: HrRequestView;
  onClose: () => void;
  onSaved: (id: string) => void;
}> = ({ form, summary, request, onClose, onSaved }) => {
  const { currentUser, employees } = usePortal();
  const id = useId();
  const info = HR_FORMS[form];
  const thisMonth = toJalali(new Date(), 'jYYYY/jMM');

  // ——— Advance ———
  const advance = request?.form === 'advance' ? (request.data as unknown as AdvanceData) : null;
  const [amount, setAmount] = useState(request?.form === 'advance' ? request.requestedAmount : 0);
  const [month, setMonth] = useState(advance?.month ?? thisMonth);
  const [deductMonth, setDeductMonth] = useState(advance?.deductMonth ?? thisMonth);
  const [note, setNote] = useState(advance?.note ?? '');

  // ——— Mission ———
  const mission = request?.form === 'mission' ? (request.data as unknown as MissionData) : null;
  const [subjectId, setSubjectId] = useState<string>(request?.subject.id ?? currentUser?.id ?? '');
  const [destination, setDestination] = useState(mission?.destination ?? '');
  const [purpose, setPurpose] = useState(mission?.purpose ?? '');
  const [fromDate, setFromDate] = useState(mission?.fromDate ?? '');
  const [toDate, setToDate] = useState(mission?.toDate ?? '');
  const [costs, setCosts] = useState<MissionCost[]>(mission?.costs.length ? mission.costs : [emptyCost(MISSION_COST_PRESETS[0])]);

  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const colleagues = useMemo(
    () =>
      employees
        .filter((e) => e.isActive && e.id !== currentUser?.id && summary.fileFor.includes(e.department))
        .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fa')),
    [employees, currentUser?.id, summary.fileFor],
  );
  const subject = form === 'mission' ? (employees.find((e) => e.id === subjectId) ?? currentUser) : currentUser;
  const total = missionTotal(costs);
  const { data: preview } = useChainPreview(form, form === 'mission' ? subjectId || null : null);
  const blocked = !request && form === 'advance' ? summary.forms.advance.blocked : null;

  const setCost = (i: number, next: Partial<MissionCost>) => setCosts(costs.map((c, j) => (j === i ? { ...c, ...next } : c)));
  const unusedPresets = MISSION_COST_PRESETS.filter((p) => !costs.some((c) => c.title === p));

  const send = async () => {
    if (form === 'advance' && amount <= 0) {
      toast.error('مبلغ مساعده را بنویسید.');
      return;
    }
    if (form === 'mission') {
      if (!destination.trim() || !purpose.trim()) {
        toast.error('مقصد و موضوع مأموریت را بنویسید.');
        return;
      }
      if (!fromDate || !toDate) {
        toast.error('تاریخ شروع و پایان مأموریت را بگذارید.');
        return;
      }
    }
    const body =
      form === 'advance'
        ? { form, amount, month, deductMonth, note: note.trim() }
        : {
            form,
            subjectId: subjectId && subjectId !== currentUser?.id ? subjectId : undefined,
            destination: destination.trim(),
            purpose: purpose.trim(),
            fromDate,
            toDate,
            costs: costs.filter((c) => c.title.trim() && (c.amount > 0 || c.basis.trim() || c.note.trim())).map((c) => ({ ...c, title: c.title.trim(), basis: c.basis.trim(), note: c.note.trim() })),
          };
    setBusy(true);
    try {
      const saved = request
        ? await api.put<HrRequestView>(`/api/hr/requests/${request.id}`, { ...body, comment: comment.trim() })
        : await api.post<HrRequestView>('/api/hr/requests', body);
      toast.success(request ? 'درخواست اصلاح شد و دوباره رفت.' : `درخواست شمارهٔ ${toPersianDigits(saved.number)} فرستاده شد.`);
      hrChanged();
      onSaved(saved.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={request ? `اصلاح ${info.label}` : info.label}
      subtitle={`${info.title} · ${info.code}`}
      icon={form === 'advance' ? <Banknote className="w-5 h-5" /> : <Plane className="w-5 h-5" />}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" onClick={send} disabled={busy || Boolean(blocked)} className={primaryButtonClass}>
            <Send className="w-4 h-4" /> {request ? 'ارسال دوباره' : 'ارسال'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {blocked && (
          <p role="alert" className="p-3 rounded-xl bg-amber-50 text-amber-900 text-sm font-bold">
            {blocked}
          </p>
        )}

        {form === 'advance' ? (
          <Section title="درخواست" hint={info.hint}>
            {currentUser && <WhoBox name={`${currentUser.firstName} ${currentUser.lastName}`} code={currentUser.employeeCode ?? ''} department={currentUser.department} position={currentUser.position} />}
            <AmountInput id={`${id}-amount`} label="مبلغ مساعده" value={amount} onChange={setAmount} hint={`${ADVANCE_CAP_HINT}.`} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${id}-month`} className={labelClass}>
                  از حقوق ماه
                </label>
                <select
                  id={`${id}-month`}
                  value={month}
                  onChange={(e) => {
                    setMonth(e.target.value);
                    if (deductMonth < e.target.value) setDeductMonth(e.target.value);
                  }}
                  className={inputClass}
                >
                  {monthsFrom(advance && advance.month < thisMonth ? advance.month : thisMonth, 3).map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${id}-deduct`} className={labelClass}>
                  کسر از حقوق ماه
                </label>
                <select id={`${id}-deduct`} value={deductMonth} onChange={(e) => setDeductMonth(e.target.value)} className={inputClass}>
                  {monthsFrom(month, 6).map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor={`${id}-note`} className={labelClass}>
                توضیحات (اختیاری)
              </label>
              <textarea id={`${id}-note`} rows={2} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} className={inputClass} />
            </div>
          </Section>
        ) : (
          <>
            <Section title="مأموریت">
              {colleagues.length > 0 && !request ? (
                <div>
                  <label htmlFor={`${id}-subject`} className={labelClass}>
                    مأموریت برای
                  </label>
                  <SearchableSelect id={`${id}-subject`} value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className={inputClass}>
                    <option value={currentUser?.id ?? ''}>خودم</option>
                    {colleagues.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.firstName} {e.lastName} ({e.position || e.department})
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
              ) : null}
              {subject && (
                <WhoBox
                  name={request ? request.subject.name : `${subject.firstName} ${subject.lastName}`}
                  code={request ? request.subject.code : (subject.employeeCode ?? '')}
                  department={request ? request.department : subject.department}
                  position={request ? request.subject.position : subject.position}
                />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor={`${id}-dest`} className={labelClass}>
                    مقصد (شهرستان یا کشور)
                  </label>
                  <input id={`${id}-dest`} value={destination} maxLength={SHORT_MAX} onChange={(e) => setDestination(e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label htmlFor={`${id}-from`} className={labelClass}>
                    از تاریخ
                  </label>
                  <JalaliDateInput id={`${id}-from`} value={fromDate} onChange={setFromDate} />
                </div>
                <div>
                  <label htmlFor={`${id}-to`} className={labelClass}>
                    تا تاریخ
                  </label>
                  <JalaliDateInput id={`${id}-to`} value={toDate} onChange={setToDate} />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor={`${id}-purpose`} className={labelClass}>
                    موضوع مأموریت
                  </label>
                  <textarea id={`${id}-purpose`} rows={2} value={purpose} maxLength={NOTE_MAX} onChange={(e) => setPurpose(e.target.value)} className={inputClass} />
                </div>
              </div>
            </Section>

            <Section title="مساعدهٔ مأموریت" hint="هزینه‌های برآوردی را بنویسید؛ جمع آن‌ها مساعدهٔ پیشنهادی شماست. مدیر واحد، معاونت و منابع انسانی می‌توانند آن را اصلاح کنند. بدون مبلغ، مأموریت فقط تأیید می‌شود.">
              <ul className="space-y-3">
                {costs.map((c, i) => (
                  <li key={i} className="p-3 rounded-2xl border border-line space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label htmlFor={`${id}-ct${i}`} className={labelClass}>
                          شرح هزینه
                        </label>
                        <input id={`${id}-ct${i}`} list={`${id}-presets`} value={c.title} maxLength={SHORT_MAX} onChange={(e) => setCost(i, { title: e.target.value })} className={inputClass} />
                      </div>
                      <div>
                        <label htmlFor={`${id}-cb${i}`} className={labelClass}>
                          مبنای محاسبه (اختیاری)
                        </label>
                        <input id={`${id}-cb${i}`} value={c.basis} maxLength={SHORT_MAX} placeholder="مثلاً ۳ شب × …" onChange={(e) => setCost(i, { basis: e.target.value })} className={inputClass} />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
                      <AmountInput id={`${id}-ca${i}`} label="مبلغ" value={c.amount} onChange={(v) => setCost(i, { amount: v })} compact />
                      <div>
                        <label htmlFor={`${id}-cn${i}`} className={labelClass}>
                          توضیح (اختیاری)
                        </label>
                        <input id={`${id}-cn${i}`} value={c.note} maxLength={SHORT_MAX} onChange={(e) => setCost(i, { note: e.target.value })} className={inputClass} />
                      </div>
                    </div>
                    <button type="button" onClick={() => setCosts(costs.filter((_, j) => j !== i))} className="flex items-center gap-1 text-xs font-bold text-red-800 hover:underline">
                      <Trash2 className="w-3.5 h-3.5" /> حذف این هزینه
                    </button>
                  </li>
                ))}
              </ul>
              <datalist id={`${id}-presets`}>
                {MISSION_COST_PRESETS.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              {costs.length < MISSION_COSTS_MAX && (
                <div className="flex flex-wrap gap-2">
                  {unusedPresets.map((p) => (
                    <button key={p} type="button" onClick={() => setCosts([...costs, emptyCost(p)])} className={secondaryButtonClass}>
                      <Plus className="w-3.5 h-3.5" /> {p}
                    </button>
                  ))}
                  <button type="button" onClick={() => setCosts([...costs, emptyCost()])} className={secondaryButtonClass}>
                    <Plus className="w-3.5 h-3.5" /> هزینهٔ دیگر
                  </button>
                </div>
              )}
              <p className="p-3 rounded-xl bg-surface text-sm">
                جمع مساعدهٔ پیشنهادی: <b className="tabular-nums">{formatRial(total)} ریال</b>
                {total > 0 && <span className="block text-xs text-muted">{rialWords(total)}</span>}
              </p>
            </Section>
          </>
        )}

        {request && (
          <div>
            <label htmlFor={`${id}-comment`} className={labelClass}>
              چه چیزی را اصلاح کردید؟ (اختیاری)
            </label>
            <textarea id={`${id}-comment`} rows={2} value={comment} maxLength={COMMENT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
          </div>
        )}

        <Section title="مسیر تأیید">
          <ChainPreviewList preview={preview} hasMoney={form === 'advance' || total > 0} form={form} />
          {form === 'advance' && (
            <p className="text-xs text-muted">
              منابع انسانی فهرست مساعده را {summary.listDays.map((d) => toPersianDigits(d)).join(' و ')} هر ماه می‌بندد و برای مالی می‌فرستد. فهرست بعدی: {toPersianDigits(summary.nextListDate)}.
            </p>
          )}
        </Section>
      </div>
    </Modal>
  );
};

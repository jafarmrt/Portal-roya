import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Send, ShieldPlus, Trash2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { api, errorMessage } from '../../lib/api';
import { showFieldErrors } from '../../lib/fieldErrors';
import { toPersianDigits } from '../../lib/jalali';
import { COMMENT_MAX, HR_FORMS } from '../../../shared/hrServices';
import {
  INSURANCE_DEPENDENTS_MAX,
  INSURANCE_RELATIONS,
  INSURANCE_TEXT_MAX,
  type InsuranceData,
  type InsuranceDependent,
  type InsuranceRelation,
  type InsuredPerson,
  insuranceConsent,
  isValidNationalId,
  isValidSheba,
  normalizeSheba,
  plainDigits,
} from '../../../shared/hrInsurance';
import { hrChanged, type HrRequestView, type HrSummary, useChainPreview } from './hrStore';
import { ChainPreviewList } from './parts';

const emptyPerson = (): InsuredPerson => ({ fatherName: '', nationalId: '', issuePlace: '', idNumber: '', birthDate: '', plan: '' });
const emptyDependent = (relation: InsuranceRelation): InsuranceDependent => ({ ...emptyPerson(), name: '', relation });

/** A field's own warning, shown once it has been typed in full: a wrong check digit is caught before sending. */
const Warn: React.FC<{ show: boolean; children: React.ReactNode }> = ({ show, children }) =>
  show ? (
    <p role="alert" className="mt-1 text-xs font-bold text-danger-800">
      {children}
    </p>
  ) : null;

const nationalIdWarning = (value: string) => plainDigits(value).length >= 10 && !isValidNationalId(value);

/**
 * The fields the form asks for each insured person (F-HR-032's columns): father's name, national ID,
 * place of issue, birth certificate number, birth date and the chosen plan.
 */
const PersonFields: React.FC<{ prefix: string; value: InsuredPerson; plans: string[]; onChange: (next: Partial<InsuredPerson>) => void }> = ({ prefix, value, plans, onChange }) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <div>
      <label htmlFor={`${prefix}-father`} className={labelClass}>
        نام پدر
      </label>
      <input id={`${prefix}-father`} value={value.fatherName} maxLength={INSURANCE_TEXT_MAX} onChange={(e) => onChange({ fatherName: e.target.value })} className={inputClass} />
    </div>
    <div>
      <label htmlFor={`${prefix}-nid`} className={labelClass}>
        کد ملی
      </label>
      <input
        id={`${prefix}-nid`}
        inputMode="numeric"
        dir="ltr"
        value={value.nationalId}
        maxLength={14}
        onChange={(e) => onChange({ nationalId: e.target.value })}
        className={`${inputClass} text-left tabular-nums`}
        aria-invalid={nationalIdWarning(value.nationalId)}
      />
      <Warn show={nationalIdWarning(value.nationalId)}>این کد ملی درست نیست.</Warn>
    </div>
    <div>
      <label htmlFor={`${prefix}-idn`} className={labelClass}>
        شمارهٔ شناسنامه
      </label>
      <input id={`${prefix}-idn`} inputMode="numeric" dir="ltr" value={value.idNumber} maxLength={12} onChange={(e) => onChange({ idNumber: e.target.value })} className={`${inputClass} text-left tabular-nums`} />
    </div>
    <div>
      <label htmlFor={`${prefix}-issue`} className={labelClass}>
        محل صدور
      </label>
      <input id={`${prefix}-issue`} value={value.issuePlace} maxLength={INSURANCE_TEXT_MAX} onChange={(e) => onChange({ issuePlace: e.target.value })} className={inputClass} />
    </div>
    <div>
      <label htmlFor={`${prefix}-birth`} className={labelClass}>
        تاریخ تولد
      </label>
      <JalaliDateInput id={`${prefix}-birth`} value={value.birthDate} onChange={(v) => onChange({ birthDate: v })} placeholder="۱۳۶۵/۰۴/۲۰" />
    </div>
    <div>
      <label htmlFor={`${prefix}-plan`} className={labelClass}>
        طرح انتخابی
      </label>
      {plans.length > 0 ? (
        <select id={`${prefix}-plan`} value={value.plan} onChange={(e) => onChange({ plan: e.target.value })} className={inputClass}>
          <option value="">انتخاب کنید…</option>
          {plans.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      ) : (
        <input id={`${prefix}-plan`} value={value.plan} maxLength={INSURANCE_TEXT_MAX} onChange={(e) => onChange({ plan: e.target.value })} className={inputClass} />
      )}
    </div>
  </div>
);

/** What is missing or wrong for one insured person, by the ids PersonFields gives its fields. */
const personProblems = (prefix: string, p: InsuredPerson) => ({
  [`${prefix}-father`]: !p.fatherName.trim() && 'نام پدر را بنویسید.',
  [`${prefix}-nid`]: !isValidNationalId(p.nationalId) && (p.nationalId.trim() ? 'این کد ملی درست نیست.' : 'کد ملی را بنویسید.'),
  [`${prefix}-idn`]: !p.idNumber.trim() && 'شمارهٔ شناسنامه را بنویسید.',
  [`${prefix}-issue`]: !p.issuePlace.trim() && 'محل صدور را بنویسید.',
  [`${prefix}-birth`]: !p.birthDate && 'تاریخ تولد را بگذارید.',
  [`${prefix}-plan`]: !p.plan.trim() && 'طرح را انتخاب کنید.',
});

const pickPerson = (p: Partial<InsuredPerson> | undefined): InsuredPerson => ({ ...emptyPerson(), ...p, plan: p?.plan ?? '' });

/**
 * «بیمهٔ تکمیلی» (F-HR-032): the colleague, the people they support and the account, with the form's
 * authorisation accepted by a tick. A returned form is corrected here; a new one starts from the last one sent.
 */
export const InsuranceFormModal: React.FC<{
  summary: HrSummary;
  request?: HrRequestView;
  /** The colleague's last insurance form, to start from. */
  previous?: HrRequestView;
  onClose: () => void;
  onSaved: (id: string) => void;
}> = ({ summary, request, previous, onClose, onSaved }) => {
  const { currentUser } = usePortal();
  const id = useId();
  const info = HR_FORMS.insurance;
  const plans = summary.insurancePlans ?? [];
  const start = (request ?? previous)?.data as Partial<InsuranceData> | undefined;
  const keepPlan = (plan: string) => (plans.length === 0 || plans.includes(plan) ? plan : '');

  const [main, setMain] = useState<InsuredPerson>(() => {
    const p = pickPerson(start);
    return { ...p, plan: keepPlan(p.plan), birthDate: p.birthDate || (currentUser?.birthDate ?? '') };
  });
  const [accountNumber, setAccountNumber] = useState(start?.accountNumber ?? '');
  const [sheba, setSheba] = useState(start?.sheba ?? '');
  const [dependents, setDependents] = useState<InsuranceDependent[]>(() =>
    (start?.dependents ?? []).map((d) => ({ ...emptyDependent(d.relation), ...d, plan: keepPlan(d.plan) })),
  );
  const [consent, setConsent] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: preview } = useChainPreview('insurance', null);
  const blocked = !request ? summary.forms.insurance?.blocked : null;
  const name = currentUser ? `${currentUser.firstName} ${currentUser.lastName}` : '';
  const shebaWarning = plainDigits(sheba).replace(/^IR/i, '').length >= 24 && !isValidSheba(sheba);

  const setDependent = (i: number, next: Partial<InsuranceDependent>) => setDependents(dependents.map((d, j) => (j === i ? { ...d, ...next } : d)));
  const hasParent = (r: InsuranceRelation) => (r === 'پدر' || r === 'مادر') && dependents.some((d) => d.relation === r);

  const send = async () => {
    const wrong = showFieldErrors({
      ...personProblems(`${id}-m`, main),
      [`${id}-sheba`]: !isValidSheba(sheba) && (sheba.trim() ? 'این شمارهٔ شبا درست نیست.' : 'شمارهٔ شبا را بنویسید.'),
      ...Object.assign({}, ...dependents.map((d, i) => ({ [`${id}-d${i}-name`]: !d.name.trim() && 'نام و نام خانوادگی را بنویسید.', ...personProblems(`${id}-d${i}`, d) }))),
      [`${id}-consent`]: !consent && 'متن وکالت کسر حق بیمه را بپذیرید.',
    });
    if (wrong) return;
    const trimPerson = (p: InsuredPerson) => ({ ...p, fatherName: p.fatherName.trim(), issuePlace: p.issuePlace.trim(), plan: p.plan.trim() });
    const body = {
      form: 'insurance',
      ...trimPerson(main),
      accountNumber: accountNumber.trim(),
      sheba: normalizeSheba(sheba),
      dependents: dependents.map((d) => ({ ...trimPerson(d), name: d.name.trim(), relation: d.relation })),
      consent: true,
    };
    setBusy(true);
    try {
      const saved = request
        ? await api.put<HrRequestView>(`/api/hr/requests/${request.id}`, { ...body, comment: comment.trim() })
        : await api.post<HrRequestView>('/api/hr/requests', body);
      toast.success(request ? 'فرم اصلاح شد و دوباره رفت.' : `فرم بیمهٔ تکمیلی با شمارهٔ ${toPersianDigits(saved.number)} فرستاده شد.`);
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
      icon={<ShieldPlus className="w-5 h-5" />}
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
        {!request && previous && (
          <p className="p-3 rounded-xl bg-sky-50 text-sky-900 text-xs font-bold">فرم از روی فرم قبلی شما پر شد. اگر چیزی عوض شده، همین‌جا اصلاح کنید.</p>
        )}

        <section className="space-y-3">
          <div>
            <h4 className="text-sm font-black text-ink">بیمه‌شدهٔ اصلی</h4>
            <p className="text-xs text-muted">{info.hint}</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 rounded-2xl bg-surface text-xs">
            <div>
              <span className="block text-muted">نام و نام خانوادگی</span>
              <b className="text-ink">{name}</b>
            </div>
            <div>
              <span className="block text-muted">کد پرسنلی</span>
              <b className="text-ink">{currentUser?.employeeCode ? toPersianDigits(currentUser.employeeCode) : '—'}</b>
            </div>
            <div>
              <span className="block text-muted">واحد</span>
              <b className="text-ink">{currentUser?.department || '—'}</b>
            </div>
          </div>
          <PersonFields prefix={`${id}-m`} value={main} plans={plans} onChange={(next) => setMain({ ...main, ...next })} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-acc`} className={labelClass}>
                شمارهٔ حساب
              </label>
              <input id={`${id}-acc`} inputMode="numeric" dir="ltr" value={accountNumber} maxLength={30} onChange={(e) => setAccountNumber(e.target.value)} className={`${inputClass} text-left tabular-nums`} />
            </div>
            <div>
              <label htmlFor={`${id}-sheba`} className={labelClass}>
                شمارهٔ شبا
              </label>
              <input
                id={`${id}-sheba`}
                dir="ltr"
                value={sheba}
                maxLength={34}
                placeholder="IR…"
                onChange={(e) => setSheba(e.target.value)}
                className={`${inputClass} text-left tabular-nums`}
                aria-invalid={shebaWarning}
              />
              <Warn show={shebaWarning}>این شمارهٔ شبا درست نیست.</Warn>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <div>
            <h4 className="text-sm font-black text-ink">افراد تحت تکفل</h4>
            <p className="text-xs text-muted">همسر، فرزندان، پدر و مادر؛ حداکثر {toPersianDigits(INSURANCE_DEPENDENTS_MAX)} نفر. اگر فقط خودتان را بیمه می‌کنید، خالی بگذارید.</p>
          </div>
          {dependents.length > 0 && (
            <ul className="space-y-3">
              {dependents.map((d, i) => (
                <li key={i} className="p-3 rounded-2xl border border-line space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor={`${id}-d${i}-name`} className={labelClass}>
                        نام و نام خانوادگی
                      </label>
                      <input id={`${id}-d${i}-name`} value={d.name} maxLength={INSURANCE_TEXT_MAX} onChange={(e) => setDependent(i, { name: e.target.value })} className={inputClass} />
                    </div>
                    <div>
                      <label htmlFor={`${id}-d${i}-rel`} className={labelClass}>
                        نسبت با شما
                      </label>
                      <select id={`${id}-d${i}-rel`} value={d.relation} onChange={(e) => setDependent(i, { relation: e.target.value as InsuranceRelation })} className={inputClass}>
                        {INSURANCE_RELATIONS.map((r) => (
                          <option key={r} value={r} disabled={r !== d.relation && hasParent(r)}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <PersonFields prefix={`${id}-d${i}`} value={d} plans={plans} onChange={(next) => setDependent(i, next)} />
                  <button type="button" onClick={() => setDependents(dependents.filter((_, j) => j !== i))} className="flex items-center gap-1 text-xs font-bold text-danger-800 hover:underline">
                    <Trash2 className="w-3.5 h-3.5" /> حذف {d.name.trim() || 'این فرد'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {dependents.length < INSURANCE_DEPENDENTS_MAX && (
            <div className="flex flex-wrap gap-2">
              {INSURANCE_RELATIONS.filter((r) => !hasParent(r)).map((r) => (
                <button key={r} type="button" onClick={() => setDependents([...dependents, emptyDependent(r)])} className={secondaryButtonClass}>
                  <Plus className="w-3.5 h-3.5" /> {r}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h4 className="text-sm font-black text-ink">وکالت کسر حق بیمه</h4>
          <p className="p-3 rounded-2xl bg-surface text-xs leading-relaxed text-ink-soft">{insuranceConsent(name)}</p>
          <label className="flex items-start gap-2 text-sm font-bold cursor-pointer">
            <input id={`${id}-consent`} type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="accent-red-700 w-4 h-4 mt-0.5" />
            متن بالا را خواندم و می‌پذیرم.
          </label>
        </section>

        {request && (
          <div>
            <label htmlFor={`${id}-comment`} className={labelClass}>
              چه چیزی را اصلاح کردید؟ (اختیاری)
            </label>
            <textarea id={`${id}-comment`} rows={2} value={comment} maxLength={COMMENT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
          </div>
        )}

        <section className="space-y-2">
          <h4 className="text-sm font-black text-ink">مسیر</h4>
          <ChainPreviewList preview={preview} hasMoney={false} form="insurance" />
          <p className="text-xs text-muted">منابع انسانی فرم را بررسی و برای شرکت بیمه ثبت می‌کند؛ هر مرحله را در «درخواست‌های من» می‌بینید.</p>
        </section>
      </div>
    </Modal>
  );
};

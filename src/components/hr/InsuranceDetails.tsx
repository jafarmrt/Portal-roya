import React from 'react';
import { toPersianDigits } from '../../lib/jalali';
import type { InsuranceData } from '../../../shared/hrInsurance';
import type { HrRequestDetail } from './hrStore';

const Field: React.FC<{ label: string; children: React.ReactNode; ltr?: boolean }> = ({ label, children, ltr }) => (
  <div>
    <dt className="text-xs font-bold text-muted">{label}</dt>
    <dd className="text-sm text-ink" dir={ltr ? 'ltr' : undefined} style={ltr ? { textAlign: 'right' } : undefined}>
      {children || <span className="text-faint">—</span>}
    </dd>
  </div>
);

/** F-HR-032 as sent: the colleague's identity and account, and the people they support. */
export const InsuranceDetails: React.FC<{ detail: HrRequestDetail }> = ({ detail }) => {
  const d = detail.data as unknown as InsuranceData;
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Field label="بیمه‌شدهٔ اصلی">
          {detail.subject.name}
          {detail.subject.code && <span className="text-muted"> · کد {toPersianDigits(detail.subject.code)}</span>}
        </Field>
        <Field label="نام پدر">{d.fatherName}</Field>
        <Field label="کد ملی" ltr>
          {toPersianDigits(d.nationalId)}
        </Field>
        <Field label="شمارهٔ شناسنامه / محل صدور">
          {toPersianDigits(d.idNumber)} / {d.issuePlace}
        </Field>
        <Field label="تاریخ تولد">{toPersianDigits(d.birthDate)}</Field>
        <Field label="طرح انتخابی">{d.plan}</Field>
        <Field label="شمارهٔ حساب" ltr>
          {toPersianDigits(d.accountNumber)}
        </Field>
        <Field label="شمارهٔ شبا" ltr>
          {d.sheba}
        </Field>
      </dl>
      {d.dependents.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <caption className="text-right text-sm font-black text-ink pb-2">افراد تحت تکفل</caption>
            <thead>
              <tr className="text-right text-muted border-b border-line">
                <th className="py-1.5 font-bold">نام</th>
                <th className="py-1.5 font-bold">نسبت</th>
                <th className="py-1.5 font-bold">نام پدر</th>
                <th className="py-1.5 font-bold">کد ملی</th>
                <th className="py-1.5 font-bold">ش. شناسنامه / صدور</th>
                <th className="py-1.5 font-bold">تولد</th>
                <th className="py-1.5 font-bold">طرح</th>
              </tr>
            </thead>
            <tbody>
              {d.dependents.map((p, i) => (
                <tr key={i} className="border-b border-line last:border-0">
                  <td className="py-1.5 font-bold">{p.name}</td>
                  <td className="py-1.5">{p.relation}</td>
                  <td className="py-1.5">{p.fatherName}</td>
                  <td className="py-1.5 tabular-nums">{toPersianDigits(p.nationalId)}</td>
                  <td className="py-1.5">
                    {toPersianDigits(p.idNumber)} / {p.issuePlace}
                  </td>
                  <td className="py-1.5 tabular-nums">{toPersianDigits(p.birthDate)}</td>
                  <td className="py-1.5">{p.plan}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-muted">فرد تحت تکفلی ثبت نشده است.</p>
      )}
    </div>
  );
};

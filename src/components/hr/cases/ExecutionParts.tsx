import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, GraduationCap, UserX } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import type { CaseRow } from '../../../../shared/hrCases';
import { secondaryButtonClass } from '../../common/Modal';
import { DeactivateModal } from '../../colleagues/OpenWorkPanel';
import { courseLink } from '../../training/courseFromRequest';
import { hrChanged } from '../hrStore';
import type { CaseDetail } from './caseStore';

// What «اجرا» offers whoever carries an approved form out, beside its own «انجام شد».

type Execution = NonNullable<CaseDetail['execution']>;

const Done: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="flex items-center gap-2 text-sm font-bold text-emerald-800">
    <CheckCircle2 className="w-4 h-4 shrink-0" /> {children}
  </p>
);

const FromTo: React.FC<{ label: string; from: string; to: string }> = ({ label, from, to }) => (
  <div>
    <dt className="text-xs font-bold text-muted">{label}</dt>
    <dd className="flex flex-wrap items-center gap-1.5 text-sm text-ink">
      {from === to ? (
        <span>{to} (بدون تغییر)</span>
      ) : (
        <>
          <span className="text-ink-soft">{from || 'ثبت نشده'}</span>
          <ArrowLeft className="w-4 h-4 text-muted" aria-label="به" />
          <b>{to}</b>
        </>
      )}
    </dd>
  </div>
);

/** A transfer: the unit and job title as they are and as they will be, before the button that changes them. */
export const TransferNote: React.FC<{ detail: CaseDetail; execution: Execution; done: boolean }> = ({ detail, execution, done }) => {
  const { subject, move } = execution;
  if (!subject) return <p className="text-xs text-amber-900">پروندهٔ این همکار دیگر در پرتال نیست.</p>;
  if (!move) return <p className="text-xs text-amber-900">واحد مقصد «{String(detail.data.toDepartment ?? '')}» دیگر در فهرست واحدها نیست؛ واحد همکار را در «مدیریت کارکنان» عوض کنید.</p>;
  if (done) return <Done>واحد و سمت همکار در پرتال همین حالا {move.department}، {move.position} است.</Done>;
  return (
    <div className="space-y-2 p-3 rounded-xl border border-line bg-white">
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FromTo label="واحد" from={subject.department} to={move.department} />
        <FromTo label="سمت" from={subject.position} to={move.position} />
      </dl>
      <p className="text-xs text-muted">تا دکمهٔ زیر را نزنید چیزی عوض نمی‌شود. مدیر مستقیم همکار عوض نمی‌شود؛ اگر لازم است، در پروندهٔ او تعیین کنید.</p>
    </div>
  );
};

/** A unit's training: each item opens the new course form with what the request says. */
export const NewCourses: React.FC<{ detail: CaseDetail }> = ({ detail }) => {
  const { can, setActiveTab } = usePortal();
  const rows = Array.isArray(detail.data.items) ? (detail.data.items as CaseRow[]) : [];
  if (rows.length === 0) return null;
  if (!can('trainings.manage')) return <p className="text-xs text-muted">ساختن دوره در پرتال دسترسی «مدیریت دوره‌های آموزشی» می‌خواهد.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((row, i) => (
        <li key={i} className="flex flex-wrap items-center gap-2 p-3 rounded-xl border border-line bg-white">
          <span className="flex-1 min-w-0 text-sm font-bold text-ink">{String(row.title ?? '')}</span>
          <button type="button" onClick={() => setActiveTab('training', courseLink(detail.id, i))} className={secondaryButtonClass}>
            <GraduationCap className="w-4 h-4" /> ساختن دوره
          </button>
        </li>
      ))}
    </ul>
  );
};

/** A clearance: the colleague's account is closed and a successor named in the window staff management has for it. */
export const CloseAccount: React.FC<{ execution: Execution; name: string }> = ({ execution, name }) => {
  const { can, employees, updateUserProfile } = usePortal();
  const [open, setOpen] = useState(false);
  const { subject } = execution;
  if (!subject) return null;
  if (!subject.active) return <Done>حساب {name} بسته است.</Done>;
  const user = employees.find((e) => e.id === subject.id);
  if (!can('users.manage') || !user) return <p className="text-xs text-amber-900">{name} هنوز در پرتال فعال است. بستن حساب دسترسی «مدیریت کارکنان» می‌خواهد؛ از کسی که این دسترسی را دارد بخواهید و بعد اینجا ثبت کنید.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl border border-line bg-white">
      <span className="flex-1 min-w-0 text-sm text-ink">{name} هنوز در پرتال فعال است.</span>
      <button type="button" onClick={() => setOpen(true)} className={secondaryButtonClass}>
        <UserX className="w-4 h-4" /> بستن حساب و تعیین جانشین
      </button>
      {open && (
        <DeactivateModal
          user={user}
          onClose={() => setOpen(false)}
          onConfirm={async (handoverTo) => {
            await updateUserProfile(user.id, { isActive: false, handoverTo });
            hrChanged();
          }}
        />
      )}
    </div>
  );
};

import React, { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowRight, CheckCircle2, Circle, CircleDashed, DoorClosed, DoorOpen, FilePlus2, FileText, RotateCcw } from 'lucide-react';
import { LEAVING_NOTE_MAX, LEAVING_STEPS, type LeavingCase, type LeavingDetail, type LeavingFile, leavingLeft, leavingState, type LeavingStep } from '../../../../shared/leaving';
import { usePortal } from '../../../context/PortalContext';
import { api, errorMessage } from '../../../lib/api';
import { formatDateTime, toPersianDigits } from '../../../lib/jalali';
import { inputClass, labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { PageHeader } from '../../common/PageHeader';
import { EmptyState } from '../../common/Placeholder';
import { LeftOpenWork } from '../../colleagues/OpenWorkPanel';
import { CaseFormModal } from '../cases/CaseFormModal';
import { CaseModal } from '../cases/CaseModal';
import type { CaseView, StartableForm } from '../cases/caseStore';
import type { CaseFormDef } from '../../../../shared/hrCases';
import { CloseAccount } from '../cases/ExecutionParts';
import { useManagerCases } from '../cases/ManagerForms';
import { hrChanged, useHrLive } from '../hrStore';

const fa = (n: number | string) => toPersianDigits(n);

function caseLine(c: LeavingCase | null, none = 'هنوز فرستاده نشده است') {
  if (!c) return none;
  if (c.state === 'done') return `تمام شد · شمارهٔ ${fa(c.number)}`;
  if (c.returned) return 'برای اصلاح به فرستنده برگشته است';
  const days = c.daysWaiting > 0 ? ` · ${fa(c.daysWaiting)} روز` : '';
  return `${c.step}${c.waitingOn.length > 0 ? ` · منتظر ${c.waitingOn.join('، ')}` : ''}${days}`;
}

function rahkaranLine(f: LeavingFile) {
  if (f.rahkaran === 'unlinked') return 'به راهکاران وصل نیست؛ وضعیتش آنجا معلوم نیست';
  if (!f.rahkaran) return 'هنوز در فهرست راهکاران است';
  const { outlook, daysLeft, deactivatedAt } = f.rahkaran;
  if (outlook === 'leaving') return `دیگر در فهرست راهکاران نیست · حساب پرتال ${daysLeft ? `${fa(daysLeft)} روز دیگر` : 'در همگام‌سازی بعدی'} خودکار بسته می‌شود`;
  return `دیگر در فهرست راهکاران نیست${outlook === 'deactivated' && deactivatedAt ? ` · حساب ${formatDateTime(deactivatedAt)} خودکار بسته شد` : ''}`;
}

const lineOf = (f: LeavingFile, step: LeavingStep) =>
  step === 'clearance' ? caseLine(f.clearance) : step === 'handover' ? caseLine(f.handover) : step === 'account' ? (f.active ? 'هنوز فعال است' : 'بسته است') : rahkaranLine(f);

const StateIcon: React.FC<{ f: LeavingFile; step: LeavingStep; className?: string }> = ({ f, step, className = 'w-4 h-4' }) => {
  const state = leavingState(f, step);
  if (state === 'done') return <CheckCircle2 className={`${className} shrink-0 text-emerald-700`} aria-label="انجام شد" />;
  if (state === 'going') return <CircleDashed className={`${className} shrink-0 text-amber-600`} aria-label="در جریان" />;
  return <Circle className={`${className} shrink-0 text-faint`} aria-label="مانده" />;
};

const who = (f: LeavingFile) => [f.position, f.department, f.lastDay && `آخرین روز کار ${fa(f.lastDay)}`].filter(Boolean).join(' · ');

const FileRow: React.FC<{ f: LeavingFile; onOpen: () => void }> = ({ f, onOpen }) => (
  <li className="rounded-2xl border border-line bg-white hover:border-red-300 transition-colors">
    <button type="button" onClick={onOpen} className="w-full p-4 text-right space-y-3">
      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm font-black text-ink">{f.name}</span>
        <span className="text-xs text-muted">{who(f)}</span>
        {!f.closed && leavingLeft(f).length === 0 && <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-xs font-bold">آمادهٔ بستن</span>}
      </span>
      {f.closed ? (
        <span className="block text-xs text-muted">
          {f.closed.by} در {formatDateTime(f.closed.at)} بست{f.closed.note && `: «${f.closed.note}»`}
        </span>
      ) : (
        <span className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-x-4 gap-y-2">
          {LEAVING_STEPS.map((s) => (
            <span key={s.key} className="flex items-start gap-2 text-xs">
              <StateIcon f={f} step={s.key} />
              <span className="min-w-0">
                <b className="block text-ink">{s.label}</b>
                <span className="text-muted">{lineOf(f, s.key)}</span>
              </span>
            </span>
          ))}
        </span>
      )}
    </button>
  </li>
);

const Part: React.FC<{ f: LeavingFile; step: LeavingStep; children?: React.ReactNode }> = ({ f, step, children }) => {
  const label = LEAVING_STEPS.find((s) => s.key === step)!.label;
  return (
    <section aria-label={label} className="p-4 sm:p-5 rounded-2xl border border-line bg-white space-y-3">
      <div className="flex items-start gap-3">
        <StateIcon f={f} step={step} className="w-5 h-5 mt-0.5" />
        <div className="min-w-0">
          <h2 className="text-sm font-black text-ink">{label}</h2>
          <p className="text-sm text-ink-soft">{lineOf(f, step)}</p>
        </div>
      </div>
      {children}
    </section>
  );
};

const CloseFile: React.FC<{ f: LeavingDetail; onClose: () => void }> = ({ f, onClose }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const open = f.open.roles + f.open.work;
  const left = [...leavingLeft(f).filter((s) => s.key !== 'rahkaran').map((s) => s.label), ...(open > 0 ? ['سپردن کارهای باز به جانشین'] : [])];
  const close = async () => {
    setBusy(true);
    try {
      await api.post(`/api/hr/leaving/${encodeURIComponent(f.id)}/close`, { note });
      toast.success('پروندهٔ خروج بسته شد.');
      hrChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal
      title="بستن پروندهٔ خروج"
      subtitle={f.name}
      icon={<DoorClosed className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" onClick={close} disabled={busy || (left.length > 0 && !note.trim())} className={primaryButtonClass}>
            بستن پرونده
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-ink-soft">
          {left.length > 0 ? `هنوز مانده است: ${left.join('، ')}. اگر لازم نیست، بنویسید چرا.` : 'همهٔ کارهای خروج انجام شده است.'} پرونده به «بسته‌شده» می‌رود و دوباره باز هم می‌شود.
        </p>
        <div>
          <label htmlFor="leaving-note" className={labelClass}>
            توضیح {left.length > 0 ? <span className="text-danger-700">*</span> : '(اختیاری)'}
          </label>
          <textarea id="leaving-note" rows={3} value={note} maxLength={LEAVING_NOTE_MAX} onChange={(e) => setNote(e.target.value)} className={inputClass} />
        </div>
      </div>
    </Modal>
  );
};

/** One colleague's file: each part with the button for what is left of it. */
const LeavingView: React.FC<{ id: string }> = ({ id }) => {
  const { setActiveTab, employees, can } = usePortal();
  const load = useCallback(() => api.get<LeavingDetail>(`/api/hr/leaving/${encodeURIComponent(id)}`), [id]);
  const { data: f, error } = useHrLive(true, load, id);
  const { summary } = useManagerCases(true);
  const [form, setForm] = useState<{ def: CaseFormDef | StartableForm; existing?: CaseView } | null>(null);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const back = (
    <button type="button" onClick={() => setActiveTab('hr', 'leaving')} className={secondaryButtonClass}>
      <ArrowRight className="w-4 h-4" /> همهٔ پرونده‌ها
    </button>
  );
  if (!f) {
    return (
      <div className="space-y-5">
        <PageHeader icon={<DoorOpen />} title="پروندهٔ خروج">{back}</PageHeader>
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'این پرونده پیدا نشد. شاید فرم تسویه‌حسابش لغو شده باشد.' : 'در حال دریافت…'}
        </p>
      </div>
    );
  }
  const user = employees.find((e) => e.id === f.id);
  const openWork = [f.open.roles > 0 && `${fa(f.open.roles)} نقش`, f.open.work > 0 && `${fa(f.open.work)} کار باز`].filter(Boolean).join(' و ');
  const casePart = (step: 'clearance' | 'handover', formId: string, startLabel: string) => {
    const c = f[step];
    const def = summary?.forms.find((d) => d.id === formId);
    if (c) {
      return (
        f.can.read && (
          <button type="button" onClick={() => setCaseId(c.id)} className={secondaryButtonClass}>
            <FileText className="w-4 h-4" /> دیدن فرم
          </button>
        )
      );
    }
    if (!f.can.start || !def) return null;
    return (
      <button type="button" onClick={() => setForm({ def })} className={secondaryButtonClass}>
        <FilePlus2 className="w-4 h-4" /> {startLabel}
      </button>
    );
  };
  const reopen = async () => {
    try {
      await api.post(`/api/hr/leaving/${encodeURIComponent(f.id)}/reopen`, {});
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  return (
    <div className="space-y-5">
      <PageHeader icon={<DoorOpen />} title={`پروندهٔ خروج ${f.name}`} description={who(f)}>
        {back}
        {f.can.close && (
          <button type="button" onClick={() => setClosing(true)} className={leavingLeft(f).length === 0 ? primaryButtonClass : secondaryButtonClass}>
            <DoorClosed className="w-4 h-4" /> بستن پرونده
          </button>
        )}
      </PageHeader>
      {f.closed && (
        <div className="flex flex-wrap items-center gap-3 p-4 rounded-2xl bg-surface text-sm text-ink">
          <span className="flex-1 min-w-0">
            {f.closed.by} این پرونده را در {formatDateTime(f.closed.at)} بست{f.closed.note && `: «${f.closed.note}»`}
          </span>
          {f.can.read && (
            <button type="button" onClick={reopen} className={secondaryButtonClass}>
              <RotateCcw className="w-4 h-4" /> باز کردن دوباره
            </button>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Part f={f} step="clearance">
          {casePart('clearance', 'exit', 'فرستادن تسویه‌حساب')}
        </Part>
        <Part f={f} step="handover">
          {f.active || f.handover ? (
            casePart('handover', 'handover', 'فرستادن تحویل کار')
          ) : (
            <p className="text-xs text-muted">حساب این همکار بسته است و نمی‌تواند تحویل کار را امضا کند. اگر کار تحویل شده، هنگام بستن پرونده بنویسید به چه کسی.</p>
          )}
        </Part>
        <Part f={f} step="account">
          {f.active ? (
            <>
              {openWork && <p className="text-xs text-muted">{openWork} به نام این همکار است و هنگام بستن حساب به جانشین سپرده می‌شود.</p>}
              <CloseAccount subject={{ id: f.id, active: true }} name={f.name} />
            </>
          ) : openWork ? (
            can('users.manage') && user ? (
              <LeftOpenWork user={user} />
            ) : (
              <p className="text-xs text-amber-900">هنوز {openWork} به نام این همکار مانده است. تعیین جانشین با کسی است که دسترسی «مدیریت کارکنان» دارد.</p>
            )
          ) : (
            <p className="text-xs text-muted">نقش یا کار بازی به نام این همکار نمانده است.</p>
          )}
        </Part>
        <Part f={f} step="rahkaran">
          {!f.rahkaran && <p className="text-xs text-muted">پرتال چیزی را در راهکاران عوض نمی‌کند. وقتی همکار آنجا از فهرست برداشته شود، اینجا خودش عوض می‌شود.</p>}
        </Part>
      </div>
      {caseId && (
        <CaseModal
          id={caseId}
          onClose={() => setCaseId(null)}
          onEdit={(detail) => {
            setCaseId(null);
            setForm({ def: detail.def, existing: detail });
          }}
        />
      )}
      {form && summary && (
        <CaseFormModal
          def={form.def}
          summary={summary}
          existing={form.existing}
          about={form.existing ? undefined : f}
          onClose={() => setForm(null)}
          onSaved={() => setForm(null)}
        />
      )}
      {closing && <CloseFile f={f} onClose={() => setClosing(false)} />}
    </div>
  );
};

/** Everyone who is leaving: whose clearance was sent, or whom Rahkaran no longer lists. */
const LeavingList: React.FC = () => {
  const { setActiveTab } = usePortal();
  const { data, error } = useHrLive(true, () => api.get<{ files: LeavingFile[] }>('/api/hr/leaving'));
  const { summary } = useManagerCases(true);
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const [starting, setStarting] = useState(false);
  const exit = summary?.forms.find((d) => d.id === 'exit');
  const all = data?.files ?? [];
  const open = all.filter((f) => !f.closed).sort((a, b) => (a.lastDay ?? '').localeCompare(b.lastDay ?? '') || a.name.localeCompare(b.name, 'fa'));
  const closed = all.filter((f) => f.closed).sort((a, b) => b.closed!.at.localeCompare(a.closed!.at));
  const shown = tab === 'open' ? open : closed;
  return (
    <div className="space-y-5">
      <PageHeader icon={<DoorOpen />} title="خروج همکاران" description="هر همکاری که تسویه‌حسابش فرستاده شده یا دیگر در فهرست راهکاران نیست، با همهٔ کارهای خروجش.">
        <button type="button" onClick={() => setActiveTab('hr')} className={secondaryButtonClass}>
          <ArrowRight className="w-4 h-4" /> اداری و منابع انسانی
        </button>
        {exit && (
          <button type="button" onClick={() => setStarting(true)} className={primaryButtonClass}>
            <FilePlus2 className="w-4 h-4" /> تسویه‌حساب تازه
          </button>
        )}
      </PageHeader>
      <div className="flex gap-2" role="tablist" aria-label="پرونده‌های خروج">
        {([['open', 'باز', open.length], ['closed', 'بسته‌شده', closed.length]] as const).map(([key, label, n]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-xl border text-sm font-bold ${tab === key ? 'border-red-600 bg-red-50 text-red-800' : 'border-line bg-white text-ink-soft hover:bg-surface'}`}
          >
            {label} ({fa(n)})
          </button>
        ))}
      </div>
      {!data ? (
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'فهرست دریافت نشد.' : 'در حال دریافت…'}
        </p>
      ) : shown.length === 0 ? (
        <EmptyState icon={<DoorOpen />} title={tab === 'open' ? 'پروندهٔ خروج بازی نیست.' : 'هنوز پرونده‌ای بسته نشده است.'} />
      ) : (
        <ul className="space-y-3">
          {shown.map((f) => (
            <FileRow key={f.id} f={f} onOpen={() => setActiveTab('hr', `leaving-${f.id}`)} />
          ))}
        </ul>
      )}
      {starting && exit && summary && <CaseFormModal def={exit} summary={summary} onClose={() => setStarting(false)} onSaved={() => setStarting(false)} />}
    </div>
  );
};

/** «پروندهٔ خروج» (shared/leaving.ts). */
export const LeavingPage: React.FC<{ openId: string | null }> = ({ openId }) => (openId ? <LeavingView id={openId} /> : <LeavingList />);

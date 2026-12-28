import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowRight, Eye, FileText, GitCommitHorizontal, History, ListChecks, Monitor, Play, Save, Send, Smartphone, Trash2, UserCog, UserSearch, Users } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { inputClass, Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { api, errorMessage } from '../../../lib/api';
import { toPersianDigits } from '../../../lib/jalali';
import { addUnsavedCheck } from '../../../lib/unsavedWork';
import { isCodedForm } from '../../../../shared/codedForms';
import { type CaseFormDef, type CaseStarters, type CaseTold, type CaseValues, formFields, startersOf } from '../../../../shared/hrCases';
import { REMIND_AFTER_WORKDAYS } from '../../../../shared/hrServices';
import { type FormRole, formProblems, isBuiltIn, REMIND_MAX } from '../../../../shared/processForms';
import { pathRoles } from '../../../../shared/orgPaths';
import { CaseFieldsEditor } from '../cases/CaseFields';
import { hrChanged } from '../hrStore';
import { Check, Labeled, Problems } from './bits';
import { FieldsEditor } from './FieldsEditor';
import type { FormDetail } from './formsStore';
import { PathEditor } from './PathEditor';
import { RolesModal } from './RolesModal';
import { TrialPanel } from './TrialPanel';

type BuilderTab = 'fields' | 'path' | 'about';

const Pill: React.FC<{ tone: 'amber' | 'emerald' | 'violet' | 'plain'; children: React.ReactNode }> = ({ tone, children }) => (
  <span
    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
      { amber: 'bg-amber-100 text-amber-900', emerald: 'bg-emerald-100 text-emerald-900', violet: 'bg-violet-100 text-violet-800', plain: 'bg-surface-strong text-muted' }[tone]
    }`}
  >
    {children}
  </span>
);

/** Which versions exist and who is on them, in a few words. */
export const FormState: React.FC<{ form: Pick<FormDetail, 'state' | 'published' | 'pilot' | 'draft'> }> = ({ form: f }) => (
  <span className="flex flex-wrap gap-1.5">
    {f.draft && <Pill tone="amber">پیش‌نویس نسخهٔ {toPersianDigits(f.draft)}</Pill>}
    {f.pilot && f.state === 'on' && <Pill tone="violet">نسخهٔ {toPersianDigits(f.pilot)} برای گروه آزمایشی</Pill>}
    {f.published && f.state === 'on' && <Pill tone="emerald">نسخهٔ {toPersianDigits(f.published)} روشن است</Pill>}
    {(f.published || f.pilot) && f.state === 'off' && <Pill tone="plain">خاموش</Pill>}
  </span>
);

const Card: React.FC<{ title: string; note?: string; icon?: React.ReactNode; children: React.ReactNode; className?: string; aside?: React.ReactNode }> = ({ title, note, icon, children, className = '', aside }) => (
  <section aria-label={title} className={`p-4 sm:p-5 rounded-3xl border border-line bg-white space-y-4 ${className}`}>
    <div className="flex flex-wrap items-center gap-2">
      {icon}
      <h2 className="text-base font-black text-ink">{title}</h2>
      {note && <span className="text-xs text-muted">{note}</span>}
      <span className="flex-1" />
      {aside}
    </div>
    {children}
  </section>
);

/** The form as a colleague would see it, as it is being built. */
const LivePreview: React.FC<{ def: CaseFormDef }> = ({ def }) => {
  const id = useId();
  const { appSettings } = usePortal();
  const [values, setValues] = useState<CaseValues>({});
  const [phone, setPhone] = useState(false);
  const sizeButton = (on: boolean, label: string, icon: React.ReactNode, pick: () => void) => (
    <button type="button" aria-label={label} aria-pressed={on} onClick={pick} className={`p-2 rounded-xl border ${on ? 'border-red-600 text-red-800 bg-white' : 'border-line-strong text-muted bg-white'}`}>
      {icon}
    </button>
  );
  return (
    <Card
      title="همکار این را می‌بیند"
      icon={<Eye className="w-4 h-4 text-muted" />}
      className="!bg-surface"
      aside={
        <span className="hidden sm:flex gap-1.5">
          {sizeButton(!phone, 'نمای رایانه', <Monitor className="w-4 h-4" />, () => setPhone(false))}
          {sizeButton(phone, 'نمای گوشی', <Smartphone className="w-4 h-4" />, () => setPhone(true))}
        </span>
      }
    >
      <div className={`mx-auto p-4 rounded-2xl border border-line bg-white space-y-4 ${phone ? 'max-w-80' : ''}`}>
        <div>
          <h3 className="text-sm font-black text-ink">{def.label || 'فرم بی‌نام'}</h3>
          {def.hint && <p className="mt-1 text-xs text-ink-soft">{def.hint}</p>}
        </div>
        {def.subject === 'colleague' && <p className="p-2.5 rounded-xl border border-line-strong text-sm text-faint">انتخاب {def.subjectLabel ?? 'همکار'}…</p>}
        <CaseFieldsEditor idPrefix={id} groups={def.fields} values={values} onChange={setValues} options={{ departments: () => appSettings?.departments ?? [], preview: true }} />
        <p className="p-3 rounded-xl bg-surface text-xs text-ink-soft">
          <b className="text-ink">مسیر این فرم:</b> {def.steps.map((s) => s.signer || s.label || 'بی‌نام').join('، سپس ') || 'هنوز مرحله‌ای ندارد'}
        </p>
      </div>
    </Card>
  );
};

/** What the form is called, who sends it, and what its end means. */
const AboutTab: React.FC<{ def: CaseFormDef; set: (part: Partial<CaseFormDef>) => void; wrong: (at: string) => string[] }> = ({ def, set, wrong }) => {
  const id = useId();
  const { appSettings } = usePortal();
  const starters = startersOf(def);
  const choose = (next: CaseStarters) => set({ starters: next, ...(next.who !== 'managers' && !isBuiltIn(def.id) ? { subject: 'none' as const } : {}) });
  const input = (key: 'label' | 'title' | 'code' | 'revision' | 'hint' | 'doneText', label: string, max: number, hint?: string) => (
    <Labeled label={label} htmlFor={`${id}-${key}`} hint={hint} className={key === 'hint' || key === 'doneText' ? 'sm:col-span-2' : undefined}>
      <input id={`${id}-${key}`} value={def[key]} maxLength={max} onChange={(e) => set({ [key]: e.target.value })} className={inputClass} />
    </Labeled>
  );
  if (isCodedForm(def.id))
    return (
      <Card title="مشخصات فرم" icon={<FileText className="w-4 h-4 text-muted" />} className="max-w-2xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {input('code', 'شمارهٔ سند', 40)}
          {input('revision', 'شمارهٔ بازنگری', 10)}
        </div>
      </Card>
    );
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
      <Card title="چه کسی می‌فرستد؟" icon={<Users className="w-4 h-4 text-muted" />}>
        <div role="radiogroup" aria-label="چه کسی می‌فرستد؟" className="space-y-2">
          {(
            [
              ['everyone', 'همهٔ همکاران', 'واحد درخواست، واحد خود فرستنده است.'],
              ['managers', 'مدیران و منابع انسانی', 'هر مدیر برای واحد خودش، و منابع انسانی برای همه.'],
              ['units', 'فقط چند واحد', 'همکاران واحدهایی که انتخاب می‌کنید.'],
            ] as const
          ).map(([who, title, note]) => (
            <label key={who} className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer ${starters.who === who ? 'border-red-600 bg-red-50/40' : 'border-line'}`}>
              <input type="radio" name={`${id}-who`} checked={starters.who === who} onChange={() => choose(who === 'units' ? { who, units: [] } : { who })} className="mt-0.5 accent-red-600" />
              <span>
                <span className="block text-sm font-bold text-ink">{title}</span>
                <span className="block text-xs text-muted">{note}</span>
              </span>
            </label>
          ))}
        </div>
        {starters.who === 'units' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(appSettings?.departments ?? []).map((d) => (
              <Check key={d} checked={starters.units.includes(d)} onChange={(v) => choose({ who: 'units', units: v ? [...starters.units, d] : starters.units.filter((x) => x !== d) })}>
                {d}
              </Check>
            ))}
          </div>
        )}
        {starters.who === 'managers' && !isBuiltIn(def.id) && (
          <div className="space-y-2">
            <Check checked={def.subject === 'colleague'} onChange={(v) => set({ subject: v ? 'colleague' : 'none', subjectSees: false })}>
              این فرم دربارهٔ یک همکار است که فرستنده انتخابش می‌کند
            </Check>
            {def.subject === 'colleague' && (
              <Check checked={def.subjectSees} onChange={(subjectSees) => set({ subjectSees })}>
                آن همکار هم درخواست را می‌بیند
              </Check>
            )}
          </div>
        )}
        {!isBuiltIn(def.id) && (
          <Check checked={Boolean(def.confidential)} onChange={(v) => set({ confidential: v || undefined })}>
            محرمانه: کارشناس اداری و منابع انسانی این فرم را نمی‌بیند (فقط مدیران آن و کسانی که در مسیرند)
          </Check>
        )}
        <Problems list={wrong('starters')} />
      </Card>
      <Card title="مشخصات فرم" icon={<FileText className="w-4 h-4 text-muted" />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {input('label', 'نام کوتاه', 100, 'روی کارت «درخواست تازه» و در فهرست‌ها')}
          {input('title', 'نام رسمی', 200, 'بالای برگهٔ چاپی')}
          {input('code', 'شمارهٔ سند (اختیاری)', 40)}
          {input('revision', 'شمارهٔ بازنگری', 10)}
          {input('hint', 'این فرم برای چیست؟', 600)}
          {input('doneText', 'بعد از تأیید نهایی چه پیامی برود؟', 500)}
          <Labeled label="چند دقیقه وقت می‌برد؟" htmlFor={`${id}-minutes`}>
            <input id={`${id}-minutes`} type="number" min={1} max={120} value={def.minutes} onChange={(e) => set({ minutes: Math.min(120, Math.max(1, Math.floor(Number(e.target.value) || 1))) })} className={inputClass} />
          </Labeled>
        </div>
      </Card>
    </div>
  );
};

const TOLD: [CaseTold, string][] = [
  ['hr', 'منابع انسانی'],
  ['finance', 'مدیر مالی'],
  ['payment', 'مسئول پرداخت'],
];

const PublishModal: React.FC<{ detail: FormDetail; problems: string[]; version: number; busy: boolean; onPublish: (to: 'pilot' | 'everyone') => void; onClose: () => void }> = ({ detail, problems, version, busy, onPublish, onClose }) => {
  const inPilot = version === detail.pilot;
  const [to, setTo] = useState<'pilot' | 'everyone'>(inPilot ? 'everyone' : 'pilot');
  return (
    <Modal
      title={`انتشار نسخهٔ ${toPersianDigits(version)}`}
      icon={<Send className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            {problems.length ? 'برمی‌گردم و کاملش می‌کنم' : 'انصراف'}
          </button>
          {problems.length === 0 && (
            <button type="button" onClick={() => onPublish(to)} disabled={busy} className={primaryButtonClass}>
              <Send className="w-4 h-4" /> منتشر شود
            </button>
          )}
        </>
      }
    >
      {problems.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm text-ink">پیش از انتشار این موارد باید کامل شود:</p>
          <Problems list={problems} />
        </div>
      ) : (
        <div className="space-y-4">
          <div role="radiogroup" aria-label="برای چه کسانی؟" className="space-y-2">
            {(
              [
                ['pilot', 'اول گروه آزمایشی', detail.published ? 'بقیه تا آن زمان با نسخهٔ قبلی کار می‌کنند. گروه آزمایشی در «تنظیمات»، «گروه آزمایشی» تعیین می‌شود.' : 'فقط ادمین و گروه آزمایشی آن را می‌بینند. گروه آزمایشی در تنظیمات پرتال تعیین می‌شود.'],
                ['everyone', 'همه', 'هر کسی که اجازهٔ فرستادن این فرم را دارد، از همین حالا.'],
              ] as const
            )
              .filter(([v]) => v === 'everyone' || !inPilot)
              .map(([v, title, note]) => (
                <label key={v} className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer ${to === v ? 'border-red-600 bg-red-50/40' : 'border-line'}`}>
                  <input type="radio" name="publish-to" checked={to === v} onChange={() => setTo(v)} className="mt-0.5 accent-red-600" />
                  <span>
                    <span className="block text-sm font-bold text-ink">{title}</span>
                    <span className="block text-xs text-muted">{note}</span>
                  </span>
                </label>
              ))}
          </div>
          <p className="flex items-start gap-2 p-3 rounded-2xl bg-amber-50 text-amber-900 text-xs font-bold">
            <History className="w-4 h-4 shrink-0" /> درخواست‌های در جریان با نسخهٔ خودشان تمام می‌شوند. نسخهٔ منتشرشده دیگر عوض نمی‌شود؛ تغییر بعدی نسخهٔ تازه می‌سازد.
          </p>
        </div>
      )}
    </Modal>
  );
};

const Builder: React.FC<{ detail: FormDetail; reload: () => void; onClose: () => void }> = ({ detail, reload, onClose }) => {
  const id = useId();
  const { appSettings, org } = usePortal();
  const [def, setDef] = useState(detail.def);
  const [saved, setSaved] = useState(detail.def);
  const [draft, setDraft] = useState({ version: detail.draft, at: detail.draftAt });
  const [roles, setRoles] = useState<FormRole[]>(detail.roles);
  // Every role of the organisation, and one just made here before the organisation has been read again.
  const stepRoles = useMemo(() => {
    const known = pathRoles(org.roles);
    return [...known, ...roles.filter((r) => !known.some((k) => k.id === r.id))];
  }, [org.roles, roles]);
  const coded = isCodedForm(detail.id);
  const [tab, setTab] = useState<BuilderTab>(coded ? 'path' : 'fields');
  const [dialog, setDialog] = useState<'trial' | 'publish' | 'roles' | 'leave' | 'discard' | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = useMemo(() => JSON.stringify(def) !== JSON.stringify(saved), [def, saved]);
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => addUnsavedCheck(() => dirtyRef.current), []);
  const set = (part: Partial<CaseFormDef>) => setDef((d) => ({ ...d, ...part }));
  const problems = useMemo(() => formProblems(def, { roles: stepRoles, departments: appSettings?.departments ?? [] }), [def, stepRoles, appSettings?.departments]);
  const wrong = (at: string) => problems.filter((p) => p.at === at).map((p) => p.error);

  /** Saves what is on the page as the draft; gives back its version, or null when it was refused. */
  const save = async () => {
    setBusy(true);
    try {
      const done = await api.put<{ version: number; draftAt: string }>(`/api/hr/forms/${encodeURIComponent(detail.id)}/draft`, { def, draftAt: draft.at });
      setDraft({ version: done.version, at: done.draftAt });
      setSaved(def);
      hrChanged();
      return done.version;
    } catch (err) {
      toast.error(errorMessage(err));
      return null;
    } finally {
      setBusy(false);
    }
  };
  const publish = async (to: 'pilot' | 'everyone') => {
    const version = dirty ? await save() : (draft.version ?? detail.pilot);
    if (!version) return;
    setBusy(true);
    try {
      await api.post(`/api/hr/forms/${encodeURIComponent(detail.id)}/publish`, { to, version });
      toast.success(to === 'pilot' ? 'برای گروه آزمایشی منتشر شد.' : 'برای همه منتشر شد.');
      hrChanged();
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };
  const discard = async () => {
    setBusy(true);
    try {
      const { removed } = await api.delete<{ removed: boolean }>(`/api/hr/forms/${encodeURIComponent(detail.id)}/draft`);
      toast.success(removed ? 'فرم حذف شد.' : 'پیش‌نویس کنار گذاشته شد.');
      hrChanged();
      if (removed) onClose();
      else reload();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };
  // What a publish would put out: the page as it is, or a version already with the pilot group.
  const publishable = dirty || draft.version ? (draft.version ?? (detail.versions.at(-1)?.version ?? 0) + 1) : detail.pilot;
  const tabs: { id: BuilderTab; label: string; icon: React.ReactNode; count?: string }[] = [
    ...(coded ? [] : [{ id: 'fields' as const, label: 'فرم', icon: <ListChecks className="w-4 h-4" />, count: `${toPersianDigits(formFields(def).length)} فیلد` }]),
    { id: 'path', label: 'مسیر تأیید', icon: <GitCommitHorizontal className="w-4 h-4" />, count: `${toPersianDigits(def.steps.length)} مرحله` },
    { id: 'about', label: coded ? 'شمارهٔ سند' : 'چه کسی می‌فرستد', icon: <Users className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-5">
      <button type="button" onClick={() => (dirty ? setDialog('leave') : onClose())} className="flex items-center gap-1.5 text-xs font-bold text-red-800 hover:underline">
        <ArrowRight className="w-4 h-4" /> همهٔ فرم‌ها
      </button>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-black text-ink">{def.label || 'فرم بی‌نام'}</h1>
            <FormState form={{ ...detail, draft: draft.version }} />
          </div>
          <p className="text-xs text-muted">
            {def.code && <bdi>{def.code}</bdi>}
            {def.code && ' · '}
            {dirty ? 'تغییرها هنوز ذخیره نشده است.' : detail.published ? `تا انتشار، همکاران همان نسخهٔ ${toPersianDigits(detail.published)} را می‌بینند.` : 'تا انتشار، کسی جز سازندگان فرم آن را نمی‌بیند.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {draft.version && (
            <button type="button" onClick={() => setDialog('discard')} disabled={busy} aria-label="دور انداختن پیش‌نویس" title="دور انداختن پیش‌نویس" className={`${secondaryButtonClass} !px-3`}>
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button type="button" onClick={() => setDialog('trial')} className={secondaryButtonClass}>
            <Play className="w-4 h-4" /> اجرای آزمایشی
          </button>
          <button
            type="button"
            disabled={busy || !dirty}
            onClick={async () => {
              if (await save()) toast.success('پیش‌نویس ذخیره شد.');
            }}
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            <Save className="w-4 h-4" /> ذخیرهٔ پیش‌نویس
          </button>
          <button type="button" disabled={busy || !publishable} onClick={() => setDialog('publish')} className={primaryButtonClass}>
            <Send className="w-4 h-4" /> انتشار…
          </button>
        </div>
      </div>

      {coded && (
        <p className="p-3 rounded-2xl bg-surface text-xs text-ink-soft">
          مسیر تأیید این فرم از اینجا عوض می‌شود. پرسش‌ها، محاسبه‌ها و کارهای بعد از تأیید آن در خود پرتال نوشته شده است و اینجا تغییر نمی‌کند.
        </p>
      )}
      {!coded && isBuiltIn(def.id) && (
        <p className="p-3 rounded-2xl bg-surface text-xs text-ink-soft">این یکی از فرم‌های اصلی پرتال است. فیلدها و مسیرش عوض می‌شود، اما چند قاعدهٔ آن (مثل واحد مقصد در جابه‌جایی یا جمع حقوق) به فیلدهای خودش وابسته است.</p>
      )}

      <div role="tablist" aria-label="بخش‌های فرم‌ساز" className="flex gap-1 border-b border-line overflow-x-auto overflow-y-hidden">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2.5 -mb-px border-b-[3px] text-sm font-bold whitespace-nowrap ${tab === t.id ? 'border-red-600 text-red-800' : 'border-transparent text-muted hover:text-ink'}`}
          >
            {t.icon} {t.label}
            {t.count && <span className="px-2 rounded-full bg-surface text-[11px] font-bold text-muted">{t.count}</span>}
          </button>
        ))}
      </div>

      {tab === 'fields' && (
        <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-5 items-start">
          <Card title="فیلدهای فرم" note="با کشیدن یا پیکان‌ها جابه‌جا کنید">
            <Problems list={wrong('form')} />
            <FieldsEditor groups={def.fields} onChange={(fields) => set({ fields })} problems={(key) => wrong(`field:${key}`)} />
          </Card>
          <LivePreview def={def} />
        </div>
      )}
      {tab === 'path' && (
        <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-5 items-start">
          <Card title="مسیر تأیید" note="هر مرحله را مثل یک جمله بخوانید">
            <PathEditor def={def} roles={stepRoles} problems={problems} onChange={set} />
          </Card>
          <div className="space-y-5">
            <Card title="این درخواست پیش چه کسانی می‌رود؟" icon={<UserSearch className="w-4 h-4 text-muted" />}>
              <TrialPanel def={def} />
            </Card>
            <Card title="برای همهٔ مرحله‌ها">
              <Labeled label="یادآوری بعد از چند روز کاری؟" htmlFor={`${id}-remind`} hint="صفر یعنی یادآوری نشود.">
                <input
                  id={`${id}-remind`}
                  type="number"
                  min={0}
                  max={REMIND_MAX}
                  value={def.remindAfter ?? REMIND_AFTER_WORKDAYS}
                  onChange={(e) => set({ remindAfter: Math.min(REMIND_MAX, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
                  className={inputClass}
                />
              </Labeled>
              <Check checked={def.substitutes !== false} onChange={(v) => set({ substitutes: v ? undefined : false })}>
                جانشین هم می‌تواند تأیید کند
              </Check>
              {!coded && (
                <fieldset className="space-y-2">
                  <legend className="text-xs font-bold text-ink-soft">بعد از پایان، جز فرستنده به چه کسی خبر برود؟</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2">
                    {TOLD.map(([who, label]) => (
                      <Check
                        key={who}
                        checked={Boolean(def.notifyDone?.includes(who))}
                        onChange={(v) => set({ notifyDone: TOLD.map(([w]) => w).filter((w) => (w === who ? v : def.notifyDone?.includes(w))) })}
                      >
                        {label}
                      </Check>
                    ))}
                  </div>
                </fieldset>
              )}
              <button type="button" onClick={() => setDialog('roles')} className={secondaryButtonClass}>
                <UserCog className="w-4 h-4" /> نقش‌های تازه…
              </button>
            </Card>
          </div>
        </div>
      )}
      {tab === 'about' && <AboutTab def={def} set={set} wrong={wrong} />}

      {dialog === 'trial' && (
        <Modal title="اجرای آزمایشی" subtitle={def.label} icon={<Play className="w-5 h-5" />} onClose={() => setDialog(null)}>
          <TrialPanel def={def} whole />
        </Modal>
      )}
      {dialog === 'roles' && <RolesModal roles={roles} onClose={() => setDialog(null)} onSaved={setRoles} />}
      {dialog === 'publish' && publishable && (
        <PublishModal detail={detail} version={publishable} problems={problems.map((p) => p.error)} busy={busy} onPublish={publish} onClose={() => setDialog(null)} />
      )}
      {dialog === 'leave' && (
        <Modal
          title="تغییرها ذخیره نشده است"
          onClose={() => setDialog(null)}
          size="sm"
          footer={
            <>
              <button type="button" onClick={onClose} className={secondaryButtonClass}>
                بدون ذخیره
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (await save()) onClose();
                }}
                className={primaryButtonClass}
              >
                <Save className="w-4 h-4" /> ذخیره و برگشت
              </button>
            </>
          }
        >
          <p className="text-sm text-ink">پیش‌نویس را ذخیره کنم؟</p>
        </Modal>
      )}
      {dialog === 'discard' && (
        <Modal
          title={detail.versions.length ? 'پیش‌نویس کنار گذاشته شود؟' : 'فرم حذف شود؟'}
          onClose={() => setDialog(null)}
          size="sm"
          footer={
            <>
              <button type="button" onClick={() => setDialog(null)} className={secondaryButtonClass}>
                نه، بماند
              </button>
              <button type="button" disabled={busy} onClick={discard} className={primaryButtonClass}>
                <Trash2 className="w-4 h-4" /> {detail.versions.length ? 'کنار گذاشته شود' : 'حذف شود'}
              </button>
            </>
          }
        >
          <p className="text-sm text-ink">{detail.versions.length ? 'تغییرهای این پیش‌نویس از بین می‌رود و نسخهٔ منتشرشده می‌ماند.' : 'این فرم هنوز منتشر نشده است و کامل پاک می‌شود.'}</p>
        </Modal>
      )}
    </div>
  );
};

/** One form in the builder. It is read once: another builder's save must not replace what is being written here. */
export const FormBuilder: React.FC<{ id: string; onClose: () => void }> = ({ id, onClose }) => {
  const [detail, setDetail] = useState<FormDetail | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    api
      .get<FormDetail>(`/api/hr/forms/${encodeURIComponent(id)}`)
      .then((d) => alive && setDetail(d))
      .catch((err) => alive && setError(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [id, round]);
  if (!detail || detail.id !== id) {
    return (
      <p className="text-sm text-muted text-center py-10" role="status">
        {error || 'در حال دریافت…'}
      </p>
    );
  }
  return <Builder key={`${detail.id}:${detail.draftAt}:${detail.versions.length}:${detail.pilot}`} detail={detail} reload={() => setRound((n) => n + 1)} onClose={onClose} />;
};

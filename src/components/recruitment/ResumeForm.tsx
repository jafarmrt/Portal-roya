import React, { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { inputClass, labelClass } from '../common/Modal';
import {
  DEGREES,
  DISLIKES,
  EXPECTATIONS,
  FEARS,
  type JobRow,
  type LanguageRow,
  type SoftwareRow,
  LEISURE,
  LEVELS,
  LONG_MAX,
  QUESTIONS,
  type ResumeGeneral,
  type ResumePrivate,
  ROLES_SEEN,
  ROWS_MAX,
  SHORT_MAX,
  SPECIALTY_LEVELS,
} from '../../../shared/orgResume';

// The organizational resume (F-HR-017): one form for HR (in the portal) and for the candidate (from their
// personal link). Without the private part it shows only what the unit and the interviewers may read.
// Read-only, it is the same form with every field disabled.

export interface ResumeValue {
  general: ResumeGeneral;
  private: ResumePrivate | null;
}

type Column<T> = { key: keyof T & string; label: string; options?: string[] | { id: string; label: string }[]; wide?: boolean; long?: boolean };

const Section: React.FC<{ title: string; note?: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section className="rounded-2xl border border-line p-4 space-y-3">
    <h3 className="font-extrabold text-ink">{title}</h3>
    {note && <p className="text-xs text-ink-soft -mt-2">{note}</p>}
    {children}
  </section>
);

const Field: React.FC<{ label: string; value: string; onChange: (v: string) => void; long?: boolean; type?: string; dir?: 'ltr' }> = ({ label, value, onChange, long, type, dir }) => {
  const id = useId();
  return (
    <div className={long ? 'sm:col-span-2' : ''}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {long ? (
        <textarea id={id} rows={3} value={value} onChange={(e) => onChange(e.target.value)} maxLength={LONG_MAX} className={inputClass} />
      ) : (
        <input id={id} type={type ?? 'text'} dir={dir} value={value} onChange={(e) => onChange(e.target.value)} maxLength={SHORT_MAX} className={inputClass} />
      )}
    </div>
  );
};

const Choice: React.FC<{ label: string; value: string; onChange: (v: string) => void; options: { id: string; label: string }[] }> = ({ label, value, onChange, options }) => {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">انتخاب کنید</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
};

const opts = (list: string[]) => list.map((x) => ({ id: x, label: x }));
const YES_NO = [
  { id: 'yes', label: 'بله' },
  { id: 'no', label: 'خیر' },
];

/** A small table of rows (education, jobs, courses…), each row a card on a phone. */
function Rows<T extends object>({ title, rows, columns, empty, onChange }: { title: string; rows: T[]; columns: Column<T>[]; empty: () => T; onChange: (rows: T[]) => void }) {
  const set = (i: number, key: keyof T, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: v } : r)));
  return (
    <div className="space-y-2">
      {rows.map((row, i) => (
        <fieldset key={i} className="rounded-xl bg-surface-soft p-3 grid sm:grid-cols-3 gap-2">
          <legend className="sr-only">
            {title} {i + 1}
          </legend>
          {columns.map((c) => {
            const value = String(row[c.key] ?? '');
            const label = c.label;
            if (c.options) {
              const list = typeof c.options[0] === 'string' ? opts(c.options as string[]) : (c.options as { id: string; label: string }[]);
              return <Choice key={c.key} label={label} value={value} onChange={(v) => set(i, c.key, v)} options={list} />;
            }
            return (
              <div key={c.key} className={c.long ? 'sm:col-span-3' : c.wide ? 'sm:col-span-2' : ''}>
                <Field label={label} value={value} onChange={(v) => set(i, c.key, v)} long={c.long} />
              </div>
            );
          })}
          <div className="sm:col-span-3 flex justify-end">
            <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="flex items-center gap-1 text-xs font-bold text-red-700 hover:underline">
              <Trash2 className="w-3.5 h-3.5" /> حذف این ردیف
            </button>
          </div>
        </fieldset>
      ))}
      {rows.length < ROWS_MAX && (
        <button type="button" onClick={() => onChange([...rows, empty()])} className="flex items-center gap-1 text-sm font-bold text-brand-strong hover:underline">
          <Plus className="w-4 h-4" /> افزودن {title}
        </button>
      )}
    </div>
  );
}

/** Choices the candidate ranks: the order they tick them in is the rank. */
const Ranked: React.FC<{ label: string; options: string[]; value: string[]; onChange: (v: string[]) => void; single?: boolean }> = ({ label, options, value, onChange, single }) => (
  <fieldset>
    <legend className={labelClass}>{label}</legend>
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const rank = value.indexOf(o);
        const on = rank >= 0;
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((v) => v !== o) : single ? [o] : [...value, o])}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border ${on ? 'bg-action text-white border-action' : 'bg-surface border-line text-ink hover:bg-surface-soft'}`}
          >
            {on && !single && <span className="ml-1">{(rank + 1).toLocaleString('fa-IR')}.</span>}
            {o}
          </button>
        );
      })}
    </div>
  </fieldset>
);

const EDUCATION: Column<ResumeGeneral['education'][number]>[] = [
  { key: 'level', label: 'مقطع', options: DEGREES },
  { key: 'field', label: 'رشته' },
  { key: 'institution', label: 'دانشگاه یا مؤسسه' },
  { key: 'place', label: 'شهر' },
  { key: 'gpa', label: 'معدل' },
  { key: 'from', label: 'از سال' },
  { key: 'to', label: 'تا سال' },
];

type JobForm = Omit<JobRow, never>;
const jobColumns = (withPrivate: boolean): Column<JobForm>[] => [
  { key: 'org', label: 'نام سازمان', wide: true },
  { key: 'position', label: 'سمت' },
  { key: 'from', label: 'از تاریخ' },
  { key: 'to', label: 'تا تاریخ' },
  { key: 'leaveReason', label: 'علت ترک کار' },
  { key: 'duties', label: 'شرح وظایف', long: true },
  ...(withPrivate
    ? ([
        { key: 'lastPay', label: 'آخرین حقوق دریافتی' },
        { key: 'managerName', label: 'نام مدیر مستقیم' },
        { key: 'phone', label: 'تلفن سازمان' },
      ] as Column<JobForm>[])
    : []),
  { key: 'notes', label: 'توضیحات', wide: true },
];
const emptyJob = (): JobForm => ({ org: '', position: '', from: '', to: '', duties: '', leaveReason: '', notes: '', lastPay: '', managerName: '', phone: '' });

/** The unit's part of each job and its private part (pay, reference) are edited as one row. */
function joinJobs(jobs: ResumeGeneral['jobs'], refs: ResumePrivate['jobRefs'] | null): JobForm[] {
  return jobs.map((j, i) => ({ ...j, lastPay: refs?.[i]?.lastPay ?? '', managerName: refs?.[i]?.managerName ?? '', phone: refs?.[i]?.phone ?? '' }));
}
function splitJobs(rows: JobForm[]) {
  return {
    jobs: rows.map(({ org, position, from, to, duties, leaveReason, notes }) => ({ org, position, from, to, duties, leaveReason, notes })),
    refs: rows.map(({ lastPay, managerName, phone }) => ({ lastPay, managerName, phone })),
  };
}

export const ResumeForm: React.FC<{ value: ResumeValue; onChange: (v: ResumeValue) => void; readOnly?: boolean }> = ({ value, onChange, readOnly }) => {
  const g = value.general;
  const p = value.private;
  const setG = <K extends keyof ResumeGeneral>(key: K, v: ResumeGeneral[K]) => onChange({ ...value, general: { ...g, [key]: v } });
  const setP = <K extends keyof ResumePrivate>(key: K, v: ResumePrivate[K]) => p && onChange({ ...value, private: { ...p, [key]: v } });
  const setJobs = (kind: 'jobs' | 'sideJobs', rows: JobForm[]) => {
    const { jobs, refs } = splitJobs(rows);
    onChange({
      general: { ...g, [kind]: jobs },
      private: p ? { ...p, [kind === 'jobs' ? 'jobRefs' : 'sideJobRefs']: refs } : null,
    });
  };

  return (
    <fieldset disabled={readOnly} className="space-y-4 min-w-0">
      <legend className="sr-only">فرم رزومهٔ سازمانی</legend>
      <Section title="شغل مورد نظر">
        <Field label="شغلی که برای آن درخواست می‌دهید" value={g.jobWanted} onChange={(v) => setG('jobWanted', v)} />
      </Section>

      {p && (
        <Section title="مشخصات فردی" note="این بخش را فقط منابع انسانی و مدیرعامل می‌بینند.">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="نام پدر" value={p.fatherName} onChange={(v) => setP('fatherName', v)} />
            <Field label="تاریخ تولد" value={p.birthDate} onChange={(v) => setP('birthDate', v)} />
            <Field label="محل تولد" value={p.birthPlace} onChange={(v) => setP('birthPlace', v)} />
            <Field label="کد ملی" value={p.nationalId} onChange={(v) => setP('nationalId', v)} dir="ltr" />
            <Field label="شمارهٔ شناسنامه" value={p.idNumber} onChange={(v) => setP('idNumber', v)} dir="ltr" />
            <Choice label="وضعیت تأهل" value={p.marital} onChange={(v) => setP('marital', v as ResumePrivate['marital'])} options={[{ id: 'single', label: 'مجرد' }, { id: 'married', label: 'متأهل' }]} />
            {p.marital === 'married' && (
              <>
                <Field label="تعداد فرزندان" value={p.children} onChange={(v) => setP('children', v)} />
                <Field label="شغل همسر" value={p.spouseJob} onChange={(v) => setP('spouseJob', v)} />
                <Field label="تحصیلات همسر" value={p.spouseEducation} onChange={(v) => setP('spouseEducation', v)} />
              </>
            )}
            <Field label="تعداد افراد تحت تکفل" value={p.dependants} onChange={(v) => setP('dependants', v)} />
            <Choice label="وضعیت مسکن" value={p.housing} onChange={(v) => setP('housing', v as ResumePrivate['housing'])} options={[{ id: 'own', label: 'شخصی' }, { id: 'mortgage', label: 'رهن' }, { id: 'rent', label: 'اجاره' }]} />
            <Field label="شمارهٔ تماس" value={p.phone} onChange={(v) => setP('phone', v)} type="tel" dir="ltr" />
            <Field label="نشانی محل سکونت" value={p.address} onChange={(v) => setP('address', v)} long />
            <Field label="در مواقع ضروری: نام" value={p.emergency.name} onChange={(v) => setP('emergency', { ...p.emergency, name: v })} />
            <Field label="نسبت" value={p.emergency.relation} onChange={(v) => setP('emergency', { ...p.emergency, relation: v })} />
            <Field label="تلفن" value={p.emergency.phone} onChange={(v) => setP('emergency', { ...p.emergency, phone: v })} type="tel" dir="ltr" />
          </div>
        </Section>
      )}

      {p && (
        <Section title="وضعیت نظام وظیفه">
          <div className="grid sm:grid-cols-2 gap-3">
            <Choice
              label="وضعیت"
              value={p.military.status}
              onChange={(v) => setP('military', { ...p.military, status: v as ResumePrivate['military']['status'] })}
              options={[{ id: 'done', label: 'پایان خدمت' }, { id: 'not_done', label: 'انجام نشده' }, { id: 'exempt', label: 'معاف' }]}
            />
            {p.military.status === 'exempt' && (
              <>
                <Field label="نوع معافیت" value={p.military.exemptionType} onChange={(v) => setP('military', { ...p.military, exemptionType: v })} />
                <Field label="علت معافیت" value={p.military.exemptionReason} onChange={(v) => setP('military', { ...p.military, exemptionReason: v })} />
              </>
            )}
            {p.military.status === 'done' && (
              <>
                <Field label="درجه" value={p.military.degree} onChange={(v) => setP('military', { ...p.military, degree: v })} />
                <Field label="رسته" value={p.military.field} onChange={(v) => setP('military', { ...p.military, field: v })} />
                <Field label="از تاریخ" value={p.military.from} onChange={(v) => setP('military', { ...p.military, from: v })} />
                <Field label="تا تاریخ" value={p.military.to} onChange={(v) => setP('military', { ...p.military, to: v })} />
              </>
            )}
          </div>
        </Section>
      )}

      <Section title="سوابق تحصیلی">
        <Rows title="مقطع تحصیلی" rows={g.education} columns={EDUCATION} empty={() => ({ level: '', place: '', institution: '', field: '', gpa: '', from: '', to: '' })} onChange={(rows) => setG('education', rows)} />
      </Section>

      <Section title="سوابق کاری" note="از آخرین کار شروع کنید.">
        <Rows title="سابقهٔ کار" rows={joinJobs(g.jobs, p?.jobRefs ?? null)} columns={jobColumns(Boolean(p))} empty={emptyJob} onChange={(rows) => setJobs('jobs', rows)} />
      </Section>

      <Section title="کار پاره‌وقت یا جانبی">
        <Rows title="کار جانبی" rows={joinJobs(g.sideJobs, p?.sideJobRefs ?? null)} columns={jobColumns(Boolean(p))} empty={emptyJob} onChange={(rows) => setJobs('sideJobs', rows)} />
      </Section>

      <Section title="دوره‌های آموزشی">
        <Rows
          title="دوره"
          rows={g.courses}
          columns={[
            { key: 'title', label: 'عنوان دوره', wide: true },
            { key: 'institute', label: 'مؤسسه' },
            { key: 'hours', label: 'ساعت' },
            { key: 'finishedOn', label: 'تاریخ پایان' },
            { key: 'score', label: 'نمره یا مدرک' },
          ]}
          empty={() => ({ title: '', institute: '', hours: '', finishedOn: '', score: '' })}
          onChange={(rows) => setG('courses', rows)}
        />
      </Section>

      <Section title="زبان‌های خارجی و نرم‌افزارها">
        <Rows
          title="زبان"
          rows={g.languages}
          columns={[
            { key: 'name', label: 'زبان' },
            { key: 'speaking', label: 'مکالمه', options: LEVELS },
            { key: 'writing', label: 'نوشتن و خواندن', options: LEVELS },
          ]}
          empty={(): LanguageRow => ({ name: '', speaking: '', writing: '' })}
          onChange={(rows) => setG('languages', rows)}
        />
        <Rows
          title="نرم‌افزار"
          rows={g.software}
          columns={[
            { key: 'name', label: 'نرم‌افزار' },
            { key: 'level', label: 'میزان تسلط', options: LEVELS },
            { key: 'notes', label: 'توضیح' },
          ]}
          empty={(): SoftwareRow => ({ name: '', level: '', notes: '' })}
          onChange={(rows) => setG('software', rows)}
        />
        <Field label="مهارت‌ها و تخصص‌های دیگر" value={g.otherExpertise} onChange={(v) => setG('otherExpertise', v)} long />
      </Section>

      <Section title="وضعیت شغلی">
        <div className="grid sm:grid-cols-2 gap-3">
          <Choice label="اکنون شاغل هستید؟" value={g.employed} onChange={(v) => setG('employed', v as ResumeGeneral['employed'])} options={[{ id: 'employed', label: 'شاغل' }, { id: 'unemployed', label: 'غیرشاغل' }]} />
          {p && (
            <>
              {g.employed === 'employed' && (
                <>
                  <Field label="محل کار فعلی" value={p.currentWorkplace} onChange={(v) => setP('currentWorkplace', v)} />
                  <Field label="تلفن محل کار" value={p.workPhone} onChange={(v) => setP('workPhone', v)} type="tel" dir="ltr" />
                </>
              )}
              <Choice label="با کارفرمایان قبلی تماس بگیریم؟" value={p.mayContactEmployers} onChange={(v) => setP('mayContactEmployers', v as ResumePrivate['mayContactEmployers'])} options={YES_NO} />
              <Field label="آخرین حقوق دریافتی" value={p.lastSalary} onChange={(v) => setP('lastSalary', v)} />
              <Field label="حقوق مورد انتظار" value={p.expectedSalary} onChange={(v) => setP('expectedSalary', v)} />
            </>
          )}
        </div>
      </Section>

      {p && (
        <Section title="معرف‌ها" note="کسانی که شما را می‌شناسند و از خویشاوندان نیستند.">
          <Rows
            title="معرف"
            rows={p.referrers}
            columns={[
              { key: 'name', label: 'نام' },
              { key: 'job', label: 'شغل' },
              { key: 'relation', label: 'نسبت یا نوع آشنایی' },
              { key: 'years', label: 'سال‌های آشنایی' },
              { key: 'phone', label: 'تلفن' },
            ]}
            empty={() => ({ name: '', job: '', relation: '', years: '', phone: '' })}
            onChange={(rows) => setP('referrers', rows)}
          />
        </Section>
      )}

      {p && (
        <Section title="اطلاعات تکمیلی">
          <div className="grid sm:grid-cols-2 gap-3">
            <Choice label="آشنایی در شرکت دارید؟" value={p.acquaintances.has} onChange={(v) => setP('acquaintances', { ...p.acquaintances, has: v as 'yes' | 'no' | '' })} options={YES_NO} />
            {p.acquaintances.has === 'yes' && <Field label="نام و نسبت" value={p.acquaintances.details} onChange={(v) => setP('acquaintances', { ...p.acquaintances, details: v })} />}
            <Choice label="بدهی یا تعهد مالی دارید؟" value={p.debt.has} onChange={(v) => setP('debt', { ...p.debt, has: v as 'yes' | 'no' | '' })} options={YES_NO} />
            {p.debt.has === 'yes' && (
              <>
                <Field label="مبلغ" value={p.debt.amount} onChange={(v) => setP('debt', { ...p.debt, amount: v })} />
                <Field label="علت" value={p.debt.reason} onChange={(v) => setP('debt', { ...p.debt, reason: v })} />
              </>
            )}
            <Field label="سابقهٔ کیفری (اگر دارید)" value={p.criminal} onChange={(v) => setP('criminal', v)} long />
            <Field label="بیماری یا محدودیت جسمی که بر کار اثر دارد (اگر دارید)" value={p.health} onChange={(v) => setP('health', v)} long />
          </div>
        </Section>
      )}

      <Section title="آشنایی با نظرات شما">
        <div className="grid sm:grid-cols-2 gap-3">
          {QUESTIONS.map((q) => (
            <Field key={q.id} label={q.label} value={g.answers[q.id] ?? ''} onChange={(v) => setG('answers', { ...g.answers, [q.id]: v })} long />
          ))}
        </div>
        <Ranked label="از چه چیزهایی بیشتر می‌ترسید؟ (به ترتیب اهمیت بزنید)" options={FEARS} value={g.fears} onChange={(v) => setG('fears', v)} />
        <Ranked label="کدام ویژگی‌ها را در دیگران نمی‌پسندید؟ (به ترتیب)" options={DISLIKES} value={g.dislikes} onChange={(v) => setG('dislikes', v)} />
        <Ranked label="در کار خود را بیشتر در کدام نقش می‌بینید؟" options={ROLES_SEEN} value={g.rolesSeen} onChange={(v) => setG('rolesSeen', v)} />
        <Ranked label="سطح تخصص خود را چگونه می‌بینید؟" options={SPECIALTY_LEVELS} value={g.specialtyLevel ? [g.specialtyLevel] : []} onChange={(v) => setG('specialtyLevel', v[0] ?? '')} single />
        <Ranked label="از کار چه انتظاری دارید؟ (به ترتیب اهمیت)" options={EXPECTATIONS} value={g.expectations} onChange={(v) => setG('expectations', v)} />
        <Ranked label="اوقات فراغت را بیشتر چگونه می‌گذرانید؟" options={LEISURE} value={g.leisure ? [g.leisure] : []} onChange={(v) => setG('leisure', v[0] ?? '')} single />
      </Section>
    </fieldset>
  );
};

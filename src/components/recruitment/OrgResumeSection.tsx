import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { ClipboardList, Copy, Link2, Pencil, Save, XCircle } from 'lucide-react';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { emptyPrivate, LINK_DAYS_MAX } from '../../../shared/orgResume';
import { recruitmentChanged } from './recruitmentStore';
import { type ApplicationDetail, type CandidateLinkView, type CandidateProfileResponse, useCandidateProfile } from './candidatesStore';
import { ResumeForm, type ResumeValue } from './ResumeForm';

// Phase 2-ب in a candidate's file: their organizational resume (F-HR-017), which HR types in or the
// candidate sends through a personal link, and the links sent so far.

const LINK_LABELS: Record<CandidateLinkView['status'], string> = { active: 'فعال', submitted: 'فرم فرستاده شد', revoked: 'باطل شد', expired: 'تاریخ گذشته' };

const ResumeModal: React.FC<{ candidateId: string; name: string; profile: CandidateProfileResponse; editing: boolean; onClose: () => void }> = ({ candidateId, name, profile, editing, onClose }) => {
  const [value, setValue] = useState<ResumeValue>({ general: profile.general, private: profile.private });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/api/recruitment/candidates/${candidateId}/profile`, { general: value.general, private: value.private ?? emptyPrivate() });
      toast.success('رزومهٔ سازمانی ذخیره شد.');
      recruitmentChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`رزومهٔ سازمانی ${name}`}
      subtitle={`${profile.formCode} · ویرایش ${toPersianDigits(profile.formRevision)}`}
      icon={<ClipboardList className="w-5 h-5" />}
      onClose={onClose}
      size="xl"
      footer={
        <>
          {editing && (
            <button type="button" onClick={save} disabled={busy} className={primaryButtonClass}>
              <Save className="w-4 h-4" /> ذخیره
            </button>
          )}
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            {editing ? 'انصراف' : 'بستن'}
          </button>
        </>
      }
    >
      {!profile.can.private && <p className="text-xs text-muted mb-3">مشخصات فردی، حقوق، معرف‌ها و اطلاعات محرمانهٔ متقاضی را فقط منابع انسانی و مدیرعامل می‌بینند.</p>}
      <ResumeForm value={value} onChange={setValue} readOnly={!editing} />
    </Modal>
  );
};

const SendLink: React.FC<{ detail: ApplicationDetail; onDone: () => void }> = ({ detail, onDone }) => {
  const id = useId();
  const [days, setDays] = useState('');
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ url: string; expiresAt: string; emailed: boolean; publicUrlSet: boolean } | null>(null);
  const create = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ url: string; expiresAt: string; emailed: boolean; publicUrlSet: boolean }>(`/api/recruitment/applications/${detail.id}/link`, {
        ...(days ? { days: Number(days) } : {}),
        email,
      });
      setMade(res);
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.url);
      toast.success('لینک کپی شد.');
    } catch {
      toast.error('کپی نشد؛ لینک را خودتان انتخاب و کپی کنید.');
    }
  };
  if (made) {
    return (
      <div className="rounded-xl bg-surface-soft p-3 space-y-2 text-sm">
        <p className="font-bold text-ink">لینک ساخته شد{made.emailed ? ' و به ایمیل متقاضی فرستاده شد' : ''}.</p>
        <p className="text-xs text-muted">این لینک فقط همین یک بار نشان داده می‌شود. آن را با پیامک یا پیام‌رسان برای متقاضی بفرستید. تا {formatDateTime(made.expiresAt)} اعتبار دارد.</p>
        {!made.publicUrlSet && <p className="text-xs text-amber-800">آدرس اینترنتی پرتال در «مرکز تنظیمات» تعیین نشده است؛ این لینک فقط از شبکهٔ داخلی شرکت باز می‌شود.</p>}
        <div className="flex gap-2">
          <input readOnly value={made.url} dir="ltr" onFocus={(e) => e.target.select()} aria-label="لینک متقاضی" className={`${inputClass} flex-1`} />
          <button type="button" onClick={copy} className={secondaryButtonClass}>
            <Copy className="w-4 h-4" /> کپی
          </button>
        </div>
        <button type="button" onClick={onDone} className="text-xs font-bold text-brand-strong hover:underline">
          بستن
        </button>
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-surface-soft p-3 space-y-2 text-sm">
      <p className="text-xs text-muted">متقاضی با این لینک، بدون حساب کاربری، فرم رزومهٔ سازمانی را پر می‌کند و می‌فرستد. لینک‌های قبلی او باطل می‌شوند.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={`${id}-days`} className={labelClass}>
            اعتبار (روز)
          </label>
          <input id={`${id}-days`} type="number" min={1} max={LINK_DAYS_MAX} value={days} onChange={(e) => setDays(e.target.value)} placeholder="پیش‌فرض" className={`${inputClass} w-28`} />
        </div>
        {detail.candidate.email && (
          <label className="flex items-center gap-1.5 text-sm pb-2">
            <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> به ایمیل متقاضی هم بفرست
          </label>
        )}
        <button type="button" onClick={create} disabled={busy} className={primaryButtonClass}>
          <Link2 className="w-4 h-4" /> ساخت لینک
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          انصراف
        </button>
      </div>
    </div>
  );
};

export const OrgResumeSection: React.FC<{ detail: ApplicationDetail }> = ({ detail }) => {
  const { data: profile } = useCandidateProfile(detail.candidate.id);
  const [open, setOpen] = useState<'view' | 'edit' | null>(null);
  const [linking, setLinking] = useState(false);
  if (!profile) return null;
  if (!profile.exists && !profile.can.edit) return null;
  const revoke = async (linkId: string) => {
    if (!window.confirm('این لینک باطل شود؟ متقاضی دیگر با آن فرم را باز نمی‌کند.')) return;
    try {
      await api.post(`/api/recruitment/links/${linkId}/revoke`);
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const canLink = profile.can.link && detail.status === 'active';
  return (
    <section>
      <h3 className="text-sm font-black text-ink mb-2">رزومهٔ سازمانی (F-HR-017)</h3>
      <p className="text-xs text-muted mb-2">
        {profile.submittedAt
          ? `متقاضی فرم را ${formatDateTime(profile.submittedAt)} از لینک خود فرستاد${profile.updatedAt && profile.updatedAt !== profile.submittedAt ? `؛ آخرین اصلاح ${formatDateTime(profile.updatedAt)}` : ''}.`
          : profile.exists
            ? `منابع انسانی ثبت کرده است؛ آخرین تغییر ${formatDateTime(profile.updatedAt)}.`
            : 'هنوز پر نشده است.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {profile.exists && (
          <button type="button" onClick={() => setOpen('view')} className={secondaryButtonClass}>
            <ClipboardList className="w-4 h-4" /> دیدن
          </button>
        )}
        {profile.can.edit && (
          <button type="button" onClick={() => setOpen('edit')} className={secondaryButtonClass}>
            <Pencil className="w-4 h-4" /> {profile.exists ? 'اصلاح' : 'ثبت از روی فرم کاغذی'}
          </button>
        )}
        {canLink && !linking && (
          <button type="button" onClick={() => setLinking(true)} className={secondaryButtonClass}>
            <Link2 className="w-4 h-4" /> لینک برای متقاضی
          </button>
        )}
      </div>
      {linking && (
        <div className="mt-3">
          <SendLink detail={detail} onDone={() => setLinking(false)} />
        </div>
      )}
      {profile.links.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-muted">
          {profile.links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2">
              <span>
                لینک {formatDateTime(l.createdAt)}: <span className="font-bold text-ink">{LINK_LABELS[l.status]}</span>
                {l.status === 'active' && ` تا ${formatDateTime(l.expiresAt)}`}
                {l.lastOpenedAt && l.status === 'active' && ` · آخرین باز شدن ${formatDateTime(l.lastOpenedAt)}`}
              </span>
              {l.status === 'active' && profile.can.link && (
                <button type="button" onClick={() => revoke(l.id)} className="flex items-center gap-1 font-bold text-danger-800 hover:underline">
                  <XCircle className="w-3.5 h-3.5" /> باطل کردن
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && <ResumeModal candidateId={detail.candidate.id} name={detail.candidate.fullName} profile={profile} editing={open === 'edit'} onClose={() => setOpen(null)} />}
    </section>
  );
};

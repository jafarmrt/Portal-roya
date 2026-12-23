import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ImageOff, Plus, Trash2 } from 'lucide-react';
import { isInsideOnlyUrl } from '../../../shared/systemLinks';
import { usePortal } from '../../context/PortalContext';
import type { ExternalSystem } from '../../types';
import { FileUpload, IMAGE_ACCEPT } from '../common/FileUpload';
import { secondaryButtonClass } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';
import { iconMap, SystemIcon } from './SystemIcon';

const iconLabels: Record<string, string> = {
  Database: 'پایگاه داده / CRM', Globe: 'وب / اتوماسیون', CalendarClock: 'حضور و غیاب', CreditCard: 'مالی و پرداخت',
  HeadphonesIcon: 'پشتیبانی', BookOpen: 'آموزش / دانش', Settings: 'تنظیمات', ExternalLink: 'لینک عمومی',
  Mail: 'ایمیل', Users: 'منابع انسانی', Calculator: 'حسابداری', Package: 'انبار', Truck: 'حمل و تأمین',
  FileText: 'اسناد و نامه‌ها', ShoppingCart: 'فروش / خرید', Phone: 'تلفن و ارتباطات', Briefcase: 'پروژه‌ها',
};

/** What colleagues outside the company get for this app, under the internet address field. */
function externalHint(system: ExternalSystem) {
  const internal = system.url && system.url !== '#' ? system.url.trim() : '';
  if (system.externalUrl?.trim()) return 'همکارانی که از بیرون شرکت وصل می‌شوند به این آدرس می‌روند.';
  if (!internal) return 'خالی بگذارید اگر سامانه از بیرون شرکت در دسترس نیست.';
  if (isInsideOnlyUrl(internal)) return 'خالی است؛ چون آدرس داخلی فقط در شرکت کار می‌کند، این سامانه بیرون از شرکت نشان داده نمی‌شود.';
  return 'خالی است؛ بیرون از شرکت هم همان آدرس داخلی باز می‌شود.';
}

const COLORS = [
  { bg: 'bg-red-50', text: 'text-red-700', label: 'قرمز' },
  { bg: 'bg-blue-50', text: 'text-blue-700', label: 'آبی' },
  { bg: 'bg-emerald-50', text: 'text-emerald-700', label: 'سبز' },
  { bg: 'bg-amber-50', text: 'text-amber-700', label: 'زرد' },
  { bg: 'bg-purple-50', text: 'text-purple-700', label: 'بنفش' },
  { bg: 'bg-teal-50', text: 'text-teal-700', label: 'فیروزه‌ای' },
  { bg: 'bg-gray-50', text: 'text-gray-700', label: 'خاکستری' },
];

/** The details of one app: its name, its two addresses, its look and the unit that runs it. */
const SystemForm: React.FC<{ system: ExternalSystem; onChange: (next: Partial<ExternalSystem>) => void }> = ({ system, onChange }) => {
  const { appSettings } = usePortal();
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-4">
        <SystemIcon system={system} size="md" />
        <div className="flex-1 space-y-3">
          <input
            value={system.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="نام سامانه"
            className="w-full px-3 py-2 text-sm font-bold text-ink border border-line rounded-lg focus:border-brand outline-hidden"
          />
          <input
            value={system.description}
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="توضیحات کوتاه"
            className="w-full px-3 py-2 text-xs text-muted border border-line rounded-lg focus:border-brand outline-hidden"
          />
          <div>
            <label htmlFor={`system-url-${system.id}`} className="block text-xs font-bold text-muted mb-1">آدرس داخل شرکت</label>
            <input
              id={`system-url-${system.id}`}
              value={system.url === '#' ? '' : system.url}
              onChange={(e) => onChange({ url: e.target.value })}
              placeholder="مثلاً http://192.168.0.30 یا http://crm.roya.local"
              className="w-full px-3 py-2 text-xs text-blue-600 border border-line rounded-lg focus:border-brand outline-hidden text-left"
              dir="ltr"
            />
          </div>
          <div>
            <label htmlFor={`system-external-${system.id}`} className="block text-xs font-bold text-muted mb-1">آدرس بیرون از شرکت (اینترنت)</label>
            <input
              id={`system-external-${system.id}`}
              value={system.externalUrl ?? ''}
              onChange={(e) => onChange({ externalUrl: e.target.value })}
              placeholder="مثلاً https://crm.royaco.com"
              className="w-full px-3 py-2 text-xs text-blue-600 border border-line rounded-lg focus:border-brand outline-hidden text-left"
              dir="ltr"
            />
            <p className="mt-1 text-xs text-faint leading-relaxed">{externalHint(system)}</p>
          </div>
        </div>
      </div>
      <div className="pt-3 border-t border-line grid grid-cols-2 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-bold text-muted mb-1">آیکون</label>
          <SearchableSelect
            value={system.iconName}
            onChange={(e) => onChange({ iconName: e.target.value })}
            className="w-full px-3 py-2 text-xs bg-surface border border-line rounded-lg outline-hidden"
          >
            {Object.keys(iconMap).map(iconName => (
              <option key={iconName} value={iconName}>{iconLabels[iconName] ?? iconName}</option>
            ))}
          </SearchableSelect>
        </div>
        <div>
          <label className="block text-xs font-bold text-muted mb-1">رنگ‌بندی</label>
          <SearchableSelect
            value={`${system.bgColor}|${system.textColor}`}
            onChange={(e) => {
              const [bg, text] = e.target.value.split('|');
              onChange({ bgColor: bg, textColor: text });
            }}
            className="w-full px-3 py-2 text-xs bg-surface border border-line rounded-lg outline-hidden"
          >
            {COLORS.map(opt => (
              <option key={opt.bg} value={`${opt.bg}|${opt.text}`}>{opt.label}</option>
            ))}
          </SearchableSelect>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor={`system-department-${system.id}`} className="block text-xs font-bold text-muted mb-1">واحد مسئول</label>
          <SearchableSelect
            id={`system-department-${system.id}`}
            value={system.department ?? ''}
            onChange={(e) => onChange({ department: e.target.value })}
            className="w-full px-3 py-2 text-xs bg-surface border border-line rounded-lg outline-hidden"
          >
            <option value="">بدون واحد</option>
            {[...new Set([...(appSettings?.departments ?? []), ...(system.department ? [system.department] : [])])].map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </SearchableSelect>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-muted">تصویر یا لوگو (اختیاری):</span>
        <FileUpload
          accept={IMAGE_ACCEPT}
          label={system.imageUrl ? 'تغییر تصویر' : 'بارگذاری تصویر'}
          onUploaded={(f) => onChange({ imageUrl: f.url })}
        />
        {system.imageUrl && (
          <button
            type="button"
            onClick={() => onChange({ imageUrl: '' })}
            className="px-3 py-2 text-xs font-bold text-danger-600 hover:bg-danger-50 rounded-xl flex items-center gap-1.5"
          >
            <ImageOff className="w-4 h-4" /> حذف تصویر و استفاده از آیکون
          </button>
        )}
        <p className="w-full text-xs text-faint">اگر تصویر بگذارید به‌جای آیکون نمایش داده می‌شود. تصویر مربعی (مثلاً ۲۵۶×۲۵۶) با فرمت PNG، JPG یا WebP بهتر دیده می‌شود.</p>
      </div>
    </div>
  );
};

/** The company's apps as a list; one opens at a time to change it. */
export const SystemsEditor: React.FC<{ value: ExternalSystem[]; onChange: (systems: ExternalSystem[]) => void }> = ({ value, onChange }) => {
  const { companyNetwork, visitorAddress } = usePortal();
  const [open, setOpen] = useState<string | null>(null);
  const move = (index: number, delta: number) => {
    const next = [...value];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    onChange(next);
  };
  const add = () => {
    const id = Date.now().toString();
    onChange([...value, { id, name: 'سامانه جدید', description: '', iconName: 'Settings', imageUrl: '', url: '', externalUrl: '', bgColor: 'bg-gray-50', textColor: 'text-gray-700' }]);
    setOpen(id);
  };
  const iconButton = 'p-2 rounded-lg text-muted hover:bg-white disabled:opacity-30';
  return (
    <div className="space-y-4">
      {/* So a manager can check, e.g. from a phone on mobile data, how the portal sees this connection. */}
      <p className="text-xs text-muted bg-surface rounded-xl px-3 py-2" dir="rtl">
        پرتال این اتصال را <strong className="text-ink">{companyNetwork ? 'داخل شرکت' : 'بیرون شرکت'}</strong> می‌بیند
        {visitorAddress && (
          <>
            {' '}(آدرس شما از نگاه پرتال: <span dir="ltr" className="font-mono">{visitorAddress}</span>)
          </>
        )}
        . اگر از اینترنت وصل هستید ولی اینجا «داخل شرکت» نوشته شده، روتر آدرس بازدیدکننده‌ها را عوض می‌کند و لینک‌های داخلی باز می‌شوند.
      </p>
      <ul className="space-y-2">
        {value.map((system, index) => (
          <li key={system.id} className="rounded-2xl bg-surface">
            <div className="flex items-center gap-2 p-2.5">
              <button type="button" aria-expanded={open === system.id} aria-label={`ویرایش ${system.name}`} onClick={() => setOpen(open === system.id ? null : system.id)} className="flex-1 min-w-0 flex items-center gap-3 text-right">
                <SystemIcon system={system} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-ink">{system.name}</span>
                  <span className="block text-xs text-muted truncate" dir="ltr">{system.url === '#' ? '' : system.url || system.externalUrl}</span>
                </span>
                <ChevronDown className={`w-4 h-4 text-muted transition-transform ${open === system.id ? 'rotate-180' : ''}`} />
              </button>
              <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`انتقال ${system.name} به جلو`} className={iconButton}><ArrowUp className="w-4 h-4" /></button>
              <button type="button" onClick={() => move(index, 1)} disabled={index === value.length - 1} aria-label={`انتقال ${system.name} به عقب`} className={iconButton}><ArrowDown className="w-4 h-4" /></button>
              <button type="button" onClick={() => onChange(value.filter((s) => s.id !== system.id))} aria-label={`حذف ${system.name}`} className="p-2 rounded-lg text-danger-700 hover:bg-danger-50"><Trash2 className="w-4 h-4" /></button>
            </div>
            {open === system.id && (
              <div className="p-4 m-1 rounded-xl bg-white border border-line">
                <SystemForm system={system} onChange={(next) => onChange(value.map((s) => (s.id === system.id ? { ...s, ...next } : s)))} />
              </div>
            )}
          </li>
        ))}
      </ul>
      <button type="button" onClick={add} className={secondaryButtonClass}><Plus className="w-4 h-4" /> افزودن سامانه</button>
    </div>
  );
};

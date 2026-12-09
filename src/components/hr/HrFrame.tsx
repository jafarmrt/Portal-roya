import React from 'react';
import { ClipboardList, Settings2, Smile } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { PageHeader } from '../common/PageHeader';
import { secondaryButtonClass } from '../common/Modal';
import { featureInPreview } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { useHrSection } from './hrSection';

export type HrTab = 'new' | 'mine' | 'inbox' | 'lists' | 'recruitment';

/** Where a tab of the section opens from another page: «جذب و استخدام» is its own page, the rest are «اداری». */
export function openHrTab(setActiveTab: (tab: 'hr' | 'recruitment', focus?: string) => void, tab: HrTab) {
  if (tab === 'recruitment') setActiveTab('recruitment');
  else setActiveTab('hr', tab === 'lists' ? 'list' : tab);
}

const Count: React.FC<{ n: number }> = ({ n }) =>
  n > 0 ? <span className="mr-1 px-1.5 rounded-full bg-amber-400 text-ink text-[11px]">{toPersianDigits(n)}</span> : null;

/**
 * The head of «اداری و منابع انسانی» and its one row of tabs, the same on every page of the section,
 * so recruitment reads as one more tab of it rather than a separate place.
 */
export const HrFrame: React.FC<{
  current: HrTab;
  /** The inbox tab; by default, for approvers and whoever has something waiting. */
  showInbox?: boolean;
  onSelect?: (tab: HrTab) => void;
  children: React.ReactNode;
}> = ({ current, showInbox, onSelect, children }) => {
  const { setActiveTab, appSettings } = usePortal();
  const { hr: summary, recruitment, hostsRecruitment } = useHrSection();
  if (!summary) return <>{children}</>;
  const listsWaiting = summary.items.filter((i) => i.kind === 'batch').length;
  const requestsWaiting = summary.waiting - listsWaiting;
  const select = onSelect ?? ((tab: HrTab) => openHrTab(setActiveTab, tab));
  const tabs: { id: HrTab; label: React.ReactNode; show: boolean }[] = [
    { id: 'new', label: 'درخواست تازه', show: true },
    { id: 'mine', label: 'درخواست‌های من', show: true },
    { id: 'inbox', label: <>کارتابل <Count n={requestsWaiting} /></>, show: showInbox ?? (summary.approver || summary.waiting > 0) },
    { id: 'lists', label: <>فهرست مساعده <Count n={listsWaiting} /></>, show: summary.seesLists },
    { id: 'recruitment', label: <>جذب و استخدام <Count n={recruitment?.waiting ?? 0} /></>, show: hostsRecruitment },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<ClipboardList />}
        title="اداری و منابع انسانی"
        description={
          hostsRecruitment
            ? 'مساعدهٔ حقوق، مأموریت برون‌شهری، بیمهٔ تکمیلی، درخواست نیرو و پیگیری درخواست‌ها؛ از ارسال تا پرداخت.'
            : 'مساعدهٔ حقوق، مأموریت برون‌شهری، بیمهٔ تکمیلی و پیگیری درخواست‌ها؛ از ارسال تا پرداخت.'
        }
      >
        {featureInPreview(appSettings, 'hrServices') && <span className="self-center px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>}
        {summary.canPrepareList && (
          <button type="button" onClick={() => setActiveTab('hr', 'ratings')} className={secondaryButtonClass}>
            <Smile className="w-4 h-4" /> رضایت همکاران
          </button>
        )}
        {summary.canManage && (
          <button type="button" onClick={() => setActiveTab('hr', 'settings')} className={secondaryButtonClass}>
            <Settings2 className="w-4 h-4" /> تنظیمات
          </button>
        )}
      </PageHeader>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="اداری و منابع انسانی">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={current === t.id}
              onClick={() => select(t.id)}
              className={`px-4 py-2 rounded-xl text-sm font-bold border ${current === t.id ? 'bg-brand-deep text-white border-brand-deep' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {children}
    </div>
  );
};

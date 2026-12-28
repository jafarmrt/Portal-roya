import React, { useEffect, useRef } from 'react';
import { ClipboardList, DoorOpen, Settings2, Smile, Workflow } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { PageHeader } from '../common/PageHeader';
import { secondaryButtonClass } from '../common/Modal';
import { featureInPreview } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { useHrSection, useSeesLeaving } from './hrSection';

export type HrTab = 'new' | 'mine' | 'inbox' | 'lists' | 'recruitment';

/** Where a tab of the section opens from another page: «جذب و استخدام» is its own page, the rest are «اداری». */
export function openHrTab(setActiveTab: (tab: 'hr' | 'recruitment', focus?: string) => void, tab: HrTab) {
  if (tab === 'recruitment') setActiveTab('recruitment');
  else setActiveTab('hr', tab === 'lists' ? 'list' : tab);
}

/** A tab's number: amber when it waits on this person, grey when it only says how many are on their way. */
const Count: React.FC<{ n: number; label?: string; quiet?: boolean }> = ({ n, label, quiet }) =>
  n > 0 ? (
    <span className={`px-2 rounded-full text-[11px] font-black ${quiet ? 'bg-surface text-muted' : 'bg-amber-400 text-amber-950'}`}>
      {toPersianDigits(n)}
      {label ? ` ${label}` : ''}
    </span>
  ) : null;

/**
 * The head of «اداری و منابع انسانی» and its one row of tabs, the same on every page of the section,
 * so recruitment reads as one more tab of it rather than a separate place.
 */
export const HrFrame: React.FC<{
  current: HrTab;
  /** The inbox tab; by default, for approvers and whoever has something waiting. */
  showInbox?: boolean;
  /** The person's own requests and forms still on their way; by default, from the summary. */
  myOpen?: number;
  onSelect?: (tab: HrTab) => void;
  children: React.ReactNode;
}> = ({ current, showInbox, myOpen, onSelect, children }) => {
  const { setActiveTab, appSettings, featureOn } = usePortal();
  // On a phone the row scrolls: the open tab is brought into sight.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && row.current && row.current.scrollWidth > row.current.clientWidth) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);
  const { hr: summary, recruitment, hostsRecruitment } = useHrSection();
  const leaving = useSeesLeaving(summary);
  if (!summary) return <>{children}</>;
  const payments = featureOn('paymentsList') && summary.finance;
  const listsWaiting = payments ? summary.paymentsWaiting : summary.items.filter((i) => i.kind === 'batch').length;
  const requestsWaiting = summary.waiting - listsWaiting;
  const select = onSelect ?? ((tab: HrTab) => openHrTab(setActiveTab, tab));
  const tabs: { id: HrTab; label: React.ReactNode; show: boolean }[] = [
    { id: 'new', label: 'درخواست تازه', show: true },
    { id: 'mine', label: <>درخواست‌های من <Count n={myOpen ?? summary.mine.length} label="در جریان" quiet /></>, show: true },
    { id: 'inbox', label: <>کارتابل <Count n={requestsWaiting} label="منتظر شما" /></>, show: showInbox ?? (summary.approver || summary.waiting > 0) },
    { id: 'lists', label: <>{payments ? 'پرداخت‌ها' : 'فهرست مساعده'} <Count n={listsWaiting} label={payments ? 'منتظر شما' : undefined} /></>, show: summary.seesLists },
    { id: 'recruitment', label: <>جذب و استخدام <Count n={recruitment?.waiting ?? 0} /></>, show: hostsRecruitment },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<ClipboardList />}
        title="اداری و منابع انسانی"
        description="هر درخواست اداری را از همین‌جا بفرستید و ببینید کجاست؛ لازم نیست سراغ کاغذ و امضا بروید."
      >
        {featureInPreview(appSettings, 'hrServices') && <span className="self-center px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>}
        {leaving && (
          <button type="button" onClick={() => setActiveTab('hr', 'leaving')} className={secondaryButtonClass}>
            <DoorOpen className="w-4 h-4" /> خروج همکاران
          </button>
        )}
        {summary.seesRatings && (
          <button type="button" onClick={() => setActiveTab('hr', 'ratings')} className={secondaryButtonClass}>
            <Smile className="w-4 h-4" /> رضایت همکاران
          </button>
        )}
        {summary.canBuildForms && (
          <button type="button" onClick={() => setActiveTab('hr', 'forms')} className={secondaryButtonClass}>
            <Workflow className="w-4 h-4" /> فرم‌ساز
          </button>
        )}
        {summary.canManage && (
          <button type="button" onClick={() => setActiveTab('admin', 'roles')} className={secondaryButtonClass}>
            <Settings2 className="w-4 h-4" /> تنظیمات
          </button>
        )}
      </PageHeader>

      {/* One underlined row, like the mockup; on a phone it scrolls sideways instead of wrapping. */}
      <div ref={row} className="flex gap-1 border-b border-line overflow-x-auto overflow-y-hidden" role="tablist" aria-label="اداری و منابع انسانی">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={current === t.id}
              onClick={() => select(t.id)}
              className={`shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2.5 -mb-px border-b-[3px] text-sm font-bold whitespace-nowrap transition-colors ${
                current === t.id ? 'border-red-600 text-red-800' : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {children}
    </div>
  );
};

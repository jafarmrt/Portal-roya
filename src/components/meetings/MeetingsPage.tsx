import React, { useCallback, useEffect, useState } from 'react';
import { Plus, ScrollText } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { featureInPreview } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { PageHeader } from '../common/PageHeader';
import { primaryButtonClass } from '../common/Modal';
import { FollowUpView, MyActionsView } from './ActionViews';
import { ImportView } from './ImportView';
import { MeetingDetailModal } from './MeetingDetail';
import { MeetingEditor } from './MeetingEditor';
import { MeetingsList, NO_FILTERS, type MeetingFilters } from './MeetingsList';
import { ReportsView } from './ReportsView';
import { SettingsView } from './SettingsView';
import { Tabs, pill } from './parts';
import { useMeetingsSummary, type MeetingDetail } from './meetingsStore';

type View = 'mine' | 'meetings' | 'followup' | 'reports' | 'import' | 'settings';

/**
 * «صورت‌جلسات»: the actions this person answers, every meeting they may read (searchable), the follow-up
 * of the decisions for secretaries, and for the person in charge the import of old files and the settings.
 * A notification opens it on #meetings/<meeting>, #meetings/action:<id>, #meetings/mine, #meetings/followup or #meetings/reports.
 */
export const MeetingsPage: React.FC = () => {
  const { focusId, appSettings, setActiveTab } = usePortal();
  const summary = useMeetingsSummary();
  const [view, setView] = useState<View>('mine');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<MeetingDetail | 'new' | null>(null);
  const [filters, setFilters] = useState<MeetingFilters>(NO_FILTERS);
  const [focusAction, setFocusAction] = useState<string | null>(null);

  useEffect(() => {
    if (!focusId) return;
    if (focusId === 'mine') setView('mine');
    else if (focusId === 'followup') setView('followup');
    else if (focusId === 'reports') setView('reports');
    else if (focusId.startsWith('action:')) {
      setFocusAction(focusId.slice('action:'.length));
      setView('mine');
    } else setOpenId(focusId);
  }, [focusId]);

  const tabs: { id: View; label: string; badge?: number }[] = [
    { id: 'mine', label: 'اقدامات من', badge: summary ? summary.dueToday + summary.late : 0 },
    { id: 'meetings', label: 'جلسات', badge: summary?.toApprove },
    { id: 'followup', label: 'پیگیری مصوبات', badge: summary?.extensionsToDecide },
    { id: 'reports', label: 'گزارش‌ها' },
    ...(summary?.canManage ? [{ id: 'import' as const, label: 'ورود سوابق' }, { id: 'settings' as const, label: 'تنظیمات' }] : []),
  ];
  const onFilters = useCallback((f: MeetingFilters) => setFilters(f), []);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<ScrollText />}
        title="صورت‌جلسات"
        descriptionOnPhone
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>صورت‌جلسه‌ها را بنویسید، حاضران تأیید کنند و هر مصوبه تا انجام شدن پیگیری شود.</span>
            {summary && summary.open > 0 && <span className={`${pill} bg-sky-100 text-sky-900`}>{toPersianDigits(summary.open)} اقدام باز دارید</span>}
            {featureInPreview(appSettings, 'meetings') && <span className={`${pill} bg-violet-100 text-violet-800`}>پیش‌نمایش</span>}
          </span>
        }
      >
        <button type="button" onClick={() => setEditing('new')} className={primaryButtonClass}>
          <Plus className="w-4 h-4" /> جلسهٔ تازه
        </button>
      </PageHeader>

      <Tabs tabs={tabs} value={view} onChange={setView} label="صورت‌جلسات" />

      {/* An action the person does not answer (a secretary's notification) is found in «پیگیری مصوبات». */}
      {view === 'mine' && <MyActionsView summary={summary} focusAction={focusAction} onOpenMeeting={setOpenId} onNotMine={() => setView('followup')} />}
      {view === 'meetings' && <MeetingsList filters={filters} onFilters={onFilters} onOpen={setOpenId} />}
      {view === 'followup' && <FollowUpView summary={summary} focusAction={focusAction} onOpenMeeting={setOpenId} />}
      {view === 'reports' && <ReportsView onOpenMeeting={setOpenId} />}
      {view === 'import' && summary?.canManage && <ImportView />}
      {view === 'settings' && summary?.canManage && <SettingsView />}

      {openId && !editing && (
        <MeetingDetailModal
          id={openId}
          summary={summary}
          onClose={() => {
            setOpenId(null);
            // The address forgets the meeting, so the same notification opens it again.
            if (focusId) setActiveTab('meetings');
          }}
          onEdit={(m) => setEditing(m)}
        />
      )}
      {editing && (
        <MeetingEditor
          meeting={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(id) => {
            setEditing(null);
            setOpenId(id);
          }}
        />
      )}
    </div>
  );
};

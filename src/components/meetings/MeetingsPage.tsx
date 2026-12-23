import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, ScrollText, Settings2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { featureInPreview } from '../../lib/features';
import { isValidJalaliDate, toPersianDigits } from '../../lib/jalali';
import { PageHeader } from '../common/PageHeader';
import { primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { DeskView } from './DeskView';
import { FollowUpView, MyActionsView, type FollowFilter } from './ActionViews';
import { ImportView } from './ImportView';
import { MeetingDetailModal } from './MeetingDetail';
import { MeetingEditor } from './MeetingEditor';
import { MeetingsList, NO_FILTERS, type MeetingFilters } from './MeetingsList';
import { ReportsView } from './ReportsView';
import { SeriesListView } from './SeriesView';
import { api, errorMessage } from '../../lib/api';
import toast from 'react-hot-toast';
import { Tabs, pill } from './parts';
import { useMeetingsSummary, type MeetingDetail, type SeriesView } from './meetingsStore';

type View = 'desk' | 'mine' | 'meetings' | 'series' | 'followup' | 'reports' | 'import';

/**
 * «صورت‌جلسات»: the actions this person answers, every meeting they may read (searchable), the follow-up
 * of the decisions for secretaries, and for the person in charge the import of old files.
 * A notification opens it on #meetings/<meeting>, #meetings/action:<id>, #meetings/mine, #meetings/followup or #meetings/reports.
 */
export const MeetingsPage: React.FC = () => {
  const { focusId, appSettings, setActiveTab } = usePortal();
  const summary = useMeetingsSummary();
  const [view, setView] = useState<View>('mine');
  const [followFilter, setFollowFilter] = useState<FollowFilter | null>(null);
  // A secretary with nothing of their own to answer starts on «کارتابل دبیر», where their next tasks are.
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current || !summary) return;
    landed.current = true;
    if (!focusId && summary.runsMeetings && summary.open === 0 && (summary.desk ?? 0) > 0) setView('desk');
  }, [summary, focusId]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<MeetingDetail | 'new' | null>(null);
  const [newDate, setNewDate] = useState('');
  // The address is cleared from inside the effect below without making it run again on every render.
  const tabRef = useRef(setActiveTab);
  tabRef.current = setActiveTab;
  // A new meeting started from a series («کمیته») takes its members and defaults.
  const [fromSeries, setFromSeries] = useState<SeriesView | null>(null);
  const newOfSeries = (s: SeriesView) => {
    setFromSeries(s);
    setOpenId(null);
    setEditing('new');
  };
  const nextInSeries = async (seriesId: string) => {
    try {
      const all = await api.get<SeriesView[]>('/api/meetings/series');
      const s = all.find((x) => x.id === seriesId);
      if (s) newOfSeries(s);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const [filters, setFilters] = useState<MeetingFilters>(NO_FILTERS);
  const [focusAction, setFocusAction] = useState<string | null>(null);

  // A meeting opened from the page puts its address in the browser's history, so «بازگشت» closes it again.
  const pushed = useRef(false);
  const openMeeting = useCallback(
    (id: string) => {
      pushed.current = true;
      setActiveTab('meetings', id);
    },
    [setActiveTab],
  );
  const closeMeeting = () => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
      return;
    }
    setOpenId(null);
    // The address forgets the meeting, so the same notification opens it again.
    if (focusId) setActiveTab('meetings');
  };

  useEffect(() => {
    if (!focusId) {
      // Back to the page's own address: the meeting that was open closes.
      pushed.current = false;
      setOpenId(null);
      return;
    }
    if (focusId === 'mine') setView('mine');
    else if (focusId === 'followup') setView('followup');
    else if (focusId === 'reports') setView('reports');
    else if (focusId === 'new' || focusId.startsWith('new:')) {
      // From the calendar: a new meeting on the day picked there (#meetings/new:1405-10-02).
      const day = focusId.slice('new:'.length).replace(/-/g, '/');
      setNewDate(isValidJalaliDate(day) ? day : '');
      setFromSeries(null);
      setEditing('new');
      tabRef.current('meetings');
    }
    else if (focusId.startsWith('action:')) {
      setFocusAction(focusId.slice('action:'.length));
      setView('mine');
    } else setOpenId(focusId);
  }, [focusId]);

  const tabs: { id: View; label: string; badge?: number }[] = [
    ...(summary?.runsMeetings ? [{ id: 'desk' as const, label: 'کارتابل دبیر', badge: summary.desk }] : []),
    { id: 'mine', label: 'اقدامات من', badge: summary ? summary.dueToday + summary.late : 0 },
    { id: 'meetings', label: 'جلسات', badge: summary ? summary.toApprove + summary.toRead + summary.invitations : 0 },
    { id: 'series', label: 'سری جلسات' },
    { id: 'followup', label: 'پیگیری مصوبات', badge: summary?.extensionsToDecide },
    { id: 'reports', label: 'گزارش‌ها' },
    ...(summary?.canManage ? [{ id: 'import' as const, label: 'ورود سوابق' }] : []),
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
        {summary?.canManage && (
          <button type="button" onClick={() => setActiveTab('admin', 'meet-reminders')} className={secondaryButtonClass}>
            <Settings2 className="w-4 h-4" /> تنظیمات
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setFromSeries(null);
            setEditing('new');
          }}
          className={primaryButtonClass}
        >
          <Plus className="w-4 h-4" /> جلسهٔ تازه
        </button>
      </PageHeader>

      <Tabs tabs={tabs} value={view} onChange={(v) => {
          setFollowFilter(null);
          setView(v);
        }} label="صورت‌جلسات" />

      {/* An action the person does not answer (a secretary's notification) is found in «پیگیری مصوبات». */}
      {view === 'mine' && <MyActionsView summary={summary} focusAction={focusAction} onOpenMeeting={openMeeting} onNotMine={() => setView('followup')} />}
      {view === 'meetings' && <MeetingsList filters={filters} onFilters={onFilters} onOpen={openMeeting} />}
      {view === 'series' && <SeriesListView onNewMeeting={newOfSeries} />}
      {view === 'desk' && (
        <DeskView
          onOpenMeeting={openMeeting}
          onFollowUp={(f) => {
            setFollowFilter(f);
            setView('followup');
          }}
        />
      )}
      {view === 'followup' && <FollowUpView key={followFilter ?? 'default'} summary={summary} focusAction={focusAction} initialFilter={followFilter} onOpenMeeting={openMeeting} />}
      {view === 'reports' && <ReportsView onOpenMeeting={openMeeting} />}
      {view === 'import' && summary?.canManage && <ImportView />}

      {openId && !editing && (
        <MeetingDetailModal
          id={openId}
          summary={summary}
          onClose={closeMeeting}
          onEdit={(m) => setEditing(m)}
          onNextInSeries={nextInSeries}
        />
      )}
      {editing && (
        <MeetingEditor
          meeting={editing === 'new' ? null : editing}
          series={editing === 'new' ? fromSeries : null}
          date={editing === 'new' ? newDate : undefined}
          onClose={() => {
            setNewDate('');
            setEditing(null);
            setFromSeries(null);
          }}
          onSaved={(id) => {
            setNewDate('');
            setEditing(null);
            setFromSeries(null);
            if (id === openId) return;
            openMeeting(id);
          }}
        />
      )}
    </div>
  );
};

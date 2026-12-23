import React from 'react';
import { PhoneCall, Settings2 } from 'lucide-react';
import { FOLLOW_UP_GROUPS, type FollowUpGroup, type FollowUpSummary, GROUP_LABELS } from '../../../shared/crm';
import { usePortal } from '../../context/PortalContext';
import { featureInPreview } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { secondaryButtonClass } from '../common/Modal';
import { PageHeader } from '../common/PageHeader';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { useFollowUps } from './followUpsStore';
import { CrmFreshness, FollowUpRow, GroupChip } from './parts';

const fa = toPersianDigits;
const box = 'bg-white p-4 sm:p-5 rounded-3xl border border-line/70 shadow-card space-y-2 min-w-0';

const Group: React.FC<{ group: FollowUpGroup; data: FollowUpSummary }> = ({ group, data }) => {
  const items = data.items.filter((i) => i.group === group);
  if (items.length === 0) return null;
  return (
    <section aria-label={GROUP_LABELS[group]} className={box}>
      <h2 className="flex items-center gap-2 text-sm font-black text-ink">{GROUP_LABELS[group]} <span className="text-xs font-bold text-muted">{fa(items.length)}</span></h2>
      <ul className="-mx-2">{items.map((i) => <FollowUpRow key={i.id} item={i} />)}</ul>
    </section>
  );
};

/** «پیگیری مشتریان»: what waits on this person in the CRM, and for a manager how many wait on their people. */
export const FollowUpsPage: React.FC = () => {
  const { setActiveTab, can, appSettings } = usePortal();
  const { data, loaded, stale } = useFollowUps();
  const nothing = data && data.items.length === 0;
  return (
    <div className="space-y-5">
      <PageHeader icon={<PhoneCall />} title="پیگیری مشتریان" description="پیگیری‌های باز شما در CRM، به ترتیب مهلت.">
        {data?.source === 'sample' && <span title="این ردیف‌ها ساختگی‌اند و فقط شما آن‌ها را می‌بینید." className="self-center px-2 py-0.5 rounded-full text-xs font-bold bg-violet-100 text-violet-800">نمونه</span>}
        {featureInPreview(appSettings, 'crmFollowUps') && <span className="self-center px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>}
        {can('settings.manage') && <button type="button" onClick={() => setActiveTab('admin', 'crm')} className={secondaryButtonClass} aria-label="تنظیم «پیگیری مشتریان»" title="تنظیم «پیگیری مشتریان»"><Settings2 className="w-4 h-4" /></button>}
      </PageHeader>

      {!loaded ? (
        <SkeletonRows rows={4} tall />
      ) : !data ? (
        <EmptyState
          icon={<PhoneCall />}
          title={stale ? 'فهرست پیگیری‌ها کهنه است' : 'هنوز چیزی از CRM خوانده نشده است'}
          hint={stale ? 'CRM مدتی است جواب نداده و فهرست قدیمی نشان داده نمی‌شود. تا وصل شدن دوباره، پیگیری‌ها را در خود CRM ببینید.' : 'پیگیری‌ها پس از وصل شدن CRM اینجا می‌آیند.'}
        />
      ) : (
        <>
          {nothing && (data.linked || data.team.length === 0) && (
            <EmptyState
              icon={<PhoneCall />}
              title={data.linked ? 'پیگیری بازی ندارید' : 'کاربر CRM شما به پرتال وصل نیست'}
              hint={data.linked ? 'هر چه در CRM به نام شما ثبت شود و مهلتش نزدیک باشد اینجا می‌آید.' : 'اگر در CRM کاربر دارید، از ادمین پرتال بخواهید آن را به نام شما وصل کند.'}
            />
          )}
          {!nothing && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {FOLLOW_UP_GROUPS.map((g) => <Group key={g} group={g} data={data} />)}
            </div>
          )}
          {data.team.length > 0 && (
            <section aria-label="همکاران من" className={box}>
              <h2 className="text-sm font-black text-ink">همکاران من</h2>
              <p className="text-xs text-muted">فقط تعداد؛ متن پیگیری‌ها را خود همکار می‌بیند.</p>
              <ul className="divide-y divide-line/60">
                {data.team.map((p) => (
                  <li key={p.employeeId} className="py-2.5 flex flex-wrap items-center gap-2">
                    <span className="flex-1 min-w-32 text-xs font-bold text-ink">{p.name}</span>
                    {FOLLOW_UP_GROUPS.filter((g) => p.counts[g] > 0).map((g) => <GroupChip key={g} group={g} count={p.counts[g]} />)}
                    {FOLLOW_UP_GROUPS.every((g) => p.counts[g] === 0) && <span className="text-xs text-muted">پیگیری بازی ندارد</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <CrmFreshness data={data} />
        </>
      )}
    </div>
  );
};

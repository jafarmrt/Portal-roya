import React, { useState } from 'react';
import { ChevronLeft, UserRoundCheck } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { formatDate, toPersianDigits } from '../../lib/jalali';
import { useMyOnboarding } from './onboardingStore';
import { OnboardingModal } from './OnboardingModal';

/**
 * «جامعه‌پذیری من» on the dashboard: a new colleague's own plan (how far along, what to confirm, what
 * comes next), and for anyone with an item in a colleague's plan, the items still theirs. Shown only
 * while there is something.
 */
export const MyOnboardingCard: React.FC = () => {
  const { currentUser, featureOn, notifications } = usePortal();
  const latest = notifications.find((n) => n.type === 'recruitment')?.id;
  const enabled = Boolean(currentUser) && featureOn('recruitment');
  const { data } = useMyOnboarding(enabled, `${currentUser?.id}:${latest}`);
  const [open, setOpen] = useState<string | null>(null);
  if (!enabled || !data || (!data.plan && data.tasks.length === 0)) return null;
  const { plan, tasks } = data;
  const percent = plan && plan.progress.total > 0 ? Math.round((plan.progress.done / plan.progress.total) * 100) : 0;
  return (
    <section className="bg-white border border-line/70 shadow-card rounded-3xl p-4 space-y-3" aria-labelledby="my-onboarding-title">
      <div className="flex items-center gap-2">
        <span className="p-1.5 bg-surface-strong text-brand-strong rounded-xl">
          <UserRoundCheck className="w-4 h-4" />
        </span>
        <h2 id="my-onboarding-title" className="text-sm font-black text-ink">
          {plan ? 'جامعه‌پذیری من' : 'کارهای جامعه‌پذیری همکاران'}
        </h2>
      </div>
      {plan && (
        <button type="button" onClick={() => setOpen(plan.id)} className="w-full text-right space-y-2 rounded-2xl p-2 hover:bg-surface">
          <div className="flex items-center gap-2 text-xs text-muted">
            <span className="flex-1">
              {toPersianDigits(plan.progress.done)} از {toPersianDigits(plan.progress.total)} گام · پایان دورهٔ آزمایشی {formatDate(plan.probationEnd)}
            </span>
            <ChevronLeft className="w-4 h-4 text-faint" />
          </div>
          <div className="h-2 rounded-full bg-surface-strong overflow-hidden" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="پیشرفت جامعه‌پذیری">
            <div className="h-full bg-brand" style={{ width: `${percent}%` }} />
          </div>
          {plan.toConfirm > 0 && (
            <p className="text-xs font-bold text-amber-800">{toPersianDigits(plan.toConfirm)} گام انجام شده و منتظر تأیید شماست.</p>
          )}
          {plan.next.length > 0 && (
            <ul className="text-xs text-ink space-y-0.5">
              {plan.next.map((n) => (
                <li key={n.id}>
                  {n.title} <span className="text-faint">· {formatDate(n.dueDate)}</span>
                </li>
              ))}
            </ul>
          )}
        </button>
      )}
      {tasks.length > 0 && (
        <ul className="space-y-1">
          {tasks.slice(0, 6).map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => setOpen(t.planId)} className={`w-full text-right flex items-center gap-2 px-2 py-2 rounded-xl hover:bg-surface ${t.overdue ? 'bg-danger-50' : ''}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-ink truncate">{t.title}</span>
                  <span className={`block text-xs ${t.overdue ? 'text-danger-700 font-bold' : 'text-muted'}`}>
                    {t.personName} · تا {formatDate(t.dueDate)}
                    {t.overdue && ' · عقب افتاده'}
                  </span>
                </span>
                <ChevronLeft className="w-4 h-4 text-faint shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <OnboardingModal id={open} onClose={() => setOpen(null)} />}
    </section>
  );
};

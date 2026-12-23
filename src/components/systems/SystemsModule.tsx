import React from 'react';
import { usePortal } from '../../context/PortalContext';
import { Edit, ExternalLink } from 'lucide-react';
import { secondaryButtonClass } from '../common/Modal';
import { SystemIcon } from './SystemIcon';
import { missingLinkMessage } from '../dashboard/QuickSystemsWidget';

export const SystemsModule: React.FC = () => {
  const { can, appSettings, systemHref, companyNetwork, setActiveTab } = usePortal();
  const isManager = can('systems.manage');
  const currentSystems = appSettings?.systems ?? [];

  return (
    <div className="space-y-6 animate-in fade-in duration-300" dir="rtl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-ink">سامانه‌های سازمانی</h2>
          <p className="text-sm text-muted mt-1">
            دسترسی سریع به نرم‌افزارها و سامانه‌های یکپارچه رویا طرح داخلی
          </p>
          {!companyNetwork && (
            <p className="text-xs text-amber-800 font-bold mt-1">شما از بیرون شرکت وصل شده‌اید؛ لینک‌ها به آدرس‌های اینترنتی سامانه‌ها می‌روند.</p>
          )}
        </div>
        {isManager && (
          <button type="button" onClick={() => setActiveTab('admin', 'systems')} className={`${secondaryButtonClass} self-start sm:self-auto`}>
            <Edit className="w-4 h-4" /> ویرایش سامانه‌ها
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {currentSystems.map((system) => {
          const link = systemHref(system);
          const ready = Boolean(link);
          return (
            <a
              key={system.id}
              href={ready ? link : undefined}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={!ready}
              onClick={(e) => { if (!ready) e.preventDefault(); }}
              className={`group block bg-white rounded-3xl p-6 border transition-all ${ready ? 'border-line hover:border-brand/40 hover:shadow-lg' : 'border-dashed border-line-strong opacity-70 cursor-not-allowed'}`}
            >
              <div className="flex items-start gap-4">
                <SystemIcon system={system} size="lg" className="group-hover:scale-110 transition-transform" />
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-ink group-hover:text-brand transition-colors">
                      {system.name}
                    </h3>
                    <ExternalLink className="w-4 h-4 text-subtle group-hover:text-brand transition-colors" />
                  </div>
                  <p className="text-xs text-muted mt-2 leading-relaxed">
                    {system.description}
                  </p>
                  {!ready && (
                    <p className="text-xs text-amber-700 font-bold mt-2">
                      {missingLinkMessage(system)}{isManager ? ' (آدرس‌ها را از «ویرایش سامانه‌ها» وارد کنید)' : ''}.
                    </p>
                  )}
                </div>
              </div>
            </a>
          );
        })}
      </div>
    </div>
  );
};

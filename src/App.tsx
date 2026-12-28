import React, { Suspense, useState } from 'react';
import { AlertCircle, Eye, Loader2, LogIn } from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import { PortalProvider, usePortal } from './context/PortalContext';
import { Header } from './components/Header';
import { Navigation } from './components/Navigation';
import { MobileBottomBar } from './components/common/MobileBottomBar';
import { GroupBar } from './components/menu/GroupBar';
import { PhoneBar } from './components/menu/PhoneBar';
import { Setup } from './components/Setup';
import { LoginModal, LoginPage } from './components/LoginPage';
import { ForcePasswordChangePage } from './components/ChangePasswordModal';
import { CompleteProfilePage } from './components/CompleteProfilePage';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { UpdateNotice } from './components/common/UpdateNotice';
import { SiteBanner } from './components/common/SiteBanner';
import { PushPrompt } from './components/notifications/DevicePush';
import { InstallApp } from './components/common/InstallApp';
import { VersionInfo } from './components/common/VersionInfo';
import { currentJalaliYear, toPersianDigits } from './lib/jalali';
import { useTabBadge } from './lib/tabBadge';
import { tabOn } from './lib/features';
import { mayOpen, moduleInfo, type ModuleId } from '../shared/modules';
import { MODULE_PAGES } from './modulePages';
import { KudosListener } from './components/online/KudosListener';
import { ThanksHost } from './components/thanks/ThanksHost';
import { useAppearance } from './lib/appearance';
import { useToastLimit } from './lib/toastLimit';
import { viewPortalAs } from './lib/viewAs';

const FullScreenLoader: React.FC<{ text: string }> = ({ text }) => (
  <div className="min-h-screen bg-page flex flex-col items-center justify-center gap-4" role="status">
    <Loader2 className="w-10 h-10 text-brand animate-spin" />
    <p className="text-muted font-medium text-sm">{text}</p>
  </div>
);

const ErrorScreen: React.FC<{ message: string }> = ({ message }) => (
  <div className="min-h-screen bg-page flex flex-col items-center justify-center p-6">
    <div role="alert" className="bg-white p-8 rounded-3xl shadow-sm border border-danger-300 max-w-md w-full text-center space-y-4">
      <div className="w-12 h-12 bg-brand-soft text-brand rounded-2xl flex items-center justify-center mx-auto">
        <AlertCircle className="w-6 h-6" />
      </div>
      <h2 className="text-lg font-bold text-ink">خطا در بارگذاری پرتال</h2>
      <p className="text-sm text-muted">{message}</p>
      <button onClick={() => window.location.reload()} className="w-full py-3 bg-action text-white font-bold rounded-xl mt-4 hover:bg-action-hover transition-colors">
        تلاش دوباره
      </button>
    </div>
  </div>
);

/** Shown to guests in place of a page that needs a signed-in user. */
const LoginRequired: React.FC<{ message: string }> = ({ message }) => {
  const { requestLogin } = usePortal();
  return (
    <div className="max-w-md mx-auto my-12 bg-white p-8 rounded-3xl border border-line text-center space-y-4">
      <div className="w-12 h-12 bg-brand-soft text-brand-strong rounded-2xl flex items-center justify-center mx-auto">
        <LogIn className="w-6 h-6" />
      </div>
      <p className="text-sm text-ink-soft leading-relaxed">{message}</p>
      <button onClick={() => requestLogin()} className="w-full py-3 bg-action hover:bg-action-hover text-white font-bold rounded-xl transition-colors">
        ورود به پرتال
      </button>
    </div>
  );
};

/** In place of a part of the portal that is not switched on yet (e.g. an old link to it). */
const NotAvailable: React.FC = () => {
  const { setActiveTab } = usePortal();
  return (
    <div className="max-w-md mx-auto my-12 bg-white p-8 rounded-3xl border border-line text-center space-y-4">
      <p className="text-sm text-ink-soft leading-relaxed">این بخش فعلاً در پرتال در دسترس نیست.</p>
      <button onClick={() => setActiveTab('dashboard')} className="w-full py-3 bg-action hover:bg-action-hover text-white font-bold rounded-xl transition-colors">
        رفتن به داشبورد
      </button>
    </div>
  );
};

/** The page itself, for whoever may open it (shared/modules.ts); a visitor is asked to sign in. */
const ModulePage: React.FC<{ id: ModuleId }> = ({ id }) => {
  const { isGuest, isAdmin, can, appSettings } = usePortal();
  if (!mayOpen(id, { isGuest, isAdmin, can, guestDirectory: Boolean(appSettings?.guestDirectory) })) {
    const { access, guestNote } = moduleInfo(id);
    if (isGuest && access === 'directory') return <LoginRequired message="دفتر تلفن و اطلاعات همکاران فقط برای کاربران واردشده نمایش داده می‌شود." />;
    return isGuest && guestNote ? <LoginRequired message={guestNote} /> : <NotAvailable />;
  }
  const Page = MODULE_PAGES[id];
  return <Page />;
};

/** Reminds guests they are reading in view-only mode. */
const GuestBanner: React.FC = () => {
  const { requestLogin } = usePortal();
  return (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900" role="status">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>شما به صورت مهمان در حال مشاهدهٔ پرتال هستید. برای ثبت نظر، رأی، تبریک و دیدن اعلان‌های خود وارد شوید.</span>
        <button onClick={() => requestLogin()} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-action text-white font-bold hover:bg-action-hover">
          <LogIn className="w-3.5 h-3.5" /> ورود
        </button>
      </div>
    </div>
  );
};

/** While an administrator looks at the portal as an ordinary colleague: what that means, and the way back. */
const ColleagueViewBanner: React.FC = () => (
  <div className="bg-sky-50 border-b border-sky-200 text-sky-950" role="status">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="flex items-start gap-2 leading-relaxed">
        <Eye className="w-4 h-4 mt-0.5 shrink-0 text-sky-700" />
        پرتال را مثل یک همکار عادی می‌بینید: بدون بخش‌های «پیش‌نمایش» و بدون دسترسی ادمین. کارهای خودتان سر جایشان‌اند و هر چه ثبت کنید واقعی است.
      </span>
      <button type="button" onClick={() => void viewPortalAs('self')} className="px-3 py-2 rounded-lg bg-action text-white font-bold hover:bg-action-hover">
        بازگشت به دید ادمین
      </button>
    </div>
  </div>
);

const MainContent: React.FC = () => {
  const { activeTab, isSetupComplete, authChecked, currentUser, isGuest, appSettings, isLoading, error, notifications, featureOn } = usePortal();
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  // «منوی تازه»: fixed groups on a computer and five places at the bottom of a phone, in place of the old bars.
  const groupedMenu = featureOn('myWork');
  useTabBadge(notifications.filter((n) => !n.isRead).length);

  if (!authChecked) return <FullScreenLoader text="در حال اتصال به پرتال..." />;
  if (error && isSetupComplete === null) return <ErrorScreen message={error} />;
  if (isSetupComplete === false) return <Setup />;
  if (!currentUser && !isGuest) {
    return (
      <>
        <LoginPage />
        <UpdateNotice />
      </>
    );
  }
  if (currentUser?.mustChangePassword) return <ForcePasswordChangePage />;
  if (currentUser?.needsProfile) return <CompleteProfilePage />;
  // Keep the page on screen while it reloads after signing in or out.
  if (isLoading && !appSettings) return <FullScreenLoader text="در حال دریافت اطلاعات پرتال..." />;
  if (error) return <ErrorScreen message={error} />;

  return (
    <div className="min-h-screen bg-page text-ink flex flex-col font-sans pb-16 lg:pb-0" dir="rtl">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:right-2 focus:z-50 bg-white px-3 py-2 rounded-lg shadow">
        پرش به محتوای اصلی
      </a>

      <Header onToggleMobileNav={groupedMenu ? undefined : () => setIsMobileNavOpen(!isMobileNavOpen)} isMobileNavOpen={isMobileNavOpen} />
      {groupedMenu ? <GroupBar /> : <Navigation isMobileNavOpen={isMobileNavOpen} onCloseMobileNav={() => setIsMobileNavOpen(false)} />}
      {isGuest && <GuestBanner />}
      {currentUser?.asColleague && <ColleagueViewBanner />}
      <SiteBanner />
      <PushPrompt />

      <main id="main" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <ErrorBoundary resetKey={activeTab}>
          <Suspense fallback={<div className="py-20 flex justify-center"><Loader2 className="w-8 h-8 text-red-600 animate-spin" /></div>}>
            {tabOn(appSettings, activeTab) ? (
              // Each part of the portal fades in softly when you move to it.
              <div key={activeTab} className="page-enter">
                <ModulePage id={activeTab} />
              </div>
            ) : (
              <NotAvailable />
            )}
          </Suspense>
        </ErrorBoundary>
      </main>

      {groupedMenu ? <PhoneBar /> : <MobileBottomBar />}
      {currentUser && featureOn('onlineColleagues') && <KudosListener emojis={appSettings?.kudosEmojis ?? []} />}
      {currentUser && featureOn('recognition') && <ThanksHost userId={currentUser.id} />}
      {isGuest && <LoginModal />}
      <UpdateNotice page={activeTab} />

      <footer className="bg-surface text-muted border-t border-line py-6 mt-12 text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-right">
          <div>
            <span className="font-bold text-ink">شرکت رویا طرح داخلی (ROYA Surface Center)</span>
            <p className="text-xs text-muted mt-0.5">پرتال اطلاع‌رسانی، اخبار، اطلاعیه‌ها و ارتباط همکاران</p>
          </div>
          <div className="flex flex-col items-center sm:items-end gap-1 text-xs text-muted">
            <span>© {toPersianDigits(currentJalaliYear())}</span>
            <VersionInfo />
            <InstallApp />
          </div>
        </div>
      </footer>
    </div>
  );
};

/** Keeps the page's look in step with the person's choice (and the device, for «مثل دستگاه»). */
const AppearanceSync: React.FC = () => {
  useAppearance();
  return null;
};

/** At most a few short messages on screen at once (src/lib/toastLimit.ts). */
const ToastLimit: React.FC = () => {
  useToastLimit();
  return null;
};

export default function App() {
  return (
    <ErrorBoundary fullScreen>
      <PortalProvider>
        <Toaster position="bottom-left" containerClassName="portal-toaster" toastOptions={{ style: { background: '#333', color: '#fff', fontFamily: 'inherit' } }} />
        <ToastLimit />
        <AppearanceSync />
        <MainContent />
      </PortalProvider>
    </ErrorBoundary>
  );
}

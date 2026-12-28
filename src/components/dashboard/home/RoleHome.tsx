import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { EMPTY_HOME, HOME_ROWS, homeCard, type HomeCardId, homeOf, homeRows, roleCards } from '../../../../shared/homeCards';
import { mayPin } from '../../../../shared/modules';
import { usePortal } from '../../../context/PortalContext';
import { HOME_CARD_VIEWS } from '../../../homeCards';
import { cardFeatureOn } from '../../../lib/features';
import { InstallInvite } from '../../common/InstallApp';
import { MyWeekCard } from '../../daystart/MyWeekCard';
import { EventStrip } from '../EventStrip';
import { FeatureIntroCard } from '../FeatureIntroCard';
import { PinnedModal, PinnedPages } from '../PinnedPages';
import { WelcomeHero } from '../WelcomeHero';
import { ArrangeHomeModal } from './ArrangeHomeModal';
import { HeroOccasions } from './HeroOccasions';
import type { HomeStatus } from './HomeCard';

const SPAN = { 2: 'lg:col-span-2', 3: 'lg:col-span-3', 4: 'lg:col-span-4', 6: 'lg:col-span-6' } as const;
const MORE_KEY = 'roya-portal:home-more';
const moreWasOpen = () => {
  try {
    return localStorage.getItem(MORE_KEY) === '1';
  } catch {
    return false;
  }
};

/** How long the page holds the lower rows back for a card that has not answered. */
const PATIENCE_MS = 2500;

type Statuses = Partial<Record<HomeCardId, HomeStatus>>;

/** Asks a card how it stands, whether or not it is on the page now, so the page knows its rows before it draws them. */
const Probe: React.FC<{ id: HomeCardId; onStatus: (id: HomeCardId, status: HomeStatus) => void }> = ({ id, onStatus }) => {
  const { isLoaded } = usePortal();
  const { useStatus, needs } = HOME_CARD_VIEWS[id];
  const now = useStatus();
  const status = now === 'filled' || !needs || needs.every(isLoaded) ? now : 'loading';
  useLayoutEffect(() => onStatus(id, status), [id, status, onStatus]);
  return null;
};

/**
 * The home page of a role («خانهٔ تازه بر اساس نقش»). Its cards come from one library (shared/homeCards.ts) in three
 * layers: the organisation's, the role's and the person's own. Work stands above news, a card with nothing in
 * it folds into one line, and past the first rows the rest waits behind «کارت‌های بیشتر», so the page stays
 * about a screen and a half.
 */
export const RoleHome: React.FC = () => {
  const { currentUser, appSettings, featureOn } = usePortal();
  const [dialog, setDialog] = useState<'arrange' | 'pin' | null>(null);
  const [statuses, setStatuses] = useState<Statuses>({});
  const [opened, setOpened] = useState<HomeCardId[]>([]);
  const [more, setMoreState] = useState(moreWasOpen);
  const setMore = (open: boolean) => {
    setMoreState(open);
    try {
      localStorage.setItem(MORE_KEY, open ? '1' : '0');
    } catch {
      // Without storage it is closed again on the next visit.
    }
  };
  const onStatus = useCallback((id: HomeCardId, status: HomeStatus) => setStatuses((s) => (s[id] === status ? s : { ...s, [id]: status })), []);

  const dayStart = featureOn('dayStart');
  const home = appSettings?.home;
  const on = useCallback((id: string) => appSettings?.dashboardCards?.[id] !== false && cardFeatureOn(appSettings, id), [appSettings]);
  const offered = useCallback(
    (id: HomeCardId) => {
      const { feature } = homeCard(id);
      // With «شروع روز» on, the day's mood is part of the welcome.
      return on(id) && (!feature || featureOn(feature)) && !(id === 'mood' && dayStart);
    },
    [on, featureOn, dayStart],
  );
  const { base, shown } = useMemo(() => {
    const choice = { layouts: home?.layouts ?? {}, fixed: home?.fixed ?? [], roles: [...(currentUser?.orgRoles ?? [])].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)), offered };
    return { base: roleCards(choice), shown: homeOf({ ...choice, mine: home?.mine ?? EMPTY_HOME }).shown };
  }, [home, currentUser?.orgRoles, offered]);

  const cards = shown.filter((id) => homeCard(id).size < 3);
  const standing = (id: HomeCardId) => statuses[id] ?? 'loading';
  // The rows are laid out once every card has said how it stands, so nothing moves under the person's hand.
  const waiting = cards.some((id) => standing(id) === 'loading');
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => setSettled(true), waiting ? PATIENCE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [settled, waiting]);
  const fixed = home?.fixed ?? [];
  const rows = homeRows(cards.filter((id) => standing(id) === 'filled' || (standing(id) === 'loading' && fixed.includes(id))));
  const folded = cards.filter((id) => standing(id) === 'empty');
  const unfolded = folded.filter((id) => opened.includes(id));
  const visible = home?.rows ?? HOME_ROWS.default;
  const later = rows.slice(visible);
  const mood = on('mood') && dayStart;

  // One grid, not one per row: a card that moves to another row keeps what is being typed in it.
  const draw = (list: typeof rows) => (
    <div className="grid grid-cols-1 lg:grid-cols-6 gap-4">
      {list.flat().map(({ id, span }) => {
        const { Card } = HOME_CARD_VIEWS[id];
        return (
          <div key={id} data-card={id} className={`min-w-0 empty:hidden ${SPAN[span]} [&>*]:h-full`}>
            <Card />
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-4 [&>*:empty]:hidden">
      {shown.map((id) => (
        <Probe key={id} id={id} onStatus={onStatus} />
      ))}
      <WelcomeHero compact canArrange onArrange={() => setDialog('arrange')} mood={mood}>
        <HeroOccasions celebrations={on('anniversary')} />
      </WelcomeHero>
      {featureOn('myWork') && <PinnedPages quiet />}
      <EventStrip />

      {settled ? (
        draw(rows.slice(0, visible))
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4" aria-busy="true" aria-label="در حال بارگذاری">
          <div className="skeleton rounded-3xl h-64 lg:col-span-2" />
          <div className="skeleton rounded-3xl h-64" />
        </div>
      )}

      {settled && (folded.length > 0 || later.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {folded.map((id) => {
            const isOpen = opened.includes(id);
            const { empty, label } = homeCard(id);
            return (
              <button
                key={id}
                type="button"
                aria-expanded={isOpen}
                title={`باز کردن ${label}`}
                onClick={() => setOpened((o) => (isOpen ? o.filter((x) => x !== id) : [...o, id]))}
                className="inline-flex items-center gap-1.5 px-3 min-h-9 rounded-full bg-white border border-line text-xs text-muted hover:text-ink hover:border-line-strong transition-colors"
              >
                {empty} {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              </button>
            );
          })}
          {later.length > 0 && (
            <button
              type="button"
              aria-expanded={more}
              onClick={() => setMore(!more)}
              className="ms-auto min-w-0 inline-flex items-center gap-1.5 px-3 min-h-9 rounded-full text-xs font-bold text-brand-strong hover:bg-brand-soft transition-colors"
            >
              <span className="truncate">{more ? 'بستن کارت‌های بیشتر' : `کارت‌های بیشتر: ${later.flat().map((c) => homeCard(c.id).label).join('، ')}`}</span>
              <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${more ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      )}
      {settled && unfolded.length > 0 && draw(homeRows(unfolded))}
      {settled && more && draw(later)}

      {/* Once in a while: the person's own last week, installing on a phone, and a new part of the portal */}
      {mood && <MyWeekCard />}
      <InstallInvite />
      <FeatureIntroCard />
      {settled && shown.includes('news') && standing('news') === 'filled' && <NewsCard />}
      {dialog === 'arrange' && (
        <ArrangeHomeModal base={base} shown={shown} offered={offered} onPin={featureOn('myWork') ? () => setDialog('pin') : undefined} onClose={() => setDialog(null)} />
      )}
      {dialog === 'pin' && <PinnedModal chosen={(appSettings?.pinnedPages ?? []).filter(mayPin)} onClose={() => setDialog(null)} />}
    </div>
  );
};

const NewsCard = HOME_CARD_VIEWS.news.Card;

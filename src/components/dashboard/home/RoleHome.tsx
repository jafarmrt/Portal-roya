import React, { useCallback, useMemo, useState } from 'react';
import { EMPTY_HOME, HOME_ROWS, homeCard, type HomeCardId, homeOf, roleCards } from '../../../../shared/homeCards';
import { mayPin } from '../../../../shared/modules';
import { usePortal } from '../../../context/PortalContext';
import { HOME_CARD_VIEWS } from '../../../homeCards';
import { cardFeatureOn } from '../../../lib/features';
import { InstallInvite } from '../../common/InstallApp';
import { MyWeekCard } from '../../daystart/MyWeekCard';
import { TodayWorkCard } from '../../work/TodayWorkCard';
import { EventStrip } from '../EventStrip';
import { FeatureIntroCard } from '../FeatureIntroCard';
import { PinnedModal, PinnedPages } from '../PinnedPages';
import { WelcomeHero } from '../WelcomeHero';
import { ArrangeHomeModal } from './ArrangeHomeModal';
import { CardRows, useStanding } from './CardRows';
import { HeroOccasions } from './HeroOccasions';

const NewsCard = HOME_CARD_VIEWS.news.Card;
/** The thin strip of news under everything, while there is some. */
const News: React.FC = () => (useStanding('news') === 'filled' ? <NewsCard /> : null);

/**
 * The home page of a role («خانهٔ تازه بر اساس نقش»). Its cards come from one library (shared/homeCards.ts) in three
 * layers: the organisation's, the role's and the person's own. Work stands above news, a card with nothing in
 * it folds into one line, and past the first rows the rest waits behind «کارت‌های بیشتر», so the page stays
 * about a screen and a half.
 */
export const RoleHome: React.FC = () => {
  const { currentUser, appSettings, featureOn } = usePortal();
  const [dialog, setDialog] = useState<'arrange' | 'pin' | null>(null);

  const dayStart = featureOn('dayStart');
  const deskOn = featureOn('myDesk');
  const home = appSettings?.home;
  const on = useCallback((id: string) => appSettings?.dashboardCards?.[id] !== false && cardFeatureOn(appSettings, id), [appSettings]);
  const offered = useCallback(
    (id: HomeCardId) => {
      const { feature } = homeCard(id);
      // With «شروع روز» on, the day's mood is part of the welcome; with «میز من» on, what waits is there.
      return on(id) && (!feature || featureOn(feature)) && !(id === 'mood' && dayStart) && !(id === 'myTasks' && deskOn);
    },
    [on, featureOn, dayStart, deskOn],
  );
  const { base, shown } = useMemo(() => {
    const choice = { layouts: home?.layouts ?? {}, fixed: home?.fixed ?? [], roles: [...(currentUser?.orgRoles ?? [])].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)), offered };
    return { base: roleCards(choice), shown: homeOf({ ...choice, mine: home?.mine ?? EMPTY_HOME }).shown };
  }, [home, currentUser?.orgRoles, offered]);
  const mood = on('mood') && dayStart;

  return (
    <div className="flex flex-col gap-4 [&>*:empty]:hidden">
      <WelcomeHero compact canArrange onArrange={() => setDialog('arrange')} mood={mood}>
        <HeroOccasions celebrations={on('anniversary')} />
      </WelcomeHero>
      {deskOn && <TodayWorkCard />}
      {featureOn('myWork') && <PinnedPages quiet />}
      <EventStrip />

      <CardRows cards={shown.filter((id) => homeCard(id).size < 3)} fixed={home?.fixed} visible={home?.rows ?? HOME_ROWS.default} />

      {/* Once in a while: the person's own last week, installing on a phone, and a new part of the portal */}
      {mood && <MyWeekCard />}
      <InstallInvite />
      <FeatureIntroCard />
      {shown.includes('news') && <News />}
      {dialog === 'arrange' && (
        <ArrangeHomeModal base={base} shown={shown} offered={offered} onPin={featureOn('myWork') ? () => setDialog('pin') : undefined} onClose={() => setDialog(null)} />
      )}
      {dialog === 'pin' && <PinnedModal chosen={(appSettings?.pinnedPages ?? []).filter(mayPin)} onClose={() => setDialog(null)} />}
    </div>
  );
};

import React, { useMemo } from 'react';
import { DESK_CARDS, deskCards, homeCard, type HomeCardId } from '../../../shared/homeCards';
import { usePortal } from '../../context/PortalContext';
import { cardFeatureOn } from '../../lib/features';
import { CardRows } from '../dashboard/home/CardRows';
import { TodayCard } from '../dashboard/home/TodayCard';

/** The notice board stays on the first page, with the rest of the organisation's news. */
const DeskToday: React.FC = () => <TodayCard board={false} />;
const VIEWS = { today: DeskToday };

/**
 * «میز من», the first tab of «کار من»: the person's work in the cards of the home page's library, those of their
 * roles among them (shared/homeCards.ts, `deskCards`).
 */
export const DeskView: React.FC = () => {
  const { currentUser, appSettings, featureOn } = usePortal();
  const roles = currentUser?.orgRoles;
  const cards = useMemo(
    () =>
      deskCards({
        roles: [...(roles ?? [])].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)),
        // The state of a unit is read with the same list as the rest of this page.
        offered: (id: HomeCardId) => {
          const { feature } = homeCard(id);
          return cardFeatureOn(appSettings, id) && (!feature || id === 'unit' || featureOn(feature));
        },
      }),
    [roles, appSettings, featureOn],
  );
  return (
    <div className="flex flex-col gap-4">
      <CardRows cards={cards} stay={DESK_CARDS} views={VIEWS} />
    </div>
  );
};

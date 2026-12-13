import React, { useEffect } from 'react';
import { usePortal } from '../../../context/PortalContext';
import { WHEEL_SPIN_MS } from '../../../../shared/specialEvents';
import type { EventView } from '../types';
import { useCelebrate, useStageFx } from './StageFx';

// A colleague's own good news on their own phone: a right answer in «مسابقهٔ همه» or «این بچه کیه؟», their
// name on the wheel, an envelope with their name in it, a championship. The page celebrates with them,
// lightly, and once for each.

const STORE = 'portal:event-cheered';

function remembered(key: string) {
  try {
    return (JSON.parse(localStorage.getItem(STORE) ?? '[]') as string[]).includes(key);
  } catch {
    return false;
  }
}

function remember(key: string) {
  try {
    const keys = JSON.parse(localStorage.getItem(STORE) ?? '[]') as string[];
    localStorage.setItem(STORE, JSON.stringify([...keys.filter((k) => k !== key), key].slice(-40)));
  } catch {
    // Without storage it is celebrated again at the next visit; no harm.
  }
}

export const MyGoodNews: React.FC<{ view: EventView }> = ({ view }) => {
  const { currentUser } = usePortal();
  const { celebrate } = useStageFx();
  const me = currentUser?.id;

  // Seen as it happens: the answer was just shown and mine was the right one.
  const quiz = view.quiz.current;
  useCelebrate(quiz?.revealed && quiz.myChoice !== null && quiz.myChoice === quiz.correct ? `quiz:${quiz.id}` : null, 'reveal', { y: 0.35 });
  const kid = view.kid.current;
  useCelebrate(kid?.revealed && kid.myPick && kid.myPick === kid.ownerId ? `kid:${kid.id}` : null, 'reveal', { y: 0.35 });

  // News that stays on the page (so it could be met again at every visit): celebrated once on this device.
  const spin = view.wheel.spins.at(-1);
  const award = view.awards.find((a) => a.stage === 'revealed' && a.winnerId && a.winnerId === me);
  const title = view.competitions.find((c) => c.champion && c.entries.some((e) => e.id === c.champion && me && e.members.includes(me)));
  const wheelKey = spin && me && spin.winnerId === me && !spin.absent ? `wheel:${spin.id}` : null;
  const awardKey = award ? `award:${award.id}` : null;
  const titleKey = title ? `champion:${title.id}:${title.champion}` : null;
  useEffect(() => {
    if (wheelKey && spin && !remembered(wheelKey)) {
      // The hall sees the name when the wheel stops; the phone waits for the same moment.
      const wait = new Date(spin.at).getTime() + WHEEL_SPIN_MS - new Date(view.serverNow).getTime();
      if (wait < 60_000) {
        remember(wheelKey);
        celebrate('wheel', { delayMs: Math.max(0, wait), y: 0.35 });
      }
    }
    if (awardKey && !remembered(awardKey)) {
      remember(awardKey);
      celebrate('award', { delayMs: 2500, y: 0.35 });
    }
    if (titleKey && !remembered(titleKey)) {
      remember(titleKey);
      celebrate('champion', { y: 0.35 });
    }
  }, [wheelKey, awardKey, titleKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
};

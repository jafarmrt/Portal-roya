import type { CheerKind, EffectsLevel } from '../../../../shared/specialEvents';

// What a celebration is made of, worked out before anything is drawn: a list of steps (a cannon of paper
// pieces from a corner, a rocket to a point of the sky, a rain of gold…) each with its moment. The engine
// (engine.ts) only plays the list, so what a celebration does can be read, and tried, here.

/** The moments the screens celebrate by themselves, and the ones an organizer fires from the remote. */
export type CelebrationKind = 'champion' | 'award' | 'wheel' | 'match' | 'reveal' | 'board' | CheerKind;

export type Palette = 'yalda' | 'gold' | 'festive' | 'red' | 'green' | 'pink' | 'white';
export type RocketStyle = 'peony' | 'ring' | 'willow' | 'seeds';

/** Places are parts of the screen: x from 0 (left) to 1 (right), y from 0 (top) to 1 (bottom). */
export type FxStep =
  | { at: number; type: 'cannon'; side: 'left' | 'right'; count: number; power: number; palette: Palette }
  | { at: number; type: 'rocket'; x: number; y: number; style: RocketStyle; palette: Palette; size?: number }
  | { at: number; type: 'rain'; duration: number; rate: number; pieces: 'confetti' | 'gold' | 'seeds' }
  | { at: number; type: 'sparkle'; x: number; y: number; count: number; spread: number }
  | { at: number; type: 'fountain'; x: number; count: number; pieces: 'seeds' | 'gold' };

export interface CelebrationOptions {
  /** The side of the screen the winner is on (a match on stage). */
  side?: 'left' | 'right';
  /** Where the winner's picture is, for the stars around it. */
  x?: number;
  y?: number;
}

const ROCKET_STYLES: RocketStyle[] = ['peony', 'ring', 'willow', 'peony', 'seeds'];
const ROCKET_PALETTES: Palette[] = ['gold', 'red', 'green', 'pink', 'white'];

/** A celebration lasts at least this long, however short the organizers set it. */
const MIN_MS = 2500;

/**
 * The steps of a celebration, in time order. `sec` is how long the organizers want a winner celebrated;
 * the small moments (a match won, a photo revealed) are shorter whatever it says. With the effects off
 * there is nothing to play.
 */
export function celebrationPlan(kind: CelebrationKind, level: EffectsLevel, sec: number, options: CelebrationOptions = {}, random: () => number = Math.random): FxStep[] {
  if (level === 'off') return [];
  const full = level === 'full';
  const steps: FxStep[] = [];
  const between = (min: number, max: number) => min + random() * (max - min);
  const total = Math.max(MIN_MS, sec * 1000) * (full ? 1 : 0.7);
  const cx = options.x ?? 0.5;
  const cy = options.y ?? 0.45;

  const cannons = (at: number, count: number, power = 1, palette: Palette = 'yalda', side?: 'left' | 'right') => {
    const each = Math.round(count * (full ? 1 : 0.55));
    if (side !== 'right') steps.push({ at, type: 'cannon', side: 'left', count: each, power, palette });
    if (side !== 'left') steps.push({ at, type: 'cannon', side: 'right', count: each, power, palette });
  };
  /**
   * Rockets from `from` to `until`, one every `gap` or so, each to its own place in the upper sky. With
   * `sides` they burst left and right of the middle in turn, where the winner's picture is not.
   */
  const rockets = (from: number, until: number, gap: [number, number], area: [number, number] | 'sides' = [0.1, 0.9], size = 1) => {
    let n = Math.floor(random() * ROCKET_STYLES.length);
    for (let at = from; at < until; at += between(...gap)) {
      const sides = area === 'sides';
      const x = sides ? (n % 2 === 0 ? between(0.07, 0.27) : between(0.73, 0.93)) : between(...area);
      steps.push({ at: Math.round(at), type: 'rocket', x, y: sides ? between(0.14, 0.34) : between(0.16, 0.42), style: ROCKET_STYLES[n % ROCKET_STYLES.length], palette: ROCKET_PALETTES[n % ROCKET_PALETTES.length], size });
      n += 1;
    }
  };
  /** Stars that twinkle here and there, for the calm level where no rocket flies. */
  const twinkles = (from: number, until: number, gap: number) => {
    for (let at = from; at < until; at += gap) steps.push({ at: Math.round(at), type: 'sparkle', x: between(0.12, 0.88), y: between(0.12, 0.6), count: 8, spread: 0.08 });
  };

  switch (kind) {
    case 'champion': {
      steps.push({ at: 0, type: 'sparkle', x: cx, y: cy, count: 26, spread: 0.2 });
      cannons(250, 110, 1.1);
      cannons(1150, 80, 0.9, 'gold');
      for (let at = 4200; at < total - 2500; at += 3600) cannons(at, 60, 1, at % 7200 < 3600 ? 'festive' : 'yalda');
      steps.push({ at: 500, type: 'rain', duration: total - 500, rate: full ? 14 : 8, pieces: 'gold' });
      if (full) {
        rockets(600, total - 1800, [520, 900], 'sides');
        // The last volley: three on each side at once.
        [0.07, 0.19, 0.31, 0.69, 0.81, 0.93].forEach((x, i) => steps.push({ at: Math.round(total - 1500 + i * 90), type: 'rocket', x, y: between(0.16, 0.36), style: i % 2 ? 'willow' : 'peony', palette: ROCKET_PALETTES[i % ROCKET_PALETTES.length] }));
      } else {
        twinkles(900, total - 800, 1100);
      }
      break;
    }
    case 'award': {
      steps.push({ at: 0, type: 'sparkle', x: cx, y: cy, count: 30, spread: 0.2 });
      cannons(200, 90, 1, 'gold');
      cannons(1500, 55, 0.9, 'yalda');
      steps.push({ at: 300, type: 'rain', duration: total - 300, rate: full ? 11 : 7, pieces: 'gold' });
      if (full) rockets(800, total * 0.85, [800, 1300], 'sides');
      else twinkles(1000, total - 800, 1300);
      break;
    }
    case 'wheel': {
      const length = Math.min(total, 8000);
      steps.push({ at: 0, type: 'sparkle', x: cx, y: cy, count: 22, spread: 0.18 });
      cannons(100, 95, 1.05, 'festive');
      cannons(1000, 60, 0.9, 'yalda');
      steps.push({ at: 200, type: 'rain', duration: length - 200, rate: full ? 16 : 9, pieces: 'confetti' });
      if (full) rockets(500, Math.min(length - 1500, 4500), [700, 1100], 'sides');
      break;
    }
    case 'match': {
      // The paper comes from the winner's side of the screen.
      steps.push({ at: 0, type: 'sparkle', x: cx, y: cy, count: 18, spread: 0.14 });
      cannons(100, 85, 1.05, 'yalda', options.side);
      cannons(800, 50, 0.9, 'gold', options.side);
      if (full) {
        // Small ones, high up: the players' faces fill the middle of this scene.
        const area: [number, number] | 'sides' = options.side === 'left' ? [0.06, 0.3] : options.side === 'right' ? [0.7, 0.94] : 'sides';
        rockets(400, 2000, [600, 800], area, 0.55);
      }
      break;
    }
    case 'reveal': {
      steps.push({ at: 0, type: 'sparkle', x: cx, y: cy, count: 24, spread: 0.18 });
      cannons(150, 38, 0.85, 'yalda');
      break;
    }
    case 'board': {
      steps.push({ at: 0, type: 'rain', duration: Math.min(total, 5000), rate: full ? 10 : 6, pieces: 'gold' });
      twinkles(300, Math.min(total, 4500), 900);
      break;
    }
    case 'confetti': {
      cannons(0, 100, 1.1, 'festive');
      cannons(650, 80, 1, 'yalda');
      cannons(1300, 60, 0.9, 'festive');
      steps.push({ at: 100, type: 'rain', duration: 4500, rate: full ? 18 : 10, pieces: 'confetti' });
      break;
    }
    case 'fireworks': {
      // Asked for by name, so rockets fly on the calm level too: fewer of them.
      rockets(0, full ? 7000 : 4500, full ? [330, 600] : [800, 1200]);
      break;
    }
    case 'seeds': {
      steps.push({ at: 0, type: 'fountain', x: 0.5, count: full ? 90 : 50, pieces: 'seeds' });
      steps.push({ at: 700, type: 'fountain', x: 0.3, count: full ? 50 : 28, pieces: 'seeds' });
      steps.push({ at: 900, type: 'fountain', x: 0.7, count: full ? 50 : 28, pieces: 'seeds' });
      steps.push({ at: 300, type: 'rain', duration: 5000, rate: full ? 14 : 8, pieces: 'seeds' });
      if (full) {
        steps.push({ at: 1500, type: 'rocket', x: 0.3, y: 0.3, style: 'seeds', palette: 'red' });
        steps.push({ at: 2100, type: 'rocket', x: 0.7, y: 0.26, style: 'seeds', palette: 'red' });
      }
      break;
    }
    case 'gold': {
      steps.push({ at: 0, type: 'rain', duration: 7000, rate: full ? 24 : 13, pieces: 'gold' });
      steps.push({ at: 200, type: 'fountain', x: 0.5, count: full ? 60 : 34, pieces: 'gold' });
      twinkles(200, 6500, full ? 500 : 900);
      break;
    }
  }
  return steps.sort((a, b) => a.at - b.at);
}

/** When the last step of a plan starts (a rain also lasts its length), in ms. */
export function planLength(steps: FxStep[]) {
  return steps.reduce((max, s) => Math.max(max, s.at + (s.type === 'rain' ? s.duration : 0)), 0);
}

/** The celebrations that open with the fanfare; the small ones get the short shimmer. */
export const FANFARE_KINDS: CelebrationKind[] = ['champion', 'award', 'wheel'];

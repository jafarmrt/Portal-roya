import React, { useId } from 'react';
import type { MedalKind } from '../../../shared/eventHonors';
import type { EventTheme } from '../../../shared/specialEvents';
import { toPersianDigits } from '../../lib/jalali';

// The badges of special events, drawn as medals: gold, silver or bronze by place, and a sign for what
// was won: a pomegranate for the games of Yalda (a cup at other events), a star for a title («ترین‌ها»)
// and a laurel with the place for the overall winners.

/** Light, middle, dark and lettering of each metal. */
const METALS = [
  ['#fff3c4', '#f0c24b', '#a8740f', '#6b4604'],
  ['#ffffff', '#cfd6df', '#7f8a99', '#434c59'],
  ['#ffe3cc', '#d8925c', '#8f4f22', '#552c0e'],
] as const;
/** The enamel behind each sign, light to dark. */
const ENAMEL: Record<MedalKind, readonly [string, string]> = {
  game: ['#c3203a', '#6d0c1e'],
  title: ['#2c4a86', '#141f45'],
  overall: ['#1f7a5c', '#0b3d2e'],
};
const PLACES = ['اول', 'دوم', 'سوم'];

/** Points on a circle round the medal's middle, for the scalloped edge, the star and the laurel. */
const at = (radius: number, angle: number) => [40 + radius * Math.cos(angle), 40 + radius * Math.sin(angle)].map((n) => Number(n.toFixed(1)));
const EDGE = Array.from({ length: 20 }, (_, i) => at(33, (i / 20) * 2 * Math.PI));
const STAR = Array.from({ length: 10 }, (_, i) => at(i % 2 ? 7.5 : 17, -Math.PI / 2 + (i * Math.PI) / 5).join(' ')).join('L');
const LAUREL = [-1, 1].flatMap((side) =>
  Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI / 2 - side * (0.2 + i * 0.42);
    return { at: at(18, angle), turn: Math.round((angle * 180) / Math.PI - side * 22) };
  }),
);
const SEEDS = [[40, 35.5], [35.5, 38.5], [44.5, 38.5], [40, 41], [35.7, 44], [44.3, 44], [40, 47]];

const Pomegranate: React.FC<{ metal: string; inside: string }> = ({ metal, inside }) => (
  <>
    <path fill={metal} d="M40 25c-2-1-5-1-7.5-4.5 3 .8 4.2.4 5-1.2.8 1.2 1.7 1.8 2.5 1.8s1.7-.6 2.5-1.8c.8 1.6 2 2 5 1.2C45 24 42 24 40 25Z" />
    <path fill={metal} d="M40 24.5c10.5 0 17 6.8 17 15.5S50 56 40 56 23 48.7 23 40s6.5-15.5 17-15.5Z" />
    <circle cx="40" cy="41" r="9.6" fill={inside} />
    {SEEDS.map(([x, y]) => (
      <ellipse key={`${x},${y}`} cx={x} cy={y} rx="1.9" ry="2.4" fill="#ff8094" />
    ))}
  </>
);

const Cup: React.FC<{ metal: string }> = ({ metal }) => (
  <>
    <path fill={metal} d="M29 23h22v9c0 8-4.5 13-11 13s-11-5-11-13Z" />
    <path fill="none" stroke={metal} strokeWidth="2.6" d="M29 26h-5c0 7 2 11 7 11.5M51 26h5c0 7-2 11-7 11.5" />
    <path fill={metal} d="M38 44h4v6h6v4H32v-4h6Z" />
  </>
);

export const EventMedal: React.FC<{ kind: MedalKind; place: number; theme: EventTheme; size?: number; className?: string }> = ({ kind, place, theme, size = 86, className = '' }) => {
  const id = useId().replace(/\W/g, '');
  const metal = `url(#${id}m)`;
  const [light, middle, dark, letters] = METALS[Math.min(Math.max(place, 1), 3) - 1];
  const [glow, deep] = ENAMEL[kind];
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} className={`shrink-0 drop-shadow-sm ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset=".45" stopColor={middle} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <radialGradient id={`${id}e`} cx=".38" cy=".3" r=".85">
          <stop offset="0" stopColor={glow} />
          <stop offset="1" stopColor={deep} />
        </radialGradient>
      </defs>
      <g fill={metal}>
        {EDGE.map(([x, y]) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r="5.6" />
        ))}
        <circle cx="40" cy="40" r="34" />
      </g>
      <circle cx="40" cy="40" r="31" fill="none" stroke={dark} opacity=".6" />
      <circle cx="40" cy="40" r="27.5" fill={`url(#${id}e)`} stroke={dark} strokeWidth="1.2" />
      {kind === 'game' && (theme === 'yalda' ? <Pomegranate metal={metal} inside={deep} /> : <Cup metal={metal} />)}
      {kind === 'title' && <path d={`M${STAR}Z`} fill={metal} stroke={light} strokeWidth=".8" strokeLinejoin="round" />}
      {kind === 'overall' && (
        <>
          {LAUREL.map((leaf) => (
            <ellipse key={leaf.at.join()} cx={leaf.at[0]} cy={leaf.at[1]} rx="2.3" ry="5" fill={metal} transform={`rotate(${leaf.turn} ${leaf.at.join(' ')})`} />
          ))}
          <text x="40" y="47" textAnchor="middle" fontWeight="900" fontSize="20" fill={light}>
            {toPersianDigits(place)}
          </text>
        </>
      )}
      {kind === 'game' && (
        <>
          <path d="M26 63h28l4 6-4 6H26l-4-6Z" fill={metal} stroke={dark} />
          <text x="40" y="72.2" textAnchor="middle" fontWeight="900" fontSize="10.5" fill={letters}>
            {PLACES[place - 1] ?? toPersianDigits(place)}
          </text>
        </>
      )}
    </svg>
  );
};

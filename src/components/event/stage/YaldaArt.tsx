import React, { useId } from 'react';
import { toPersianDigits } from '../../../lib/jalali';

// The drawings of the Yalda pages: a pomegranate, a slice of watermelon, a candle, the night sky, and the
// prizes (cup, crown, laurel, medals). They are drawn here as vectors, so they are sharp on a hall TV and
// look the same on every device (an emoji is a different picture on each).

type ArtProps = { className?: string; style?: React.CSSProperties };

/** An id that is safe inside url(#…). */
const useArtId = () => useId().replace(/[^a-zA-Z0-9]/g, '');

const GOLD_STOPS = (
  <>
    <stop offset="0" stopColor="#FFF6C9" />
    <stop offset="0.35" stopColor="#F3CC62" />
    <stop offset="0.7" stopColor="#D49B2A" />
    <stop offset="1" stopColor="#9A6A14" />
  </>
);

/** A pomegranate with a window cut into it, the seeds showing. */
export const Pomegranate: React.FC<ArtProps> = ({ className, style }) => {
  const id = useArtId();
  const seeds: [number, number][] = [
    [75, 71], [86, 68], [95, 75], [72, 83], [83, 80], [93, 87], [77, 95], [87, 93], [82, 105], [71, 103],
  ];
  return (
    <svg viewBox="0 0 120 130" className={className} style={style} aria-hidden>
      <defs>
        <radialGradient id={`${id}b`} cx="0.36" cy="0.32" r="0.8">
          <stop offset="0" stopColor="#FF7388" />
          <stop offset="0.4" stopColor="#D81E48" />
          <stop offset="0.85" stopColor="#8E0D2E" />
          <stop offset="1" stopColor="#5E0820" />
        </radialGradient>
        <radialGradient id={`${id}s`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#FF9AA8" />
          <stop offset="0.45" stopColor="#E0244A" />
          <stop offset="1" stopColor="#8E0D2E" />
        </radialGradient>
      </defs>
      <path d="M48 36 L44 12 L54 23 L60 8 L66 23 L76 12 L72 36 Z" fill="#8E0D2E" />
      <path d="M52 34 L50 20 L56 27 L60 16 L64 27 L70 20 L68 34 Z" fill="#B3123B" />
      <ellipse cx="60" cy="78" rx="48" ry="46" fill={`url(#${id}b)`} />
      <ellipse cx="38" cy="60" rx="8" ry="17" transform="rotate(-28 38 60)" fill="#fff" opacity="0.24" />
      <path d="M64 62 Q86 52 104 68 Q108 98 82 116 Q60 104 64 62 Z" fill="#F7E6C4" />
      <path d="M68 65 Q86 58 100 70 Q103 95 82 110 Q65 100 68 65 Z" fill="#6D0A22" />
      {seeds.map(([x, y], i) => (
        <g key={i}>
          <ellipse cx={x} cy={y} rx="4.6" ry="5.6" fill={`url(#${id}s)`} />
          <ellipse cx={x - 1.4} cy={y - 2} rx="1.1" ry="1.6" fill="#fff" opacity="0.7" />
        </g>
      ))}
    </svg>
  );
};

/** A slice of watermelon, rind down. */
export const Watermelon: React.FC<ArtProps> = ({ className, style }) => {
  const id = useArtId();
  const seeds: [number, number, number][] = [
    [34, 26, 24], [52, 40, 12], [70, 46, 0], [88, 40, -12], [106, 26, -24], [58, 22, 8], [82, 22, -8],
  ];
  return (
    <svg viewBox="0 0 140 84" className={className} style={style} aria-hidden>
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FF6F82" />
          <stop offset="1" stopColor="#E2314D" />
        </linearGradient>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1F6B3F" />
          <stop offset="0.5" stopColor="#2F9E5F" />
          <stop offset="1" stopColor="#1F6B3F" />
        </linearGradient>
      </defs>
      <path d="M4 8 A66 66 0 0 0 136 8 Z" fill={`url(#${id}r)`} />
      <path d="M11 8 A59 59 0 0 0 129 8 Z" fill="#EAF6DC" />
      <path d="M16 8 A54 54 0 0 0 124 8 Z" fill={`url(#${id}f)`} />
      <path d="M22 8 A48 48 0 0 0 44 49" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.25" />
      {seeds.map(([x, y, r], i) => (
        <path key={i} d="M0 -5 C3.4 -1 3 4 0 5 C-3 4 -3.4 -1 0 -5 Z" transform={`translate(${x} ${y}) rotate(${r})`} fill="#2A1620" />
      ))}
    </svg>
  );
};

/** A lit candle; the flame flickers and its halo breathes (both stand still for less motion). */
export const Candle: React.FC<ArtProps> = ({ className, style }) => {
  const id = useArtId();
  return (
    <svg viewBox="0 0 80 150" className={className} style={{ overflow: 'visible', ...style }} aria-hidden>
      <defs>
        <radialGradient id={`${id}h`}>
          <stop offset="0" stopColor="#FFE9A8" stopOpacity="0.85" />
          <stop offset="0.4" stopColor="#F6C453" stopOpacity="0.32" />
          <stop offset="1" stopColor="#F6C453" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}f`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#F97316" />
          <stop offset="0.5" stopColor="#FBBF24" />
          <stop offset="1" stopColor="#FFF6C9" />
        </linearGradient>
        <linearGradient id={`${id}w`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8E0D2E" />
          <stop offset="0.35" stopColor="#D81E48" />
          <stop offset="0.7" stopColor="#B3123B" />
          <stop offset="1" stopColor="#6D0A22" />
        </linearGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="0">
          {GOLD_STOPS}
        </linearGradient>
      </defs>
      <circle className="yx-halo" cx="40" cy="34" r="46" fill={`url(#${id}h)`} />
      <g className="yx-flame">
        <path d="M40 6 C52 22 54 34 40 48 C26 34 28 22 40 6 Z" fill={`url(#${id}f)`} />
        <path d="M40 24 C46 32 46 40 40 46 C34 40 34 32 40 24 Z" fill="#FFFBEB" />
      </g>
      <path d="M40 46 V56" stroke="#3B2A1A" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M24 60 Q24 54 30 54 H50 Q56 54 56 60 V136 H24 Z" fill={`url(#${id}w)`} />
      <path d="M30 54 H50 Q56 54 56 60 V72 Q52 78 50 70 Q48 62 44 66 Q40 80 36 66 Q33 60 30 68 Q26 76 24 66 V60 Q24 54 30 54 Z" fill="#E8395A" opacity="0.9" />
      <rect x="24" y="104" width="32" height="5" fill={`url(#${id}g)`} />
      <rect x="24" y="113" width="32" height="2.4" fill={`url(#${id}g)`} />
      <ellipse cx="40" cy="138" rx="27" ry="7" fill={`url(#${id}g)`} />
      <ellipse cx="40" cy="136" rx="16" ry="3" fill="#6D0A22" opacity="0.5" />
    </svg>
  );
};

/** The three together, as the mark of the night: watermelon, candle, pomegranate. */
export const YaldaTrio: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`flex items-end justify-center ${className}`} aria-hidden>
    <Watermelon className="w-[2.2em] -rotate-12 translate-y-[-0.15em] yx-float" />
    <Candle className="h-[2.3em] mx-[0.35em]" />
    <Pomegranate className="h-[1.75em] yx-float" style={{ animationDelay: '-2.2s' }} />
  </div>
);

/** A crescent moon with its halo. */
export const Moon: React.FC<ArtProps> = ({ className, style }) => {
  const id = useArtId();
  return (
    <svg viewBox="0 0 100 100" className={className} style={{ overflow: 'visible', ...style }} aria-hidden>
      <defs>
        <radialGradient id={`${id}h`}>
          <stop offset="0" stopColor="#FFF3C4" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FFF3C4" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFBEB" />
          <stop offset="1" stopColor="#F3CC62" />
        </linearGradient>
        <mask id={`${id}c`}>
          <rect width="100" height="100" fill="#fff" />
          <circle cx="64" cy="40" r="30" fill="#000" />
        </mask>
      </defs>
      <circle cx="50" cy="50" r="80" fill={`url(#${id}h)`} />
      <circle cx="50" cy="50" r="34" fill={`url(#${id}m)`} mask={`url(#${id}c)`} />
    </svg>
  );
};

// A small generator, so the sky is the same sky every time it is drawn.
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The night sky behind a Yalda page: stars in three groups that twinkle out of step, and with `embers` a
 * few sparks of candlelight that rise slowly. Only opacity and position move, which costs a TV nothing.
 */
export const NightSky: React.FC<{ stars?: number; embers?: number; moon?: boolean; className?: string }> = ({ stars = 90, embers = 0, moon = false, className = '' }) => {
  const random = seeded(1405);
  const groups: { x: number; y: number; r: number; gold: boolean }[][] = [[], [], []];
  for (let i = 0; i < stars; i++) {
    // More stars near the top; the bottom of the sky is left to the scene.
    groups[i % 3].push({ x: random() * 100, y: random() ** 1.7 * 100, r: 0.1 + random() ** 3 * 0.32, gold: random() < 0.25 });
  }
  const sparks = Array.from({ length: embers }, () => ({ x: 4 + random() * 92, delay: -random() * 18, length: 13 + random() * 10, size: 0.25 + random() * 0.3 }));
  return (
    <div className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`} aria-hidden>
      <svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 w-full h-full">
        {groups.map((group, g) => (
          <g key={g} className={`yx-twinkle yx-twinkle-${g}`}>
            {group.map((s, i) => (
              <circle key={i} cx={(s.x * 1.6).toFixed(2)} cy={s.y.toFixed(2)} r={s.r.toFixed(3)} fill={s.gold ? '#F6E3A1' : '#fff'} />
            ))}
          </g>
        ))}
      </svg>
      {moon && <Moon className="absolute top-[5%] right-[5%] w-[9vmin] h-[9vmin] opacity-90" />}
      {sparks.map((s, i) => (
        <span
          key={i}
          className="yx-ember absolute bottom-0 rounded-full"
          style={{ left: `${s.x}%`, width: `${s.size}vmin`, height: `${s.size}vmin`, animationDelay: `${s.delay}s`, animationDuration: `${s.length}s` }}
        />
      ))}
    </div>
  );
};

/** A gold cup. */
export const Trophy: React.FC<ArtProps> = ({ className, style }) => {
  const id = useArtId();
  return (
    <svg viewBox="0 0 120 132" className={className} style={style} aria-hidden>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          {GOLD_STOPS}
        </linearGradient>
        <linearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4A2A16" />
          <stop offset="1" stopColor="#2A150A" />
        </linearGradient>
      </defs>
      <path d="M32 22 C8 20 8 54 38 58" fill="none" stroke={`url(#${id}g)`} strokeWidth="7" strokeLinecap="round" />
      <path d="M88 22 C112 20 112 54 82 58" fill="none" stroke={`url(#${id}g)`} strokeWidth="7" strokeLinecap="round" />
      <path d="M28 10 H92 C92 52 80 72 60 74 C40 72 28 52 28 10 Z" fill={`url(#${id}g)`} />
      <path d="M38 16 C38 44 44 58 54 66" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity="0.45" />
      <path d="M60 24 L64.4 35 L76 35.6 L67 43 L70 54.4 L60 48 L50 54.4 L53 43 L44 35.6 L55.6 35 Z" fill="#FFF6C9" opacity="0.9" />
      <path d="M54 74 H66 V90 H54 Z" fill={`url(#${id}g)`} />
      <path d="M42 90 H78 L84 104 H36 Z" fill={`url(#${id}g)`} />
      <rect x="28" y="104" width="64" height="20" rx="4" fill={`url(#${id}d)`} />
      <rect x="46" y="110" width="28" height="8" rx="2" fill={`url(#${id}g)`} opacity="0.9" />
    </svg>
  );
};

/** A gold crown with pomegranate-red stones. */
export const CrownArt: React.FC<ArtProps> = ({ className, style }) => {
  const id = useArtId();
  return (
    <svg viewBox="0 0 120 84" className={className} style={style} aria-hidden>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          {GOLD_STOPS}
        </linearGradient>
      </defs>
      <path d="M12 66 L5 22 L33 44 L60 8 L87 44 L115 22 L108 66 Z" fill={`url(#${id}g)`} />
      <path d="M17 60 L12 32 L34 50 L60 18" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.4" />
      <rect x="10" y="64" width="100" height="14" rx="4" fill={`url(#${id}g)`} />
      <circle cx="5" cy="20" r="5" fill="#F3CC62" />
      <circle cx="115" cy="20" r="5" fill="#F3CC62" />
      <circle cx="60" cy="7" r="6" fill="#E0244A" stroke="#FFF6C9" strokeWidth="1.5" />
      <circle cx="36" cy="71" r="4" fill="#E0244A" />
      <circle cx="60" cy="71" r="4.6" fill="#2F9E5F" />
      <circle cx="84" cy="71" r="4" fill="#E0244A" />
    </svg>
  );
};

/** A wreath of gold leaves to go round a winner's picture (the picture sits in its middle). */
export const Laurel: React.FC<ArtProps> = ({ className, style }) => {
  const id = useArtId();
  const leaves: React.ReactNode[] = [];
  const count = 11;
  for (let i = 0; i < count; i++) {
    // From the bottom of the circle up its left side; the right side is the same, mirrored.
    const angle = ((104 + (i / (count - 1)) * 148) * Math.PI) / 180;
    const x = 100 + Math.cos(angle) * 88;
    const y = 100 + Math.sin(angle) * 88;
    const turn = (angle * 180) / Math.PI + 90;
    const size = 1 - (i / count) * 0.35;
    leaves.push(
      <g key={i} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)}) scale(${size.toFixed(2)})`}>
        <path d="M0 0 C6 -9 18 -11 26 -6 C18 0 8 3 0 0 Z" transform="rotate(-24)" />
        <path d="M0 0 C6 9 18 11 26 6 C18 0 8 -3 0 0 Z" transform="rotate(24)" />
      </g>,
    );
  }
  return (
    <svg viewBox="0 0 200 200" className={className} style={{ overflow: 'visible', ...style }} aria-hidden>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          {GOLD_STOPS}
        </linearGradient>
      </defs>
      <g fill={`url(#${id}g)`}>
        <g>{leaves}</g>
        <g transform="translate(200 0) scale(-1 1)">{leaves}</g>
        <path d="M88 189 Q100 196 112 189 L109 183 Q100 188 91 183 Z" />
      </g>
    </svg>
  );
};

const MEDALS = [
  { face: ['#FFF6C9', '#F3CC62', '#B8821E'], rim: '#8A5A0C', ink: '#5C3B05' },
  { face: ['#FFFFFF', '#D5DBE3', '#8E99A8'], rim: '#667085', ink: '#394150' },
  { face: ['#FFE0C2', '#D9935A', '#8E5426'], rim: '#6E3E18', ink: '#4A280D' },
];

/** The medal of first, second or third place. */
export const Medal: React.FC<ArtProps & { rank: number }> = ({ rank, className, style }) => {
  const id = useArtId();
  const m = MEDALS[Math.min(3, Math.max(1, rank)) - 1];
  return (
    <svg viewBox="0 0 60 80" className={className} style={style} role="img" aria-label={`رتبهٔ ${toPersianDigits(rank)}`}>
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={m.face[0]} />
          <stop offset="0.5" stopColor={m.face[1]} />
          <stop offset="1" stopColor={m.face[2]} />
        </linearGradient>
      </defs>
      <path d="M14 0 H28 L36 30 H22 Z" fill="#B3123B" />
      <path d="M46 0 H32 L24 30 H38 Z" fill="#E0244A" />
      <circle cx="30" cy="52" r="25" fill={m.rim} />
      <circle cx="30" cy="52" r="22" fill={`url(#${id}f)`} />
      <circle cx="30" cy="52" r="17" fill="none" stroke={m.rim} strokeWidth="1.2" opacity="0.55" />
      <text x="30" y="61" textAnchor="middle" fontSize="25" fontWeight="900" fill={m.ink} style={{ fontFamily: 'inherit' }}>
        {toPersianDigits(rank)}
      </text>
    </svg>
  );
};

const WHEEL_COLORS = ['#B3123B', '#E9C46A', '#2F7D4F', '#232849'];

/** The wheel of fortune: twelve slices in the colors of the night; the page turns it. */
export const LuckWheel: React.FC<ArtProps> = ({ className, style }) => {
  const id = useArtId();
  const slices = 12;
  const point = (i: number, r: number) => {
    const a = (i / slices) * Math.PI * 2 - Math.PI / 2;
    return `${(100 + Math.cos(a) * r).toFixed(2)} ${(100 + Math.sin(a) * r).toFixed(2)}`;
  };
  return (
    <svg viewBox="0 0 200 200" className={className} style={style} aria-hidden>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          {GOLD_STOPS}
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill={`url(#${id}g)`} />
      {Array.from({ length: slices }, (_, i) => (
        <path key={i} d={`M100 100 L${point(i, 88)} A88 88 0 0 1 ${point(i + 1, 88)} Z`} fill={WHEEL_COLORS[i % WHEEL_COLORS.length]} stroke="#F6E3A1" strokeWidth="0.8" />
      ))}
      {Array.from({ length: slices }, (_, i) => (
        <circle key={i} cx={point(i, 93).split(' ')[0]} cy={point(i, 93).split(' ')[1]} r="2.6" fill="#FFFBEB" />
      ))}
      <circle cx="100" cy="100" r="17" fill={`url(#${id}g)`} />
      <circle cx="100" cy="100" r="7" fill="#6D0A22" />
    </svg>
  );
};

/** «شمسه»: the sun of Persian books (rings, petals and eight-pointed stars), faint behind a verse. */
export const Shamseh: React.FC<ArtProps> = ({ className, style }) => {
  const square = (half: number, turn = 0) => <rect x={100 - half} y={100 - half} width={half * 2} height={half * 2} transform={`rotate(${turn} 100 100)`} />;
  return (
    <svg viewBox="0 0 200 200" className={className} style={style} aria-hidden fill="none" stroke="currentColor" strokeWidth="0.7">
      <circle cx="100" cy="100" r="97" />
      <circle cx="100" cy="100" r="93" strokeWidth="0.4" />
      {Array.from({ length: 16 }, (_, i) => (
        <path key={i} d="M100 8 C108 22 108 34 100 44 C92 34 92 22 100 8 Z" transform={`rotate(${i * 22.5} 100 100)`} />
      ))}
      <circle cx="100" cy="100" r="56" />
      {square(39)}
      {square(39, 45)}
      <circle cx="100" cy="100" r="39" strokeWidth="0.4" />
      {Array.from({ length: 8 }, (_, i) => (
        <path key={i} d="M100 62 C105 72 105 80 100 88 C95 80 95 72 100 62 Z" transform={`rotate(${i * 45 + 22.5} 100 100)`} />
      ))}
      {square(17)}
      {square(17, 45)}
      <circle cx="100" cy="100" r="9" />
    </svg>
  );
};

/**
 * The envelope of «انتخاب‌های یلدا», sized by its font size. Closed it carries a wax seal; `open` lifts the
 * flap and slides the card out.
 */
export const Envelope: React.FC<{ open?: boolean; className?: string; children?: React.ReactNode }> = ({ open = false, className = '', children }) => (
  <div className={`yx-envelope ${open ? 'yx-envelope-open' : ''} ${className}`} aria-hidden>
    <div className="yx-envelope-back" />
    <div className="yx-envelope-card">{children}</div>
    <div className="yx-envelope-front" />
    <div className="yx-envelope-flap" />
    <div className="yx-envelope-seal">
      <svg viewBox="0 0 40 40" className="w-full h-full">
        <path d="M20 8 L22.9 15.6 L31 16 L24.7 21.1 L26.8 29 L20 24.6 L13.2 29 L15.3 21.1 L9 16 L17.1 15.6 Z" fill="#FFD9DF" opacity="0.85" />
      </svg>
    </div>
  </div>
);

/** Rays of light that turn slowly behind a winner. */
export const Rays: React.FC<{ className?: string }> = ({ className = '' }) => <div className={`yx-rays ${className}`} aria-hidden />;

/** Bars that move with the music, beside the song that is playing. */
export const Equalizer: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-end gap-[0.14em] h-[1em] ${className}`} aria-hidden>
    {[0, 1, 2, 3, 4].map((i) => (
      <span key={i} className="yx-eq w-[0.16em] h-full rounded-full bg-current" style={{ animationDelay: `${-i * 0.23}s`, animationDuration: `${0.9 + (i % 3) * 0.25}s` }} />
    ))}
  </span>
);

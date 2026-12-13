/**
 * A short, soft chime for an emoji from a colleague (from «همکاران آنلاین», or a reaction to one's
 * introduction, welcome message or greeting card). It is drawn with the browser's audio engine, so
 * there is no sound file to download. The switch is kept per device (a phone in a meeting may want
 * silence while the desk computer does not); it is on unless the person turns it off.
 */

const KEY = 'portal:kudos-sound';
const LAST_KEY = 'portal:kudos-sound-last';
const listeners = new Set<() => void>();

let context: AudioContext | null = null;

const audioContext = () => {
  if (context) return context;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    context = new Ctor();
  } catch {
    return null;
  }
  return context;
};

/**
 * Browsers only let a page make sound after the person has clicked or typed in it once. The audio
 * engine is woken on the first such touch, so a later emoji can be heard without another click.
 */
export function unlockSound() {
  const wake = () => {
    const ctx = audioContext();
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => undefined);
    if (ctx?.state === 'running') {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    }
  };
  window.addEventListener('pointerdown', wake, { passive: true });
  window.addEventListener('keydown', wake);
}

export const kudosSoundOn = () => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};

export function setKudosSound(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // Private mode without storage: the choice lasts until the page is closed.
  }
  listeners.forEach((l) => l());
}

export const subscribeKudosSound = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Two soft rising notes, about half a second long. */
export function playChime() {
  const ctx = audioContext();
  if (!ctx || ctx.state !== 'running') return false;
  const start = ctx.currentTime + 0.01;
  [
    { freq: 880, at: 0 },
    { freq: 1318.5, at: 0.13 },
  ].forEach(({ freq, at }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start + at);
    gain.gain.exponentialRampToValueAtTime(0.18, start + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.42);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start + at);
    osc.stop(start + at + 0.45);
  });
  return true;
}

/** A very short click (a name passing on the wheel of the big screen). */
export function playTick() {
  const ctx = audioContext();
  if (!ctx || ctx.state !== 'running') return false;
  const start = ctx.currentTime + 0.005;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 1600;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.08, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.05);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + 0.06);
  return true;
}

/** One note of a soft brass: two saws a hair apart through a filter that opens and closes. */
function brass(ctx: AudioContext, freq: number, at: number, length: number, level: number) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(700, at);
  filter.frequency.exponentialRampToValueAtTime(3200, at + 0.06);
  filter.frequency.exponentialRampToValueAtTime(1100, at + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.03);
  gain.gain.setValueAtTime(level, at + length * 0.6);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  filter.connect(gain).connect(ctx.destination);
  for (const detune of [-6, 6]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    osc.detune.value = detune;
    osc.connect(filter);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

/** «تا-تا-تا-تااا»: a short fanfare for a winner on the big screen, about a second and a half. */
export function playFanfare() {
  const ctx = audioContext();
  if (!ctx || ctx.state !== 'running') return false;
  const start = ctx.currentTime + 0.02;
  // G4, C5, E5, then the full chord held.
  brass(ctx, 392, start, 0.16, 0.07);
  brass(ctx, 523.25, start + 0.17, 0.16, 0.07);
  brass(ctx, 659.25, start + 0.34, 0.16, 0.07);
  for (const freq of [523.25, 659.25, 783.99, 1046.5]) brass(ctx, freq, start + 0.52, 0.95, 0.045);
  return true;
}

/** A handful of small high bells, for a reveal that is not a whole fanfare. */
export function playShimmer() {
  const ctx = audioContext();
  if (!ctx || ctx.state !== 'running') return false;
  const start = ctx.currentTime + 0.01;
  [1568, 2093, 2637, 3136, 2349].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const at = start + i * 0.07;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.07, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.55);
  });
  return true;
}

let lastPop = 0;

/** A far, soft firework: a low thump and a short hiss. Several at once count as one. */
export function playPop() {
  const ctx = audioContext();
  if (!ctx || ctx.state !== 'running') return false;
  if (ctx.currentTime - lastPop < 0.12) return false;
  lastPop = ctx.currentTime;
  const start = ctx.currentTime + 0.005;
  const thump = ctx.createOscillator();
  const thumpGain = ctx.createGain();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(150, start);
  thump.frequency.exponentialRampToValueAtTime(45, start + 0.25);
  thumpGain.gain.setValueAtTime(0.0001, start);
  thumpGain.gain.exponentialRampToValueAtTime(0.2, start + 0.01);
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
  thump.connect(thumpGain).connect(ctx.destination);
  thump.start(start);
  thump.stop(start + 0.4);

  const length = Math.floor(ctx.sampleRate * 0.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  const hiss = ctx.createBufferSource();
  hiss.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 2600;
  filter.Q.value = 0.6;
  const hissGain = ctx.createGain();
  hissGain.gain.value = 0.05;
  hiss.connect(filter).connect(hissGain).connect(ctx.destination);
  hiss.start(start + 0.02);
  return true;
}

/** Chimes for a reaction that just arrived; with several tabs open, only one of them plays. */
export function chimeNow() {
  if (!kudosSoundOn()) return;
  try {
    const last = Number(localStorage.getItem(`${LAST_KEY}-at`) ?? 0);
    if (Date.now() - last < 1500) return;
    localStorage.setItem(`${LAST_KEY}-at`, String(Date.now()));
  } catch {
    // Without storage every tab may chime; harmless.
  }
  playChime();
}

/**
 * Chimes once for the newest emoji, unless the person turned the sound off. With the portal open in
 * several tabs, only the first tab to see an emoji plays it.
 */
export function chimeForKudos(id: number) {
  if (!kudosSoundOn()) return;
  try {
    if (Number(localStorage.getItem(LAST_KEY)) >= id) return;
    localStorage.setItem(LAST_KEY, String(id));
  } catch {
    // Without storage every tab may chime; harmless.
  }
  playChime();
}

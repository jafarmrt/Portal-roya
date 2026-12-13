import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { playFanfare, playPop, playShimmer } from '../../../lib/sound';
import { DEFAULT_EVENT_EFFECTS, type EventEffects } from '../../../../shared/specialEvents';
import { StageEngine } from './engine';
import { FANFARE_KINDS, celebrationPlan, type CelebrationKind, type CelebrationOptions } from './plan';

// The celebrations of the event, for the big screen and for a colleague's own phone: one canvas over the
// page, and `celebrate()` for whoever has good news to show. How strong they are is the organizers' choice
// (the event's `effects`); a device that asks for less motion gets none.

interface FxApi {
  celebrate: (kind: CelebrationKind, options?: CelebrationOptions & { delayMs?: number }) => void;
  /** The device asks for less motion: nothing flies, and the scenes stand still. */
  still: boolean;
  effects: EventEffects;
}

const FxContext = createContext<FxApi>({ celebrate: () => undefined, still: false, effects: { ...DEFAULT_EVENT_EFFECTS, level: 'off' } });

export const useStageFx = () => useContext(FxContext);

/** Whether the device asks for less motion, kept up to date. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return undefined;
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

/**
 * Holds the canvas and gives the page under it `celebrate()`.
 * `sound`: this device may make a sound now (the big screen, once it was touched); `overPage`: the canvas
 * covers the whole window from the top of the document (a phone's page), not just this box.
 */
export const StageFx: React.FC<{ effects: EventEffects; sound?: boolean; overPage?: boolean; children: React.ReactNode }> = ({ effects, sound = false, overPage = false, children }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<StageEngine | null>(null);
  const timers = useRef<number[]>([]);
  const still = useReducedMotion();
  const live = useRef({ effects, sound, still });
  live.current = { effects, sound, still };

  // Cleaned up a moment after it goes, so that going and coming straight back (React does that once while
  // developing) does not cut a celebration short.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.setTimeout(() => {
        if (alive.current) return;
        timers.current.forEach((t) => window.clearTimeout(t));
        timers.current = [];
        engineRef.current?.destroy();
        engineRef.current = null;
      }, 0);
    };
  }, []);

  // Switched off, or less motion asked for, in the middle of a celebration: it stops at once.
  useEffect(() => {
    if (effects.level === 'off' || still) engineRef.current?.clear();
  }, [effects.level, still]);

  const celebrate = useCallback<FxApi['celebrate']>((kind, options = {}) => {
    const run = () => {
      const canvas = canvasRef.current;
      const now = live.current;
      if (!canvas || now.effects.level === 'off') return;
      // What was celebrated last, for whoever looks at the page from outside (the browser tests).
      canvas.dataset.fired = String(Number(canvas.dataset.fired ?? 0) + 1);
      canvas.dataset.last = kind;
      if (now.still) return;
      engineRef.current ??= new StageEngine(canvas, {
        onBurst: () => {
          if (live.current.sound && live.current.effects.sound) playPop();
        },
      });
      engineRef.current.play(celebrationPlan(kind, now.effects.level, now.effects.celebrateSec, options));
      if (now.sound && now.effects.sound) {
        if (FANFARE_KINDS.includes(kind)) playFanfare();
        else if (kind === 'match' || kind === 'reveal' || kind === 'board' || kind === 'gold') playShimmer();
      }
    };
    if (options.delayMs) timers.current.push(window.setTimeout(run, options.delayMs));
    else run();
  }, []);

  const api = useMemo(() => ({ celebrate, still, effects }), [celebrate, still, effects]);
  const canvas = (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="stage-fx"
      data-fired="0"
      className={`${overPage ? 'fixed z-[55]' : 'absolute z-30'} inset-0 w-full h-full pointer-events-none`}
    />
  );
  return (
    <FxContext.Provider value={api}>
      {children}
      {overPage ? createPortal(canvas, document.body) : canvas}
    </FxContext.Provider>
  );
};

/**
 * Celebrates when `key` appears or changes (a winner became known, another envelope was opened). What is
 * already there when the scene comes up is celebrated only with `onShow` (a champion put on the screen is
 * news; a match that ended a while ago is not).
 */
export function useCelebrate(key: string | null | undefined, kind: CelebrationKind, options: CelebrationOptions & { delayMs?: number; onShow?: boolean } = {}) {
  const { celebrate } = useStageFx();
  const seen = useRef<string | null | undefined>(undefined);
  const latest = useRef({ kind, options });
  latest.current = { kind, options };
  useEffect(() => {
    const first = seen.current === undefined;
    const before = seen.current;
    seen.current = key ?? null;
    if (!key || key === before) return;
    if (first && !latest.current.options.onShow) return;
    celebrate(latest.current.kind, latest.current.options);
  }, [key, celebrate]);
}

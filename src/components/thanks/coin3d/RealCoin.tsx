import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { type Engraving, engravingLabel } from './engraving';
import type { CoinScene } from './scene';

let able: boolean | null = null;

/** Whether this device draws 3D with its graphics card; without one the coin of Coin.tsx is lighter and just as good. */
export function canDrawCoin() {
  if (able === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
      able = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      able = false;
    }
  }
  return able;
}

/** Waiting for the seal to break, rising from it, or resting beside the opened card. */
export type CoinPlace = 'hidden' | 'rising' | 'beside';
export type CoinState = 'loading' | 'ready' | 'failed';

export interface RealCoinHandle {
  spin: (ms: number) => void;
  flip: () => void;
  /** Remembers where the coin is, so that it glides from there to its next place. */
  hold: () => void;
}

/**
 * The coin in real metal over the envelope and beside the card (scene.ts, fetched when this is first
 * shown). While it is loading, and if it cannot be drawn, it shows nothing and the dialog shows its usual coin.
 */
export const RealCoin: React.FC<{
  ref: React.Ref<RealCoinHandle>;
  place: CoinPlace;
  engraving: Engraving | null;
  onState: (state: CoinState) => void;
  onSide: (back: boolean) => void;
}> = ({ ref, place, engraving, onState, onSide }) => {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const held = useRef<DOMRect | null>(null);
  const [scene, setScene] = useState<CoinScene | null>(null);
  const told = useRef({ onState, onSide });
  useEffect(() => {
    told.current = { onState, onSide };
  });

  useEffect(() => {
    let gone = false;
    let made: CoinScene | null = null;
    const stop = () => {
      made?.dispose();
      made = null;
    };
    const fail = () => {
      stop();
      if (gone) return;
      setScene(null);
      told.current.onState('failed');
    };
    // A chunk that does not arrive (an update meanwhile, no network) only means the usual coin.
    import('./scene')
      .then((m) => (gone ? null : m.createCoin(canvas.current!, { onSide: (back) => told.current.onSide(back), onLost: fail })))
      .then((coin) => {
        made = coin;
        if (gone) stop();
        else setScene(coin);
      })
      .catch(fail);
    return () => {
      gone = true;
      stop();
    };
  }, []);

  const { name, reason, date } = engraving ?? {};
  useEffect(() => {
    if (scene && name !== undefined) scene.engrave({ name, reason: reason!, date: date! });
  }, [scene, name, reason, date]);
  useEffect(() => {
    if (scene) told.current.onState('ready');
  }, [scene]);

  const seen = place !== 'hidden';
  useEffect(() => scene?.run(seen), [scene, seen]);

  useImperativeHandle(
    ref,
    () => ({
      spin: (ms) => scene?.spin(ms),
      flip: () => scene?.flip(),
      hold: () => {
        held.current = box.current?.getBoundingClientRect() ?? null;
      },
    }),
    [scene],
  );

  const beside = place === 'beside' && !!scene;
  useLayoutEffect(() => {
    if (!beside || !box.current) return;
    const from = held.current;
    held.current = null;
    if (!from) {
      // Opened before, or drawn a little late: it takes the place of the usual coin.
      box.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
      return;
    }
    const to = box.current.getBoundingClientRect();
    const x = from.left + from.width / 2 - (to.left + to.width / 2);
    const y = from.top + from.height / 2 - (to.top + to.height / 2);
    box.current.animate([{ transform: `translate(${x}px, ${y}px) scale(${from.width / to.width})` }, { transform: 'none' }], {
      duration: 900,
      easing: 'cubic-bezier(0.3, 0, 0.2, 1)',
    });
  }, [beside]);

  return (
    <div ref={box} className="sp-real" data-place={scene ? place : 'hidden'}>
      <canvas ref={canvas} role="img" aria-label={engraving ? engravingLabel(engraving) : 'سکهٔ سپاس'} />
    </div>
  );
};

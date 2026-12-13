import type { FxStep, Palette, RocketStyle } from './plan';

// The drawing side of a celebration: paper pieces that flutter and turn, rockets that climb and burst,
// pomegranate seeds, gold dust and twinkling stars, all on one canvas over the scene.
//
// It has to run on a hall TV (an Android box is far weaker than a laptop) and on phones, so:
//  - the glowing things are drawn once into small pictures and stamped (no shadowBlur while it plays);
//  - the lights (rockets, sparks, falling stars) have a canvas of their own that is wiped a little on
//    every frame instead of cleared, so each one draws its tail by itself at no cost;
//  - the canvas is never more than MAX_BACKING pixels wide inside, whatever the screen's size;
//  - the loop runs only while something is on screen, and when frames get slow it sends out fewer pieces.

const COLORS: Record<Palette, string[]> = {
  yalda: ['#E63950', '#B3123B', '#E9C46A', '#F6E3A1', '#2F9E5F', '#FF8A9A', '#FFFFFF'],
  gold: ['#F6D77A', '#E9C46A', '#FFF1B8', '#D4A437', '#FFFFFF'],
  festive: ['#E63950', '#F59E0B', '#10B981', '#38BDF8', '#A855F7', '#EC4899', '#E9C46A'],
  red: ['#FF5A6E', '#FFB3BD', '#E63950'],
  green: ['#4ADE80', '#BBF7D0', '#2F9E5F'],
  pink: ['#F9A8D4', '#FDE2E4', '#EC4899'],
  white: ['#FFFFFF', '#DBEAFE', '#FDE68A'],
};

const MAX_BACKING = 1600;
const MAX_PARTICLES = 750;
const TAU = Math.PI * 2;

const enum Kind {
  Paper,
  Ribbon,
  Seed,
  Spark,
  Star,
  Flash,
  Ring,
}

interface Particle {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds lived, and seconds it lives. */
  age: number;
  life: number;
  size: number;
  rot: number;
  vrot: number;
  /** The turn of a paper piece about its own axis: it shows one face, an edge, the other face. */
  flip: number;
  vflip: number;
  /** Sideways flutter. */
  phase: number;
  sway: number;
  drag: number;
  gravity: number;
  color: string;
  back: string;
  /** Seconds before it appears (the stars of a sparkle come one after another). */
  delay: number;
  shape: number;
  /** Where it was a frame ago (a spark draws the line from there to here, so its tail has no gaps). */
  px: number;
  py: number;
}

interface Rocket {
  x0: number;
  x1: number;
  y1: number;
  age: number;
  life: number;
  style: RocketStyle;
  palette: Palette;
  /** How wide it bursts (1 is a full one). */
  size: number;
  trail: number;
  /** Where its head was a frame ago. */
  px: number;
  py: number;
}

interface Rain {
  until: number;
  rate: number;
  pieces: 'confetti' | 'gold' | 'seeds';
  owed: number;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];

/** A darker shade of a color, for the back face of a paper piece. */
export function shade(hex: string, by: number) {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift: number) => Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * by)));
  return `#${((1 << 24) | (part(16) << 16) | (part(8) << 8) | part(0)).toString(16).slice(1)}`;
}

/**
 * One step of a piece through the air: gravity pulls, the air slows it (more the faster it goes), and it
 * grows older. Returns false once its time is up. `dt` is in seconds.
 */
export function stepParticle(p: Pick<Particle, 'x' | 'y' | 'vx' | 'vy' | 'age' | 'life' | 'drag' | 'gravity' | 'delay'>, dt: number) {
  if (p.delay > 0) {
    p.delay -= dt;
    return true;
  }
  const slow = Math.exp(-p.drag * dt);
  p.vx *= slow;
  p.vy = p.vy * slow + p.gravity * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.age += dt;
  return p.age < p.life;
}

/** A soft round glow of one color, drawn once. */
function glowSprite(color: string) {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.12, color);
  grad.addColorStop(0.4, `${color}88`);
  grad.addColorStop(1, `${color}00`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** A four-pointed gold star with its halo. */
function starSprite() {
  const size = 96;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const m = size / 2;
  const halo = g.createRadialGradient(m, m, 0, m, m, m);
  halo.addColorStop(0, 'rgba(255, 241, 184, 0.85)');
  halo.addColorStop(0.3, 'rgba(233, 196, 106, 0.3)');
  halo.addColorStop(1, 'rgba(233, 196, 106, 0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#FFFBEB';
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? m * 0.92 : m * 0.13;
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    g.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  return c;
}

/** A pomegranate seed: a glossy red drop. */
function seedSprite() {
  const w = 40;
  const h = 56;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(w * 0.4, h * 0.36, 2, w / 2, h / 2, h * 0.55);
  grad.addColorStop(0, '#FF8FA0');
  grad.addColorStop(0.35, '#E0244A');
  grad.addColorStop(0.8, '#A00E32');
  grad.addColorStop(1, '#6D0A22');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(w / 2, 2);
  g.bezierCurveTo(w * 0.98, h * 0.2, w * 0.98, h * 0.8, w / 2, h - 2);
  g.bezierCurveTo(w * 0.02, h * 0.8, w * 0.02, h * 0.2, w / 2, 2);
  g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.75)';
  g.beginPath();
  g.ellipse(w * 0.36, h * 0.3, w * 0.09, h * 0.13, -0.4, 0, TAU);
  g.fill();
  return c;
}

export interface EngineOptions {
  /** A rocket has burst (the screen answers with a soft pop). */
  onBurst?: () => void;
}

/** Plays celebrations on a canvas; see plan.ts for what a celebration is. */
export class StageEngine {
  private ctx: CanvasRenderingContext2D | null;
  /** The canvas of the lights, under the paper. */
  private lights: HTMLCanvasElement | null = null;
  private glowCtx: CanvasRenderingContext2D | null = null;
  private glowing = false;
  private width = 0;
  private height = 0;
  private unit = 10;
  private particles: Particle[] = [];
  private rockets: Rocket[] = [];
  private rains: Rain[] = [];
  private queue: { at: number; step: FxStep }[] = [];
  private clock = 0;
  private last = 0;
  private frame = 0;
  private slow = 0;
  private frames = 0;
  /** From 1 down to 0.35: how many of the pieces asked for are sent out. */
  quality = 1;
  private glows = new Map<string, HTMLCanvasElement>();
  private star: HTMLCanvasElement | null = null;
  private seed: HTMLCanvasElement | null = null;
  private observer: ResizeObserver | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private options: EngineOptions = {},
  ) {
    this.ctx = canvas.getContext('2d');
    if (this.ctx && canvas.parentNode) {
      const lights = document.createElement('canvas');
      lights.className = canvas.className;
      lights.setAttribute('aria-hidden', 'true');
      canvas.parentNode.insertBefore(lights, canvas);
      this.lights = lights;
      this.glowCtx = lights.getContext('2d');
    }
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(canvas);
    }
  }

  /** Something is flying, falling or waiting for its moment. */
  get active() {
    return this.particles.length > 0 || this.rockets.length > 0 || this.rains.length > 0 || this.queue.length > 0;
  }

  /** Starts a celebration now; one already playing goes on underneath it. */
  play(steps: FxStep[]) {
    if (!this.ctx || steps.length === 0) return;
    for (const step of steps) this.queue.push({ at: this.clock + step.at, step });
    this.queue.sort((a, b) => a.at - b.at);
    if (!this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  /** Takes everything off the screen at once. */
  clear() {
    this.particles = [];
    this.rockets = [];
    this.rains = [];
    this.queue = [];
    this.ctx?.clearRect(0, 0, this.width, this.height);
    this.glowCtx?.clearRect(0, 0, this.width, this.height);
    this.glowing = false;
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.observer?.disconnect();
    this.clear();
    this.lights?.remove();
    this.lights = null;
    this.glowCtx = null;
  }

  private resize() {
    const { canvas, ctx } = this;
    if (!ctx) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2, MAX_BACKING / width);
    this.width = width;
    this.height = height;
    this.unit = Math.max(4.2, Math.min(width, height) / 100);
    for (const [c, g] of [[canvas, ctx], [this.lights, this.glowCtx]] as const) {
      if (!c || !g) continue;
      c.width = Math.round(width * ratio);
      c.height = Math.round(height * ratio);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
  }

  private glow(color: string) {
    let sprite = this.glows.get(color);
    if (!sprite) {
      sprite = glowSprite(color);
      this.glows.set(color, sprite);
    }
    return sprite;
  }

  private add(p: Partial<Particle> & Pick<Particle, 'kind' | 'x' | 'y'>) {
    if (this.particles.length >= MAX_PARTICLES) return;
    this.particles.push({
      vx: 0,
      vy: 0,
      age: 0,
      life: 3,
      size: this.unit,
      rot: 0,
      vrot: 0,
      flip: 0,
      vflip: 0,
      phase: rand(0, TAU),
      sway: 0,
      drag: 1,
      gravity: 0,
      color: '#FFFFFF',
      back: '#CCCCCC',
      delay: 0,
      shape: 0,
      px: p.x,
      py: p.y,
      ...p,
    });
  }

  /** How many pieces of `count` go out at the present quality. */
  private some(count: number) {
    return Math.max(1, Math.round(count * this.quality));
  }

  private paper(x: number, y: number, vx: number, vy: number, palette: Palette, life = rand(3.2, 5.2)) {
    const color = pick(COLORS[palette]);
    const ribbon = Math.random() < 0.12;
    this.add({
      kind: ribbon ? Kind.Ribbon : Kind.Paper,
      x,
      y,
      vx,
      vy,
      life,
      size: this.unit * rand(1.0, 1.9),
      rot: rand(0, TAU),
      vrot: rand(-4, 4),
      flip: rand(0, TAU),
      vflip: rand(4, 11) * (Math.random() < 0.5 ? -1 : 1),
      sway: this.unit * rand(4, 12),
      drag: rand(1.3, 2.1),
      gravity: this.height * rand(0.42, 0.62),
      color,
      back: shade(color, 0.62),
      // A few round pieces among the rectangles.
      shape: Math.random() < 0.18 ? 1 : 0,
    });
  }

  private cannon(side: 'left' | 'right', count: number, power: number, palette: Palette) {
    const { width: W, height: H } = this;
    const dir = side === 'left' ? 1 : -1;
    // A wide screen needs a flatter, stronger shot to reach its middle than a tall phone.
    const wide = W > H;
    for (let i = 0; i < this.some(count); i++) {
      const angle = wide ? rand(0.5, 1.25) : rand(0.95, 1.45);
      const speed = H * rand(1.1, wide ? 3.3 : 2.5) * power;
      this.paper(side === 'left' ? -10 : W + 10, H * rand(0.86, 1.0), Math.cos(angle) * speed * dir * (wide ? W / H / 1.25 : 1), -Math.sin(angle) * speed, palette);
    }
  }

  private fountain(x: number, count: number, pieces: 'seeds' | 'gold') {
    const { width: W, height: H } = this;
    for (let i = 0; i < this.some(count); i++) {
      const angle = rand(Math.PI * 0.3, Math.PI * 0.7);
      const speed = H * rand(1.2, 2.6);
      const vx = Math.cos(angle) * speed * (W > H ? 1.5 : 0.7);
      const vy = -Math.sin(angle) * speed;
      if (pieces === 'seeds') this.seedPiece(W * x, H + 10, vx, vy);
      else this.goldPiece(W * x, H + 10, vx, vy);
    }
  }

  private seedPiece(x: number, y: number, vx: number, vy: number) {
    this.add({
      kind: Kind.Seed,
      x,
      y,
      vx,
      vy,
      life: rand(3.2, 5),
      size: this.unit * rand(1.1, 1.9),
      rot: rand(0, TAU),
      vrot: rand(-5, 5),
      sway: this.unit * rand(1, 4),
      drag: rand(1.1, 1.6),
      gravity: this.height * rand(0.6, 0.85),
    });
  }

  private goldPiece(x: number, y: number, vx: number, vy: number) {
    if (Math.random() < 0.3) {
      this.add({ kind: Kind.Star, x, y, vx, vy, life: rand(2.6, 4.4), size: this.unit * rand(1.2, 2.4), drag: rand(1.5, 2.2), gravity: this.height * rand(0.2, 0.34), sway: this.unit * rand(3, 9), shape: 1 });
      return;
    }
    const color = pick(COLORS.gold);
    this.add({
      kind: Kind.Paper,
      x,
      y,
      vx,
      vy,
      life: rand(3.4, 5.6),
      size: this.unit * rand(0.7, 1.3),
      rot: rand(0, TAU),
      vrot: rand(-3, 3),
      flip: rand(0, TAU),
      vflip: rand(5, 12),
      sway: this.unit * rand(4, 10),
      drag: rand(1.6, 2.4),
      gravity: this.height * rand(0.3, 0.45),
      color,
      back: shade(color, 0.55),
    });
  }

  private rainPiece(pieces: Rain['pieces']) {
    const x = rand(-0.02, 1.02) * this.width;
    const vy = this.height * rand(0.08, 0.22);
    if (pieces === 'gold') this.goldPiece(x, -20, 0, vy);
    else if (pieces === 'seeds') this.seedPiece(x, -20, 0, vy);
    else this.paper(x, -20, rand(-20, 20), vy, 'festive', rand(4, 6.5));
  }

  private sparkle(x: number, y: number, count: number, spread: number) {
    const { width: W, height: H } = this;
    const reach = Math.min(W, H) * spread * 2.2;
    // A burst of stars round a winner opens with a ring of light; a few twinkles in the sky do not.
    if (count >= 16) this.add({ kind: Kind.Ring, x: W * x, y: H * y, life: 0.9, size: reach * 0.9 });
    for (let i = 0; i < this.some(count); i++) {
      const a = rand(0, TAU);
      const r = reach * Math.sqrt(Math.random());
      this.add({ kind: Kind.Star, x: W * x + Math.cos(a) * r * (W > H ? 1.5 : 1), y: H * y + Math.sin(a) * r, life: rand(0.55, 1.2), delay: rand(0, 0.7), size: this.unit * rand(1.6, 4.2), drag: 0, vy: -this.unit * rand(0, 2) });
    }
  }

  private launch(x: number, y: number, style: RocketStyle, palette: Palette, size = 1) {
    const x0 = this.width * (x + rand(-0.06, 0.06));
    this.rockets.push({ x0, x1: this.width * x, y1: this.height * y, age: 0, life: rand(0.7, 0.95), style, palette, size, trail: 0, px: x0, py: this.height });
  }

  private burst(x: number, y: number, style: RocketStyle, palette: Palette, size: number) {
    const H = this.height;
    const colors = COLORS[palette];
    const count = this.some((style === 'ring' ? 46 : style === 'willow' ? 60 : style === 'seeds' ? 40 : 78) * (0.5 + size / 2));
    const reach = Math.min(this.width, H) * rand(0.42, 0.56) * size;
    this.add({ kind: Kind.Flash, x, y, life: 0.28, size: reach * 0.85, color: colors[0] });
    for (let i = 0; i < count; i++) {
      const a = style === 'ring' ? (i / count) * TAU : rand(0, TAU);
      // A ring flies out at one speed; a peony fills its ball.
      const speed = reach * (style === 'ring' ? 1.5 : rand(0.3, 1) ** 0.6 * 1.65);
      const vx = Math.cos(a) * speed;
      const vy = Math.sin(a) * speed;
      if (style === 'seeds') {
        this.seedPiece(x, y, vx * 0.75, vy * 0.75);
        continue;
      }
      const willow = style === 'willow';
      this.add({
        kind: Kind.Spark,
        x,
        y,
        vx,
        vy,
        life: willow ? rand(1.9, 2.7) : rand(1.1, 1.7),
        size: this.unit * (willow ? rand(0.4, 0.65) : rand(0.45, 0.8)),
        drag: willow ? 1.3 : 1.55,
        gravity: H * (willow ? 0.26 : 0.09),
        color: willow ? pick(COLORS.gold) : pick(colors),
      });
    }
    if (style === 'seeds') {
      // The seeds leave a red glow behind them.
      for (let i = 0; i < this.some(26); i++) {
        const a = rand(0, TAU);
        const speed = reach * rand(0.6, 2);
        this.add({ kind: Kind.Spark, x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: rand(0.6, 1.1), size: this.unit * rand(0.4, 0.8), drag: 2.4, gravity: H * 0.1, color: pick(COLORS.red) });
      }
    }
    this.options.onBurst?.();
  }

  private run(step: FxStep) {
    switch (step.type) {
      case 'cannon':
        this.cannon(step.side, step.count, step.power, step.palette);
        break;
      case 'rocket':
        this.launch(step.x, step.y, step.style, step.palette, step.size);
        break;
      case 'rain':
        this.rains.push({ until: this.clock + step.duration, rate: step.rate, pieces: step.pieces, owed: 0 });
        break;
      case 'sparkle':
        this.sparkle(step.x, step.y, step.count, step.spread);
        break;
      case 'fountain':
        this.fountain(step.x, step.count, step.pieces);
        break;
    }
  }

  private tick = (now: number) => {
    const ctx = this.ctx!;
    const ms = Math.min(now - this.last, 50);
    this.last = now;
    this.clock += ms;
    const dt = ms / 1000;

    // Slow frames (a weak TV): send out fewer pieces from now on, rather than stutter.
    this.frames += 1;
    if (ms > 30) this.slow += 1;
    if (this.frames >= 40) {
      if (this.slow > 14) this.quality = Math.max(0.35, this.quality * 0.75);
      this.frames = 0;
      this.slow = 0;
    }

    while (this.queue.length > 0 && this.queue[0].at <= this.clock) this.run(this.queue.shift()!.step);

    this.rains = this.rains.filter((rain) => {
      rain.owed += rain.rate * this.quality * dt;
      while (rain.owed >= 1) {
        this.rainPiece(rain.pieces);
        rain.owed -= 1;
      }
      return this.clock < rain.until;
    });

    const { width: W, height: H, unit } = this;
    this.rockets = this.rockets.filter((r) => {
      r.age += dt;
      const t = Math.min(1, r.age / r.life);
      const eased = 1 - (1 - t) ** 2.4;
      const x = r.x0 + (r.x1 - r.x0) * eased;
      const y = H + (r.y1 - H) * eased;
      r.trail += dt;
      while (r.trail > 0.05) {
        r.trail -= 0.05;
        this.add({ kind: Kind.Spark, x: x + rand(-2, 2), y, vx: rand(-12, 12), vy: rand(20, 90), life: rand(0.25, 0.5), size: unit * rand(0.3, 0.55), drag: 2, gravity: H * 0.1, color: '#F6D77A' });
      }
      if (t < 1) return true;
      this.burst(r.x1, r.y1, r.style, r.palette, r.size);
      return false;
    });

    this.particles = this.particles.filter((p) => {
      p.px = p.x;
      p.py = p.y;
      return stepParticle(p, dt) && p.y < H + 60;
    });

    ctx.clearRect(0, 0, W, H);
    // The paper, the streamers and the seeds.
    for (const p of this.particles) {
      if (p.delay > 0) continue;
      const left = 1 - p.age / p.life;
      const x = p.x + Math.sin(p.age * 2.4 + p.phase) * p.sway;
      if (p.kind === Kind.Paper) {
        const turn = Math.cos(p.flip + p.age * p.vflip);
        ctx.globalAlpha = Math.min(1, left * 4);
        ctx.fillStyle = turn >= 0 ? p.color : p.back;
        const a = p.rot + p.age * p.vrot;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const squash = Math.max(0.12, Math.abs(turn));
        ctx.save();
        ctx.transform(cos, sin, -sin * squash, cos * squash, x, p.y);
        if (p.shape === 1) {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.42, 0, TAU);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        }
        ctx.restore();
      } else if (p.kind === Kind.Ribbon) {
        // A paper streamer: a wave that travels along its length as it falls.
        ctx.globalAlpha = Math.min(1, left * 4);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(2, p.size * 0.28);
        ctx.lineCap = 'round';
        const length = p.size * 4.2;
        const angle = Math.atan2(p.vy, p.vx || 0.001);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        ctx.beginPath();
        for (let i = 0; i <= 7; i++) {
          const along = -(i / 7) * length;
          const off = Math.sin(i * 0.95 + p.age * 9 + p.phase) * p.size * 0.55;
          const px = x + cos * along - sin * off;
          const py = p.y + sin * along + cos * off;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      } else if (p.kind === Kind.Seed) {
        this.seed ??= seedSprite();
        const a = p.rot + p.age * p.vrot;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        ctx.globalAlpha = Math.min(1, left * 4);
        ctx.save();
        ctx.transform(cos, sin, -sin, cos, x, p.y);
        ctx.drawImage(this.seed, -p.size * 0.5, -p.size * 0.7, p.size, p.size * 1.4);
        ctx.restore();
      }
    }
    // The stars of a sparkle and its ring open and close in place, so they are drawn with the paper.
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      if (p.delay > 0) continue;
      if (p.kind === Kind.Star && p.shape === 0) {
        this.star ??= starSprite();
        const s = p.size * 2.6 * Math.sin((p.age / p.life) * Math.PI);
        ctx.globalAlpha = 1;
        ctx.drawImage(this.star, p.x - s / 2, p.y - s / 2, s, s);
      } else if (p.kind === Kind.Ring) {
        const t = p.age / p.life;
        ctx.globalAlpha = (1 - t) * 0.7;
        ctx.strokeStyle = '#F6D77A';
        ctx.lineWidth = unit * 0.5 * (1 - t) + 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.25 + t), 0, TAU);
        ctx.stroke();
      } else if (p.kind === Kind.Flash) {
        const left = 1 - p.age / p.life;
        const s = p.size * (1 + (1 - left) * 1.4);
        ctx.globalAlpha = left * 0.8;
        ctx.drawImage(this.glow(p.color), p.x - s / 2, p.y - s / 2, s, s);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // The lights: what was drawn before fades a little, and the new places are drawn over it, so every
    // spark trails its own tail.
    const glow = this.glowCtx ?? ctx;
    const lit = this.rockets.length > 0 || this.particles.some((p) => p.kind === Kind.Spark || (p.kind === Kind.Star && p.shape === 1));
    if (glow !== ctx && (lit || this.glowing)) {
      if (lit) {
        glow.globalCompositeOperation = 'destination-out';
        glow.globalAlpha = 1 - Math.exp(-dt * 7.5);
        glow.fillStyle = '#000';
        glow.fillRect(0, 0, W, H);
      } else {
        glow.clearRect(0, 0, W, H);
      }
      this.glowing = lit;
    }
    glow.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      if (p.delay > 0) continue;
      const left = 1 - p.age / p.life;
      if (p.kind === Kind.Spark) {
        // A spark flickers as it dies.
        const flicker = left < 0.35 ? 0.5 + 0.5 * Math.sin(p.age * 46 + p.phase) : 1;
        glow.globalAlpha = Math.min(1, left * 1.8) * flicker;
        glow.strokeStyle = p.color;
        glow.lineWidth = p.size * 0.9;
        glow.lineCap = 'round';
        glow.beginPath();
        glow.moveTo(p.px, p.py);
        glow.lineTo(p.x, p.y);
        glow.stroke();
        const s = p.size * 3.4;
        glow.drawImage(this.glow(p.color), p.x - s / 2, p.y - s / 2, s, s);
      } else if (p.kind === Kind.Star && p.shape === 1) {
        // A star that falls with the gold twinkles on its way.
        this.star ??= starSprite();
        const s = p.size * 2.6 * (0.7 + 0.3 * Math.sin(p.age * 7 + p.phase));
        const x = p.x + Math.sin(p.age * 2.4 + p.phase) * p.sway;
        glow.globalAlpha = Math.min(1, left * 3) * 0.5;
        glow.drawImage(this.star, x - s / 2, p.y - s / 2, s, s);
      }
    }
    // A rocket on its way up: a bright head.
    for (const r of this.rockets) {
      const t = Math.min(1, r.age / r.life);
      const eased = 1 - (1 - t) ** 2.4;
      const s = unit * 2.6;
      const x = r.x0 + (r.x1 - r.x0) * eased;
      const y = H + (r.y1 - H) * eased;
      glow.globalAlpha = 1;
      glow.strokeStyle = '#F6D77A';
      glow.lineWidth = unit * 0.5;
      glow.lineCap = 'round';
      glow.beginPath();
      glow.moveTo(r.px, r.py);
      glow.lineTo(x, y);
      glow.stroke();
      glow.drawImage(this.glow('#FFF1B8'), x - s / 2, y - s / 2, s, s);
      r.px = x;
      r.py = y;
    }
    glow.globalCompositeOperation = 'source-over';
    glow.globalAlpha = 1;

    if (this.active) {
      this.frame = requestAnimationFrame(this.tick);
    } else {
      this.frame = 0;
      ctx.clearRect(0, 0, W, H);
      this.glowCtx?.clearRect(0, 0, W, H);
      this.glowing = false;
    }
  };
}

import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Scene,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  TorusGeometry,
  Vector2,
  WebGLRenderer,
} from 'three';
import { type Engraving, fitLines } from './engraving';

// The «سپاس» coin in real metal, drawn with Three.js. This file and the library are fetched only when an
// envelope is opened on a computer (RealCoin.tsx); everywhere else the coin is the one of Coin.tsx.

const GOLD = '#f0bd45';
const DEEP = '#d3a035';
/** Under the writing, a little lighter so that it reads well. */
const PLATE = '#f8cd62';
const INK = '#4a2f04';
/** The canvas an engraving is painted on. */
const N = 1024;
const TURN = Math.PI * 2;

export interface CoinScene {
  /** Draws while it is on screen, and rests while it is not. */
  run: (on: boolean) => void;
  /** Writes on the back. */
  engrave: (engraving: Engraving) => void;
  /** Spins a few times over `ms` and comes to rest on its face. */
  spin: (ms: number) => void;
  /** Turns to the other side. */
  flip: () => void;
  dispose: () => void;
}

/** The points of the eight-pointed star, the sign of «سپاس». */
const shamseh = (radius: number) =>
  Array.from({ length: 16 }, (_, i) => {
    const angle = (i / 16) * TURN;
    const r = i % 2 ? radius * 0.765 : radius;
    return new Vector2(r * Math.cos(angle), r * Math.sin(angle));
  });

const newCanvas = () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  return { canvas, c: canvas.getContext('2d')! };
};

/** Paints the same picture twice: in colour, and in grey for how deep it is pressed into the metal. */
function pressed(draw: (c: CanvasRenderingContext2D) => void) {
  const color = newCanvas();
  const depth = newCanvas();
  const map = new CanvasTexture(color.canvas);
  const bump = new CanvasTexture(depth.canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = bump.anisotropy = 8;
  const paint = (into: typeof draw) => {
    for (const [{ c }, ground, ink] of [[color, PLATE, INK], [depth, '#fff', '#000']] as const) {
      c.fillStyle = ground;
      c.fillRect(0, 0, N, N);
      c.fillStyle = c.strokeStyle = ink;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.direction = 'rtl';
      c.filter = ink === INK ? 'none' : 'blur(1.5px)';
      into(c);
      c.filter = 'none';
    }
    map.needsUpdate = bump.needsUpdate = true;
  };
  paint(draw);
  return { map, bump, paint };
}

const ring = (c: CanvasRenderingContext2D, r: number, width: number) => {
  c.lineWidth = width;
  c.beginPath();
  c.arc(N / 2, N / 2, r, 0, TURN);
  c.stroke();
};

const star = (c: CanvasRenderingContext2D, y: number, r: number) => {
  c.beginPath();
  for (const p of shamseh(r)) c.lineTo(N / 2 + p.x, y + p.y);
  c.fill();
};

const drawBack = (c: CanvasRenderingContext2D, e: Engraving | null) => {
  ring(c, 462, 8);
  ring(c, 436, 3);
  if (!e) return;
  const write = (text: string, y: number, box: { width: number; size: number; min: number; maxLines: number }, font: (size: number) => string, height: number) => {
    const { size, lines } = fitLines(text, box, (t, s) => {
      c.font = font(s);
      return c.measureText(t).width;
    });
    c.font = font(size);
    lines.forEach((line, i) => c.fillText(line, N / 2, y + (i - (lines.length - 1) / 2) * size * height));
  };
  const plain = (size: number) => `700 ${size}px Vazirmatn, Tahoma, sans-serif`;
  star(c, 152, 34);
  write('از طرف', 254, { width: 500, size: 76, min: 76, maxLines: 1 }, plain, 1);
  write(e.name, 432, { width: 800, size: 184, min: 76, maxLines: 2 }, (size) => `400 ${size}px Lalezar, Vazirmatn, Tahoma, sans-serif`, 0.98);
  if (e.reason) write(e.reason, 642, { width: 760, size: 88, min: 56, maxLines: 2 }, plain, 1.2);
  write(e.date, 800, { width: 520, size: 80, min: 56, maxLines: 1 }, plain, 1);
};

const drawFront = (c: CanvasRenderingContext2D) => {
  c.font = '400 430px Lalezar, Vazirmatn, Tahoma, sans-serif';
  c.fillText('سپاس', N / 2, N * 0.52);
};

/** A dark room with a few bright panels: metal looks like metal only when it has something to mirror. */
function studio(renderer: WebGLRenderer) {
  const room = new Scene();
  room.add(new Mesh(new BoxGeometry(20, 20, 20), new MeshBasicMaterial({ color: '#6d6152', side: BackSide })));
  const panels = [
    [9, 3, 0, 8, 4, 7], [2, 9, -8, 1, 4, 5], [1.4, 9, 7.5, 0, 5, 6],
    [7, 1.2, 0, -6, 7, 1.6], [13, 9, 0, 3.5, 9.6, 1.5], [5, 5, 0, 0, -9, 2.5],
  ];
  for (const [w, h, x, y, z, power] of panels) {
    const panel = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(1, 0.95, 0.87).multiplyScalar(power), side: DoubleSide }));
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  }
  const generator = new PMREMGenerator(renderer);
  const light = generator.fromScene(room, 0.03);
  generator.dispose();
  discard(room);
  return light;
}

/** Frees what a scene holds on the graphics card. */
function discard(scene: Scene) {
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    (o.geometry as BoxGeometry).dispose();
    (o.material as MeshBasicMaterial).dispose();
    if (o instanceof InstancedMesh) o.dispose();
  });
}

const metal = (color: string, roughness = 0.24, more: ConstructorParameters<typeof MeshPhysicalMaterial>[0] = {}) =>
  new MeshPhysicalMaterial({ color, metalness: 1, roughness, clearcoat: 0.35, clearcoatRoughness: 0.2, ...more });

const written = ({ map, bump }: { map: Texture; bump: Texture }, bumpScale: number) =>
  metal('#fff', 0.34, { map, bumpMap: bump, bumpScale, clearcoat: 0 });

function buildCoin(front: ReturnType<typeof pressed>, back: ReturnType<typeof pressed>) {
  const coin = new Group();
  const gold = metal(GOLD);
  const dark = metal(DEEP, 0.4);
  const add = (geometry: BoxGeometry | ExtrudeGeometry | TorusGeometry | CircleGeometry, material: MeshPhysicalMaterial, z: number) => {
    const mesh = new Mesh<typeof geometry, MeshPhysicalMaterial>(geometry, material);
    mesh.position.z = z;
    coin.add(mesh);
    return mesh;
  };
  const raised = (shape: Shape, depth: number, bevel: number) =>
    new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 32 });

  // The body with its milled edge, a rim on both sides, and a darker ground on the front.
  const edge = new Shape(
    Array.from({ length: 480 }, (_, i) => {
      const angle = (i / 480) * TURN;
      const r = 1 + (i % 4 < 2 ? 0.008 : -0.008);
      return new Vector2(r * Math.cos(angle), r * Math.sin(angle));
    }),
  );
  add(raised(edge, 0.1, 0.02), gold, -0.05);
  for (const z of [-0.062, 0.062]) add(new TorusGeometry(0.955, 0.035, 14, 96), gold, z);
  add(new CircleGeometry(0.93, 72), dark, 0.0715);

  const beads = new InstancedMesh(new SphereGeometry(0.021, 10, 8), gold, 72);
  for (let i = 0; i < 72; i++) beads.setMatrixAt(i, new Matrix4().makeTranslation(0.87 * Math.cos((i / 72) * TURN), 0.87 * Math.sin((i / 72) * TURN), 0.074));
  coin.add(beads);

  // The shamseh, and the word in its middle.
  add(raised(new Shape(shamseh(0.68)), 0.02, 0.022), gold, 0.07);
  add(raised(new Shape(shamseh(0.5)), 0.012, 0.014), dark, 0.11);
  add(raised(new Shape().absarc(0, 0, 0.36, 0, TURN) as Shape, 0.012, 0.02), gold, 0.12);
  add(new CircleGeometry(0.35, 48), written(front, 1.5), 0.1535);

  add(new CircleGeometry(0.93, 72), written(back, 3.5), -0.0715).rotation.y = Math.PI;
  return coin;
}

/** The fonts of the engraving, already part of the portal; without them the coin is still readable. */
const fontsReady = () =>
  Promise.all(['400 100px Lalezar', '700 64px Vazirmatn'].map((font) => document.fonts.load(font, 'سپاس'))).catch(() => undefined);

/**
 * Draws the coin on a canvas until `dispose`. It can be turned by dragging and settles on the nearer
 * side when let go. `onSide` tells which side it is showing, `onLost` that the graphics card gave up.
 */
export async function createCoin(canvas: HTMLCanvasElement, { onSide, onLost }: { onSide: (back: boolean) => void; onLost: () => void }): Promise<CoinScene> {
  await fontsReady();
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = NeutralToneMapping;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);

  const scene = new Scene();
  const light = studio(renderer);
  scene.environment = light.texture;
  scene.environmentIntensity = 1.35;
  const key = new DirectionalLight('#fff4e0', 2.2);
  key.position.set(2.5, 3.5, 4);
  const rim = new DirectionalLight('#ffd9b0', 2.2);
  rim.position.set(-4, 1, -2);
  const moving = new PointLight('#fff', 9, 0, 2);
  scene.add(key, rim, moving);

  const front = pressed(drawFront);
  const back = pressed((c) => drawBack(c, null));
  const coin = buildCoin(front, back);
  scene.add(coin);
  const camera = new PerspectiveCamera(26, 1, 0.1, 20);
  camera.position.z = 5.1;

  // `goal` is where the coin is going, `turn` where it is; a side is a whole number of half turns.
  let turn = 0;
  let goal = 0;
  let tilt = 0;
  let spinning: { from: number; to: number; start: number; ms: number } | null = null;
  let held: { x: number; y: number; id: number } | null = null;
  let side = false;

  const settle = () => {
    goal = Math.round(goal / Math.PI) * Math.PI;
  };
  const down = (e: PointerEvent) => {
    if (spinning || e.button !== 0) return;
    held = { x: e.clientX, y: e.clientY, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    goal += (e.clientX - held.x) * 0.016;
    tilt = Math.max(-0.7, Math.min(0.7, tilt + (e.clientY - held.y) * 0.01));
    held = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const up = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    held = null;
    tilt = 0;
    settle();
  };
  const lost = (e: Event) => {
    e.preventDefault();
    onLost();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('webglcontextlost', lost);

  let last = 0;
  let lean = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
    last = now;
    if (spinning) {
      const t = Math.min(1, Math.max(0, now - spinning.start) / spinning.ms);
      turn = goal = spinning.from + (spinning.to - spinning.from) * (1 - (1 - t) ** 2.4);
      if (t >= 1) spinning = null;
    } else {
      turn += (goal - turn) * (1 - Math.exp(-dt * (held ? 18 : 5)));
    }
    lean += (tilt - lean) * (1 - Math.exp(-dt * (held ? 18 : 5)));
    const s = now / 1000;
    // It never stands quite still, so the light keeps running over it.
    coin.rotation.set(lean + Math.sin(s * 0.7) * 0.06, turn + (held || spinning ? 0 : Math.sin(s * 0.8) * 0.2), 0);
    moving.position.set(Math.sin(s * 0.9) * 2.2, 1.1, 2.1);
    const showsBack = Math.abs(Math.round(goal / Math.PI)) % 2 === 1;
    if (!spinning && !held && showsBack !== side) onSide((side = showsBack));
    renderer.render(scene, camera);
  };
  // All the preparing happens here, beside the page and not in it, so the first turn does not stutter.
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera);

  return {
    run: (on) => {
      last = performance.now();
      renderer.setAnimationLoop(on ? frame : null);
    },
    engrave: (engraving) => back.paint((c) => drawBack(c, engraving)),
    spin: (ms) => {
      const rest = Math.round(turn / TURN) * TURN;
      spinning = { from: turn, to: rest + TURN * 4, start: performance.now(), ms };
    },
    flip: () => {
      spinning = null;
      settle();
      goal += Math.PI;
    },
    dispose: () => {
      renderer.setAnimationLoop(null);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('webglcontextlost', lost);
      discard(scene);
      for (const t of [front.map, front.bump, back.map, back.bump]) t.dispose();
      light.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

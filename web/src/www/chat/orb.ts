/**
 * The assistant orb: a small fluid field drawn on a 2D canvas. No WebGL context, so it cannot
 * compete with the walkthrough's renderer. One buffer is computed and copied to every canvas.
 */
const N = 112; // buffer side in pixels: 56 CSS px on a 2x screen
type RGB = [number, number, number];
const DEEP: RGB = [8, 24, 62], GLASS: RGB = [26, 104, 196], SKY: RGB = [86, 188, 250], TEAL: RGB = [6, 160, 164], DUSK: RGB = [255, 160, 92];

// Everything that does not move is worked out once per pixel.
const COUNT = N * N;
const X = new Float32Array(COUNT), Y = new Float32Array(COUNT), R = new Float32Array(COUNT), A = new Float32Array(COUNT);
const SHADE = new Float32Array(COUNT), RIM = new Float32Array(COUNT), SPEC = new Float32Array(COUNT);
for (let j = 0, i = 0; j < N; j++) {
  for (let k = 0; k < N; k++, i++) {
    const x = ((k + 0.5) / N) * 2 - 1, y = ((j + 0.5) / N) * 2 - 1, r = Math.hypot(x, y);
    X[i] = x; Y[i] = y; R[i] = r; A[i] = Math.atan2(y, x);
    const s = Math.min(1, r / 0.95), z = Math.sqrt(1 - s * s);
    SHADE[i] = 0.62 + 0.38 * Math.max(0, -0.35 * x - 0.55 * y + 0.76 * z) + 0.1 * z;
    RIM[i] = Math.pow(1 - z, 2.6);
    // a soft window reflection top left and a faint bounce along the bottom
    SPEC[i] = Math.exp(-(((x + 0.38) / 0.24) ** 2 + ((y + 0.48) / 0.15) ** 2)) * 0.75 + Math.exp(-(((x - 0.14) / 0.42) ** 2 + ((y - 0.74) / 0.09) ** 2)) * 0.28;
  }
}

function paint(data: Uint8ClampedArray, t: number) {
  // five slow colour pools drifting through the warped field
  const pools: [RGB, number, number, number][] = [
    [DEEP, 0.55 * Math.cos(t * 0.31 + 3.6), 0.5 * Math.sin(t * 0.27 + 1.9), 2.2],
    [GLASS, 0.6 * Math.cos(t * 0.43), 0.55 * Math.sin(t * 0.37), 3.0],
    [TEAL, 0.65 * Math.cos(-t * 0.29 + 2.1), 0.6 * Math.sin(t * 0.47 + 4.2), 3.4],
    [SKY, 0.5 * Math.cos(t * 0.53 + 4.4), 0.6 * Math.sin(-t * 0.33 + 0.7), 4.2],
    [DUSK, 0.72 * Math.cos(-t * 0.23 + 0.9), 0.68 * Math.sin(-t * 0.41 + 2.6), 5.2],
  ];
  const coreX = 0.16 * Math.cos(t * 0.6), coreY = 0.14 * Math.sin(t * 0.8), breathe = 0.85 + 0.15 * Math.sin(t * 1.1);
  for (let i = 0, p = 0; i < COUNT; i++, p += 4) {
    const r = R[i];
    if (r > 1) { data[p + 3] = 0; continue; }
    // the outline swells and settles very slightly
    const edge = 0.945 + 0.022 * Math.sin(3 * A[i] + t * 1.3) + 0.016 * Math.sin(5 * A[i] - t * 0.9);
    const alpha = (edge - r) * N * 0.5;
    if (alpha <= 0) { data[p + 3] = 0; continue; }
    const x = X[i], y = Y[i];
    // swirl more at the centre than at the rim, then ripple: straight seams become flowing ones
    const twist = t * 0.22 + (1 - r) * (1.9 + 0.9 * Math.sin(t * 0.45)), cos = Math.cos(twist), sin = Math.sin(twist);
    const sx = x * cos - y * sin, sy = x * sin + y * cos;
    const u = sx + 0.3 * Math.sin(2.3 * sy + t * 0.9) + 0.13 * Math.sin(4.1 * sx - t * 0.6);
    const v = sy + 0.3 * Math.sin(2.1 * sx - t * 0.7) + 0.13 * Math.sin(3.7 * sy + t * 0.8);
    let red = 0, green = 0, blue = 0, total = 0;
    for (const [c, px, py, k] of pools) {
      const d = (u - px) * (u - px) + (v - py) * (v - py);
      const w = 1 / (0.012 + d * k * d * k * 0.55 + d * 0.16); // sharper pools keep the colours apart
      red += c[0] * w; green += c[1] * w; blue += c[2] * w; total += w;
    }
    red /= total; green /= total; blue /= total;
    // silk folds: thin bright ribbons where the warped field crosses
    const fold = Math.max(0, Math.sin(3.2 * u + 2.4 * v + t * 0.8)) ** 6 * 0.34 + Math.max(0, Math.sin(2.1 * u - 3.4 * v - t * 0.6)) ** 8 * 0.2;
    const d = (u - coreX) * (u - coreX) + (v - coreY) * (v - coreY);
    // the core glows from the true centre, stirred only a little by the warp
    const c = (x - coreX) * (x - coreX) + (y - coreY) * (y - coreY);
    const core = Math.min(1, (Math.exp(-c * 6) * 0.82 + Math.exp(-d * 5) * 0.34) * breathe + fold);
    const rim = RIM[i] * 0.85, shade = SHADE[i], spec = SPEC[i];
    red = red * shade; green = green * shade; blue = blue * shade;
    red += (235 - red) * core; green += (248 - green) * core; blue += (255 - blue) * core;
    red += (182 - red) * rim; green += (219 - green) * rim; blue += (240 - blue) * rim;
    data[p] = red + (255 - red) * spec;
    data[p + 1] = green + (255 - green) * spec;
    data[p + 2] = blue + (255 - blue) * spec;
    data[p + 3] = Math.min(1, alpha) * 255;
  }
}

export interface Orb {
  attach(canvas: HTMLCanvasElement): () => void;
  /** 1 idle; higher while hovered, open or answering. */
  setEnergy(value: number): void;
}

export function orb(reduceMotion: boolean): Orb {
  const buffer = document.createElement('canvas');
  buffer.width = buffer.height = N;
  const ctx = buffer.getContext('2d')!;
  const image = ctx.createImageData(N, N);
  const targets = new Set<CanvasRenderingContext2D>();
  let energy = 1, speed = 1, phase = 2.4, last = 0, raf = 0;

  function draw() {
    paint(image.data, phase);
    ctx.putImageData(image, 0, 0);
    for (const target of targets) {
      target.clearRect(0, 0, N, N);
      target.drawImage(buffer, 0, 0);
    }
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (now - last < 30) return; // 30 fps is plenty for slow liquid
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    speed += (energy - speed) * Math.min(1, dt * 4);
    phase += dt * speed;
    draw();
  }

  function run() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (targets.size && !document.hidden && !reduceMotion) raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', run);

  return {
    attach(canvas) {
      canvas.width = canvas.height = N;
      const target = canvas.getContext('2d')!;
      targets.add(target);
      draw();
      run();
      return () => { targets.delete(target); run(); };
    },
    setEnergy(value) { energy = value; },
  };
}

// Two invented mountains: their ground, the state you find the snow in, and what
// the contract asks for. Pure data and maths, no graphics.
import { SnowField } from './snow.js';

const sp = (x, k = 1) => x / k > 30 ? x : k * Math.log1p(Math.exp(x / k));
const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
export const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3 + 3) * 0.15;

const profile = z => -0.25 * z + 0.22 * sp(z - 252, 9) - 0.17 * sp(-z - 60, 12);
const banks = (x, z, L) => {
  const d = Math.abs(x - L.centre(z)) - L.half;
  return d > 0 ? 0.1 * sp(d - 3, 2) + (fbm(x / 14 + L.seed, z / 14) - 0.5) * 5 * ss(4, 26, d) + fbm(x / 70, z / 70 + L.seed) * 26 * ss(20, 120, d) : 0;
};

export const ELK = {
  id: 'elk', name: 'Elk Hollow', region: 'Colorado', seed: 3, half: 13, z0: 10, z1: 222,
  centre: z => 5.5 * Math.sin(z / 46),
  ground(x, z) { return profile(z) + 1.3 * Math.sin(z / 27) * ss(-20, 20, z) * (1 - ss(230, 260, z)) + banks(x, z, this) + (fbm(x / 9, z / 9) - 0.5) * 0.5; },
  thin: [[-4, 62, 3.4], [6, 128, 3.8], [-5, 178, 3.2]],       // offset from centre, z, radius
};
export const CINDER = {
  id: 'cinder', name: 'Cinder Peak', region: 'Tahoe', seed: 11, half: 15, z0: 60, z1: 165,
  centre: () => 0,
  ground(x, z) {
    const land = -0.33 * (sp(z - 122, 0.8) - sp(z - 137, 2.5)) + 0.11 * (sp(z - 144, 4) - sp(z - 190, 4));
    return profile(z) + land * (1 - ss(14, 24, Math.abs(x))) + banks(x, z, this) + (fbm(x / 9 + 40, z / 9) - 0.5) * 0.25;
  },
  thin: [],
};

// The takeoff: a curved ramp with banked sides. Height above the finished slope.
export const JUMP = { z0: 110, lip: 118, half: 2.75, height: 1.4, base: 0.8, whale: 76, dropIn: 86 };
export function jumpShape(x, z) {
  const t = (z - JUMP.z0) / (JUMP.lip - JUMP.z0);
  if (t <= 0 || z > JUMP.lip + 1.6) return 0;
  const h = t <= 1 ? JUMP.height * t * t : JUMP.height * (1 - (z - JUMP.lip) / 1.6);
  const d = Math.abs(x) - JUMP.half;
  return d <= 0 ? h : Math.max(0, h - d * 1.0);
}
export const jumpZone = (x, z) => z > JUMP.z0 - 2 && z < JUMP.lip && Math.abs(x) < JUMP.half + 0.6;

export function makeField(L, state) {
  const f = new SnowField();
  let s = 41; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let j = 0, k = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++, k++) {
    const x = f.ox + (i + 0.5) * f.c, z = f.oz + (j + 0.5) * f.c, cx = L.centre(z), u = x - cx, d = Math.abs(u) - L.half;
    f.ground[k] = L.ground(x, z);
    const inRun = 1 - ss(-1, 2, d);
    let m = 0.85, l = 0.25;
    if (L.id === 'elk') {
      m += (fbm(x * 1.1, z * 0.55) - 0.5) * 0.34 * inRun; l = 0.18 + fbm(x * 0.6, z * 0.6) * 0.3;
      const mog = ss(34, 46, z) * (1 - ss(96, 110, z)) + 0.75 * ss(140, 150, z) * (1 - ss(166, 176, z));
      const row = Math.floor(z / 4.6), b = Math.sin((u + (row & 1) * 2.1) * Math.PI / 2.1) * Math.sin(z * Math.PI / 4.6) ;
      m += mog * inRun * 0.42 * Math.abs(b) * (b > 0 ? 1 : -0.75); if (b < -0.3) l -= mog * inRun * 0.9;
      for (const [tx, tz, r] of L.thin) {
        const q = Math.hypot(u - tx, (z - tz) * 0.75) + fbm(x, z) * 1.2; const t = 1 - ss(r * 0.75, r * 1.2, q);
        m = m * (1 - t) + 0.05 * t; l -= t * 0.8;
      }
      const berm = Math.exp(-((Math.abs(u) - L.half + 1.6) ** 2) / 2.2); m += berm * (0.75 + 0.5 * fbm(z / 6, 3)) * ss(8, 18, z) * (1 - ss(218, 228, z));
    } else {
      m = JUMP.base + (fbm(x * 0.7, z * 0.7) - 0.5) * 0.12; l = 0.2;
      const w = Math.exp(-(x * x) / 14 - ((z - JUMP.whale) ** 2) / 20);
      if (state === 'build') m += 2.5 * w;
      if (state === 'buried') { m += jumpShape(x, z); m += 0.55 + 0.3 * fbm(x / 3, z / 3) + 0.35 * Math.exp(-((z - 115) ** 2) / 40 - (x - 2) ** 2 / 12); l = 0.7; }
    }
    if (state === 'storm') {               // blizzard night: smooth base, already under fresh snow
      const add = 0.12 + 0.22 * fbm(x / 5 + z / 11, z / 3.4); m = 0.8 + (fbm(x * 0.4, z * 0.4) - 0.5) * 0.1 + add; l = 0.75; f.fresh[k] = add;
    }
    if (state === 'worn') { l = Math.min(l, 0.15); }
    f.mass[k] = Math.max(0, m); f.loose[k] = Math.max(-1, l); f.dir[k] = 0; f.when[k] = 99;
  }
  f.syncTex(0, 0, f.nx - 1, f.nz - 1);
  return f;
}

export const targetHeight = (L, x, z) => L.ground(x, z) + JUMP.base + jumpShape(x, z);

export function scoreRun(f, L, end = 30) {
  let n = 0, cov = 0, rough = 0, set = 0; const step = 0.6;
  for (let z = L.z0; z < L.z1; z += step) for (let u = -L.half + 0.6; u < L.half - 0.6; u += step) {
    const x = L.centre(z) + u, k = f.index(x, z), g = f.groom[k]; n++;
    if (g > 0.45) { cov++; set += Math.min(1, Math.max(0, (end - f.when[k]) / 3)); }
    const a = Math.round(1.2 / f.c); rough += Math.min(1, Math.max(0, 1.2 - Math.abs(f.h(k) - (f.h(k - a) + f.h(k + a) + f.h(k - a * f.nx) + f.h(k + a * f.nx)) / 4) / 0.065));
  }
  const spots = L.thin.map(([tx, tz, r]) => {
    let s = 0, c = 0; for (let a = -r * 0.5; a <= r * 0.5; a += 0.4) for (let b = -r * 0.5; b <= r * 0.5; b += 0.4) { s += Math.min(0.6, f.mass[f.index(L.centre(tz) + tx + a, tz + b)]); c++; }
    return Math.min(1, s / c / 0.42);
  });
  return { cover: cov / n, smooth: rough / n, set: cov ? set / cov : 0, spots };
}
// Blizzard night: a two-lane road down the run has to stay open for patrol.
export const ROAD = 5.2;                   // half width
export function stormWeight(L, f) {        // where the wind drops the snow: long tongues across the slope
  const w = new Float32Array(f.nx * f.nz);
  for (let j = 0, k = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++, k++) {
    const x = f.ox + (i + 0.5) * f.c, z = f.oz + (j + 0.5) * f.c, t = fbm(x / 26 + z / 90 + 5, z / 9 - x / 40), e = fbm(x / 7, z / 2.6 + x / 9);
    w[k] = 0.45 + 2.6 * ss(0.5, 0.78, t) + 0.5 * e;
  }
  return w;
}
export function scoreRoad(f, L) {          // share of the road with less than a hand's depth of new snow
  let n = 0, ok = 0;
  for (let z = L.z0; z < L.z1; z += 0.8) for (let u = -ROAD + 0.2; u < ROAD; u += 0.8) { n++; if (f.fresh[f.index(L.centre(z) + u, z)] < 0.1) ok++; }
  return ok / n;
}

export function scoreJump(f, L) {
  let n = 0, ok = 0, low = 0, high = 0;
  for (let z = JUMP.z0 - 1; z < JUMP.lip; z += 0.3) for (let x = -JUMP.half + 0.2; x < JUMP.half; x += 0.3) {
    const e = f.h(f.index(x, z)) - targetHeight(L, x, z); n++;
    if (Math.abs(e) < 0.17) ok++; else if (e < 0) low++; else high++;
  }
  let r = 0, c = 0;
  for (let z = JUMP.dropIn + 2; z < JUMP.z0 - 1; z += 0.5) for (let x = -3.4; x < 3.5; x += 0.5) { r++; if (f.groom[f.index(x, z)] > 0.45) c++; }
  return { runIn: c / r, shape: ok / n, low: low / n, high: high / n };
}

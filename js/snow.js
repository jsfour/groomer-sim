// The snow. A fine grid where every cell stores how much snow it holds (mass, in
// metres of packed snow), how loose it is, and how it was last worked.
// Nothing in here creates or destroys snow except weather: the blade, tiller,
// tracks and slumping only move it. test/sim.test.js checks that.

export const LOFT = 0.5;            // loose snow stands this much taller than packed
const BINS = 24;                    // the blade load is tracked across its width
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export class SnowField {
  constructor(width = 64, length = 240, cell = 0.125) {
    this.W = width; this.L = length; this.c = cell;
    this.nx = Math.round(width / cell); this.nz = Math.round(length / cell);
    this.ox = -width / 2; this.oz = 0;
    const n = this.nx * this.nz;
    this.ground = new Float32Array(n);
    this.mass = new Float32Array(n);
    this.loose = new Float32Array(n);      // -1 ice, 0 packed, 1 powder
    this.groom = new Float32Array(n);      // -1 track marks, 0 rough, 1 corduroy
    this.dir = new Float32Array(n);        // heading the cell was groomed at
    this.when = new Float32Array(n);       // game hour it was tilled
    this.fresh = new Float32Array(n);      // snow that has landed since the cell was last worked
    this.tex = new Float32Array(n * 4);    // what the GPU sees
    this.load = new Float32Array(BINS);    // cubic metres on the blade
    this.dirty = [];
    this.stormRow = 0;
  }
  h(k) { const l = this.loose[k]; return this.ground[k] + this.mass[k] * (1 + (l > 0 ? LOFT * l : 0)); }
  index(x, z) {
    const i = clamp(Math.floor((x - this.ox) / this.c), 0, this.nx - 1);
    const j = clamp(Math.floor((z - this.oz) / this.c), 0, this.nz - 1);
    return j * this.nx + i;
  }
  inside(x, z) { return x > this.ox + 1 && x < this.ox + this.W - 1 && z > this.oz + 1 && z < this.oz + this.L - 1; }
  surface(x, z) {
    const fx = clamp((x - this.ox) / this.c - 0.5, 0, this.nx - 1.001), fz = clamp((z - this.oz) / this.c - 0.5, 0, this.nz - 1.001);
    const i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, k = j * this.nx + i;
    return (this.h(k) * (1 - a) + this.h(k + 1) * a) * (1 - b) + (this.h(k + this.nx) * (1 - a) + this.h(k + this.nx + 1) * a) * b;
  }
  smoothSurface(x, z, r) {
    let s = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) s += this.surface(x + a * r / 2, z + b * r / 2);
    return s / 25;
  }
  totalSnow() { let s = 0; for (const m of this.mass) s += m; let l = 0; for (const v of this.load) l += v; return s * this.c * this.c + l; }
  get loadVolume() { let l = 0; for (const v of this.load) l += v; return l; }

  rect(x0, z0, x1, z1) {
    const c = this.c;
    return [clamp(Math.floor((x0 - this.ox) / c), 1, this.nx - 2), clamp(Math.floor((z0 - this.oz) / c), 1, this.nz - 2),
            clamp(Math.ceil((x1 - this.ox) / c), 1, this.nx - 2), clamp(Math.ceil((z1 - this.oz) / c), 1, this.nz - 2)];
  }
  touch(r) { this.dirty.push(r); }
  syncTex(i0, j0, i1, j1) {
    for (let j = j0; j <= j1; j++) for (let i = i0, k = j * this.nx + i0, t = k * 4; i <= i1; i++, k++, t += 4) {
      const l = this.loose[k];
      this.tex[t] = this.mass[k] * (1 + (l > 0 ? LOFT * l : 0)); this.tex[t + 1] = this.groom[k];
      this.tex[t + 2] = this.dir[k]; this.tex[t + 3] = l;
    }
  }
  // Visit the cells of a box that is turned to a heading. u runs to the right, w forward.
  box(cx, cz, fx, fz, hu, w0, w1, fn) {
    const rx = -fz, rz = fx, m = Math.hypot(hu, Math.max(Math.abs(w0), Math.abs(w1))) + this.c;
    const [i0, j0, i1, j1] = this.rect(cx - m, cz - m, cx + m, cz + m);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = this.ox + (i + 0.5) * this.c, z = this.oz + (j + 0.5) * this.c, dx = x - cx, dz = z - cz;
      const u = dx * rx + dz * rz, w = dx * fx + dz * fz;
      if (u > -hu && u < hu && w > w0 && w < w1) fn(j * this.nx + i, u, w, x, z);
    }
  }
  deposit(x, z, vol, loose = 0.3) {
    if (vol <= 0) return;
    const cells = [], c = this.c, seed = this.clod = ((this.clod || 0) + 1) % 997; let sum = 0;
    const [i0, j0, i1, j1] = this.rect(x - 0.55, z - 0.55, x + 0.55, z + 0.55);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = this.ox + (i + 0.5) * c - x, dz = this.oz + (j + 0.5) * c - z, r = Math.sin((i >> 1) * 12.99 + (j >> 1) * 78.23 + seed) * 43758.5;
      const w = Math.max(0.02, 1 - (dx * dx + dz * dz) / 0.36) * (0.35 + 1.3 * (r - Math.floor(r)));      // it lands in clods, not a smooth heap
      cells.push(j * this.nx + i, w); sum += w;
    }
    for (let q = 0; q < cells.length; q += 2) {
      const k = cells[q], add = vol * cells[q + 1] / sum / (c * c);
      this.loose[k] = (this.loose[k] * this.mass[k] + loose * add) / (this.mass[k] + add || 1);
      this.mass[k] += add; if (add > 0.01) this.groom[k] *= 0.3;
    }
  }

  // The blade cuts whatever stands above its edge and lets carried snow run under
  // the edge into whatever sits below it. That one rule levels, fills and builds.
  blade({ x, z, fx, fz, half, angle = 0, edge, speed, dt, cap, maxCut = 0.5 }) {
    const ca = Math.cos(angle), sa = Math.sin(angle), bx = fx * ca - fz * sa, bz = fz * ca + fx * sa;
    const area = this.c * this.c, load = this.load, binCap = cap / BINS, back = speed < -0.05;
    let cut = 0, fill = 0;
    if (!back && speed > 0.05) this.box(x, z, bx, bz, half, -0.32, 0.12, (k, u, w, cx, cz) => {
      const b = clamp(((u / half + 1) / 2 * BINS) | 0, 0, BINS - 1), S = this.h(k), E = edge(cx, cz), l = this.loose[k];
      if (S > E + 0.004) {
        if (load[b] > binCap * 1.35) return;
        const f = 1 + (l > 0 ? LOFT * l : 0), bite = l < -0.3 ? 0.35 : 1;
        const dm = Math.min(this.mass[k], Math.min(S - E, maxCut) / f * bite);
        this.mass[k] -= dm; load[b] += dm * area; cut += dm * area; this.fresh[k] = Math.max(0, this.fresh[k] - dm);
        if (dm > 0.006) { this.groom[k] = 0; this.loose[k] = l > 0 ? l * 0.6 : l * 0.9; }
      } else if (load[b] > 0) {
        const give = Math.min((E - S) / (1 + LOFT * 0.22), load[b] / area);
        if (give > 0.003) {
          this.loose[k] = (l * this.mass[k] + 0.22 * give) / (this.mass[k] + give);
          this.mass[k] += give; load[b] -= give * area; fill += give * area; this.groom[k] = 0; this.fresh[k] = 0;
        }
      }
    });
    // Snow rolls along the blade, faster when the blade is angled.
    const flow = clamp(Math.abs(speed) * dt, 0, 0.2);
    for (let b = 0; b < BINS - 1; b++) { const d = (load[b] - load[b + 1]) * clamp(flow * 2.2, 0, 0.45); load[b] -= d; load[b + 1] += d; }
    if (angle > 0.02) for (let b = BINS - 1; b > 0; b--) { const d = load[b - 1] * clamp(angle * flow * 5, 0, 0.6); load[b - 1] -= d; load[b] += d; }
    if (angle < -0.02) for (let b = 0; b < BINS - 1; b++) { const d = load[b + 1] * clamp(-angle * flow * 5, 0, 0.6); load[b + 1] -= d; load[b] += d; }
    const rx = -bz, rz = bx;
    for (const [b, s] of [[0, -1], [BINS - 1, 1]]) {
      const spill = Math.max(0, load[b] - binCap) * 0.5 + load[b] * flow * 0.05;
      if (spill > 1e-5) { load[b] -= spill; this.deposit(x + rx * s * (half + 0.35), z + rz * s * (half + 0.35), spill); }
    }
    if (back) for (let b = 0; b < BINS; b++) if (load[b] > 0) {
      const u = ((b + 0.5) / BINS * 2 - 1) * half, v = load[b] < 0.004 ? load[b] : load[b] * clamp(dt * 7, 0, 1);
      load[b] -= v; this.deposit(x + rx * u + bx * 0.55, z + rz * u + bz * 0.55, v);
    }
    return { cut, fill };
  }

  tracks({ x, z, fx, fz, dir, moving }) {
    if (!moving) return;
    for (const s of [-1.42, 1.42]) this.box(x - fz * s, z + fx * s, fx, fz, 0.6, -2, 2, k => {
      if (this.loose[k] > 0.03) this.loose[k] *= 0.9;
      this.groom[k] = -1; this.dir[k] = dir; this.fresh[k] *= 0.93;
    });
  }

  // The tiller shaves and mixes: snow trades between neighbours until the strip
  // lies on the machine's own plane, then the comb leaves corduroy.
  tiller({ x, z, fx, fz, half, dir, quality, gx, gz, hour }) {
    const ks = [];
    this.box(x, z, fx, fz, half, -0.45, 0.45, k => ks.push(k));
    const c = this.c, nx = this.nx, mark = this._mark || (this._mark = new Uint8Array(this.mass.length));
    for (const k of ks) mark[k] = 1;
    for (const k of ks) this.loose[k] += (0.06 - this.loose[k]) * 0.4;
    for (let it = 0; it < 6; it++) for (const k of ks) {
      if (mark[k + 1]) this.trade(k, k + 1, gx * c, 0.22);
      if (mark[k + nx]) this.trade(k, k + nx, gz * c, 0.22);
    }
    for (const k of ks) {
      mark[k] = 0;
      if (this.mass[k] < 0.05) { this.groom[k] = 0; continue; }
      this.groom[k] = quality; this.dir[k] = dir; this.when[k] = hour; this.fresh[k] = 0;
    }
  }
  trade(a, b, rise, rate) {              // rise = how much higher b should be than a
    const d = (this.h(a) - this.h(b) + rise) * rate;
    const m = d > 0 ? Math.min(d, this.mass[a]) : -Math.min(-d, this.mass[b]);
    this.mass[a] -= m; this.mass[b] += m;
  }

  // Loose snow slides once it is steeper than it can hold. Packed snow holds steeper.
  slump(x, z, r, rounds = 2) {
    const [i0, j0, i1, j1] = this.rect(x - r, z - r, x + r, z + r), nx = this.nx, c = this.c;
    for (let q = 0; q < rounds; q++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nx + i, hk = this.h(k);
      for (const n of [k + 1, k + nx]) {
        const d = hk - this.h(n), hi = d > 0 ? k : n, lo = d > 0 ? n : k, lim = (this.loose[hi] > 0.12 ? 0.78 : 1.5) * c, e = Math.abs(d) - lim;
        if (e > 0) {
          const m = Math.min(this.mass[hi], e * 0.22);
          this.loose[lo] = (this.loose[lo] * this.mass[lo] + Math.max(0.15, this.loose[hi]) * m) / (this.mass[lo] + m || 1);
          this.mass[hi] -= m; this.mass[lo] += m; if (m > 0.004) this.groom[lo] *= 0.6;
        }
      }
    }
  }

  // Snowfall is laid down a band of rows at a time so a storm costs the same every frame.
  // `weight` says where the wind drops more or less of it. With `wind` (metres per second),
  // loose snow also hops downwind, out of exposed spots and into sheltered ones.
  storm(metresPerSecond, dt, { bands = 60, weight = null, wind = null } = {}) {
    const nx = this.nx, rows = Math.ceil(this.nz / bands), j0 = this.stormRow, j1 = Math.min(this.nz - 1, j0 + rows - 1), base = metresPerSecond * dt * bands;
    let sum = 0, a = j0, b = j1;
    for (let k = j0 * nx, e = (j1 + 1) * nx; k < e; k++) {
      const l = this.loose[k], add = weight ? base * weight[k] : base;
      this.loose[k] = clamp((l * this.mass[k] + add * 6) / (this.mass[k] + add * 6 + 1e-6), -1, 0.95);
      this.mass[k] += add; this.fresh[k] += add; sum += add;
      this.groom[k] *= Math.max(0, 1 - add * 22);
    }
    const speed = wind ? Math.hypot(wind[0], wind[1]) : 0;
    if (speed > 4) {
      const hop = 3 + (this.hop = ((this.hop || 0) * 5 + 3) % 16), di = Math.round(wind[0] / speed * hop), dj = Math.round(wind[1] / speed * hop), q = (speed - 4) * 0.0004 * dt * bands;
      for (let j = Math.max(j0, -dj); j <= Math.min(j1, this.nz - 1 - dj); j++) for (let i = Math.max(0, -di), e = Math.min(nx, nx - di); i < e; i++) {
        const k = j * nx + i, l = this.loose[k]; if (l < 0.2) continue;
        const t = k + dj * nx + di, m = Math.min(this.mass[k] * 0.3, q * l * clamp(0.35 + (this.h(k) - this.h(t)) * 3, 0, 1));
        this.loose[t] = (this.loose[t] * this.mass[t] + l * m) / (this.mass[t] + m || 1);
        this.mass[k] -= m; this.mass[t] += m; this.fresh[t] += m; this.fresh[k] = Math.max(0, this.fresh[k] - m); this.groom[t] *= 1 - Math.min(1, m * 6);
      }
      a = Math.max(0, Math.min(j0, j0 + dj)); b = Math.min(this.nz - 1, Math.max(j1, j1 + dj));
    }
    this.stormRow = j1 + 1 >= this.nz ? 0 : j1 + 1;
    this.touch([0, a, nx - 1, b]);
    return sum * this.c * this.c;
  }
}

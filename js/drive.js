// How the cat drives and works the snow. No graphics, so it can be tested in Node.
import { targetHeight, jumpShape, JUMP } from './levels.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const CAT = { blade: 2.3, tiller: 2.75, bladeZ: 3.15, tillerZ: -3.5, vmax: 6, vtill: 4.7 };

export class Drive {
  constructor(field, level, { x, z, yaw = 0, park = false }) {
    Object.assign(this, { f: field, L: level, x, z, yaw, park, v: 0, turn: 0, pitch: 0, roll: 0, y: 0 });
    this.offset = 0.7; this.want = 0.7; this.angle = 0; this.till = false; this.tillDrop = 0; this.assist = true;
    this.work = { cut: 0, fill: 0 }; this.travelled = 0; this.quality = 1; this.hour = 22; this.edgeY = 0;
    this.pose(1);
  }
  get fx() { return Math.sin(this.yaw); } get fz() { return Math.cos(this.yaw); }
  pose(a) {
    const { fx, fz, f } = this, at = (u, w) => f.surface(this.x - fz * u + fx * w, this.z + fx * u + fz * w);
    let F = 0, B = 0, R = 0, Lf = 0;
    for (const u of [-1.6, -1.2, 1.2, 1.6]) for (const w of [-1.8, -0.9, 0.9, 1.8]) { const h = at(u, w); w > 0 ? F += h : B += h; u > 0 ? R += h : Lf += h; }
    F /= 8; B /= 8; R /= 8; Lf /= 8;
    this.y += ((F + B) / 2 - this.y) * a;
    this.pitch += (Math.atan2(F - B, 2.7) - this.pitch) * a;
    this.roll += (Math.atan2(R - Lf, 2.8) - this.roll) * a;
  }
  step(inp, dt) {
    const f = this.f, load = f.loadVolume, cap = this.park ? 5.5 : 5;
    const top = this.till && inp.go > 0 ? CAT.vtill : CAT.vmax;
    const grade = Math.sin(this.pitch) * Math.sign(inp.go || 1);
    let goal = inp.go * top * (inp.go < 0 ? 0.75 : 1) * clamp(1 - grade * 0.9, 0.35, 1.12) * (1 - 0.42 * clamp(load / cap, 0, 1));
    if (inp.slow) goal *= 0.45;
    this.v += clamp(goal - this.v, -7 * dt, 4.2 * dt);
    const steer = inp.steer * (0.72 - 0.05 * Math.abs(this.v));
    this.turn += (steer - this.turn) * Math.min(1, dt * 5);
    this.yaw += this.turn * dt * (this.v < -0.1 ? -1 : 1);
    this.want = clamp(this.want + inp.blade * dt * 0.75, -0.3, 1.1);
    this.offset += clamp(this.want - this.offset, -1.6 * dt, 1.6 * dt);
    this.angle = clamp(this.angle + inp.angle * dt * 0.8, -0.5, 0.5);
    this.tillDrop += ((this.till ? 1 : 0) - this.tillDrop) * Math.min(1, dt * 5);

    const n = Math.max(1, Math.ceil(Math.abs(this.v) * dt / 0.15)), d = dt / n;
    this.work.cut = this.work.fill = 0;
    for (let q = 0; q < n; q++) this.sub(d, cap);
    f.slump(this.x + this.fx * 3, this.z + this.fz * 3, 4.6, 1);
    f.touch(f.rect(this.x - 8, this.z - 8, this.x + 8, this.z + 8));
    this.pose(Math.min(1, dt * 9));
    this.travelled += Math.abs(this.v) * dt;
  }
  sub(dt, cap) {
    const f = this.f, L = this.L, { fx, fz } = this;
    this.x += fx * this.v * dt; this.z += fz * this.v * dt;
    const c = L.centre(this.z), lim = L.half + 1.5;
    this.x = clamp(this.x, c - lim, c + lim); this.z = clamp(this.z, 7, f.L - 8);
    const bx = this.x + fx * CAT.bladeZ, bz = this.z + fz * CAT.bladeZ;
    const plane = this.y + Math.tan(this.pitch) * CAT.bladeZ;
    let edge;
    if (this.park && this.assist && Math.abs(this.offset) < 0.32) {     // grade control follows the design
      edge = (x, z) => targetHeight(L, x, z) + this.offset + (jumpShape(x, z) > 0.02 ? 0.05 : 0);
      this.edgeY = edge(bx, bz);
    } else {
      const base = this.assist ? f.smoothSurface(bx, bz, 3.8) : plane;
      const gx = this.assist ? (f.smoothSurface(bx + 2, bz, 3) - f.smoothSurface(bx - 2, bz, 3)) / 4 : 0;
      const gz = this.assist ? (f.smoothSurface(bx, bz + 2, 3) - f.smoothSurface(bx, bz - 2, 3)) / 4 : 0;
      this.edgeY = base + this.offset;
      edge = (x, z) => this.edgeY + gx * (x - bx) + gz * (z - bz);
    }
    const w = f.blade({ x: bx, z: bz, fx, fz, half: CAT.blade, angle: this.angle, edge, speed: this.v, dt, cap });
    this.work.cut += w.cut; this.work.fill += w.fill;
    f.tracks({ x: this.x, z: this.z, fx, fz, dir: this.yaw, moving: Math.abs(this.v) > 0.05 || Math.abs(this.turn) > 0.1 });
    if (this.till && this.v > 0.25) {
      const fast = clamp((this.v - 4.9) / 1.2, 0, 1), twist = clamp((Math.abs(this.turn) - 0.22) / 0.4, 0, 1);
      this.quality = 1 - 0.45 * fast - 0.5 * twist;
      const gy = Math.tan(this.pitch), gr = Math.tan(this.roll);
      f.tiller({ x: this.x + fx * CAT.tillerZ, z: this.z + fz * CAT.tillerZ, fx, fz, half: CAT.tiller, dir: this.yaw, quality: this.quality,
        gx: gy * fx - gr * fz, gz: gy * fz + gr * fx, hour: this.hour });
    }
  }
}

// How each one handles. Skis bite and change edges faster and can pole along the flats.
// A board floats better in deep snow, pops higher and holds a wider arc.
export const GEAR = {
  board: { edge: 6, turn: 9, glide: 0.05, powder: 0.09, scrub: 0.55, tuck: 0.0028, pop: 2.8, push: 0 },
  ski: { edge: 9, turn: 10.5, glide: 0.043, powder: 0.12, scrub: 0.62, tuck: 0.0024, pop: 2.3, push: 1.7 },
};
// The morning ride. A point on snow: gravity, edges, air, spins and landings.
export class Ride {
  constructor(field, x, z, kind = 'board') {
    Object.assign(this, { kind, gear: GEAR[kind], spin: 0, spun: 0, f: field, x, z, y: field.surface(x, z), vx: 0, vy: 0, vz: 1.5, air: false, airTime: 0, lean: 0, brake: 0, flip: 0, heading: 0 });
    this.best = { air: 0, dist: 0, efh: 0 }; this.landings = []; this.shake = 0; this.top = 0; this.pop = 0;
  }
  leave() { this.air = true; this.spinV = 0; this.pushing = false; this.airTime = 0; this.tx = this.x; this.tz = this.z; }
  ground(x, z) { return this.f.smoothSurface(x, z, 0.6); }
  // Leave a mark: two thin lines from skis, one wider trench from a board. Snow is pressed and pushed aside, never lost.
  carve() {
    const f = this.f, fx = Math.sin(this.heading), fz = Math.cos(this.heading), wide = this.kind === 'ski', skid = this.brake ? 0.55 : 0;
    for (const u of skid ? [-0.5, -0.3, -0.1, 0.1, 0.3, 0.5] : wide ? [-0.15, 0.15] : [-0.06, 0.06]) for (const w of [-0.12, 0, 0.12]) {
      const x = this.x - fz * u + fx * w, z = this.z + fx * u + fz * w; if (!f.inside(x, z)) continue; const k = f.index(x, z), side = Math.sign(this.lean || u) * -1, t = f.index(x - fz * 0.2 * side, z + fx * 0.2 * side), m = Math.min(f.mass[k] * 0.02, 0.003 + Math.abs(this.lean) * 0.006);
      if (f.loose[k] > 0) f.loose[k] *= 0.72; f.groom[k] = Math.min(f.groom[k], 0.1) * 0.8; if (t !== k) { f.mass[k] -= m; f.mass[t] += m; }
    }
    f.touch(f.rect(this.x - 0.9, this.z - 0.9, this.x + 0.9, this.z + 0.9));
  }
  get speed() { return Math.hypot(this.vx, this.vy, this.vz); }
  step(inp, dt) {
    const g = 9.81, e = 0.35, G = this.gear; this.tucked = !!inp.tuck; this.grab = !!inp.grab;
    const gx = (this.ground(this.x + e, this.z) - this.ground(this.x - e, this.z)) / (2 * e), gz = (this.ground(this.x, this.z + e) - this.ground(this.x, this.z - e)) / (2 * e);
    const il = 1 / Math.hypot(gx, 1, gz), nx = -gx * il, ny = il, nz = -gz * il;
    this.lean += (inp.steer - this.lean) * Math.min(1, dt * G.edge); this.brake = inp.brake ? 1 : 0;
    if (!this.air) {
      const v = this.speed, k = this.f.index(this.x, this.z), loose = Math.max(0, this.f.loose[k]), bare = this.f.mass[k] < 0.08;
      const an = g * ny; this.vx += nx * an * dt; this.vy += (ny * an - g) * dt; this.vz += nz * an * dt;
      const drag = (G.glide + loose * G.powder + (bare ? 0.7 : 0) + this.brake * G.scrub + Math.abs(this.lean) * 0.07) * g * ny + (inp.tuck ? G.tuck : 0.0042) * v * v, s = Math.max(0, 1 - drag * dt / Math.max(v, 0.5));
      this.vx *= s; this.vy *= s; this.vz *= s;
      this.pushing = !!(G.push && inp.tuck && !inp.brake && v < 4.5); if (this.pushing) { this.vx += Math.sin(this.heading) * G.push * dt; this.vz += Math.cos(this.heading) * G.push * dt; }
      this.spin *= Math.exp(-dt * 7);
      const a = this.lean * dt * G.turn / Math.max(5, v), ca = Math.cos(a), sa = Math.sin(a), vx = this.vx; this.vx = vx * ca + this.vz * sa; this.vz = this.vz * ca - vx * sa;
      const dot = this.vx * nx + this.vy * ny + this.vz * nz; this.vx -= dot * nx; this.vy -= dot * ny; this.vz -= dot * nz;
      // Gravity can't bend the path as fast as the snow falls away: the board leaves the ground.
      if (dot - g * ny * dt > 0.05) { this.vx += dot * nx; this.vy += dot * ny; this.vz += dot * nz; this.leave(); }
      if (inp.pop) { this.vy += G.pop; this.leave(); }
      const rough = Math.abs(this.f.surface(this.x, this.z) - this.ground(this.x, this.z)); this.shake += (Math.min(1, rough * 14) * Math.min(1, v / 9) - this.shake) * Math.min(1, dt * 8);
      this.carve(v * dt);
    } else { this.vy -= g * dt; this.airTime += dt; this.shake *= 0.9; this.vx += this.lean * dt * 1.2; this.spinV += (inp.steer * 8.5 - this.spinV) * Math.min(1, dt * 5); this.spin += this.spinV * dt; }
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt; this.top = Math.max(this.top, this.speed);
    const s = this.ground(this.x, this.z);
    if (this.air) {
      if (this.y <= s) {
        const dot = this.vx * nx + this.vy * ny + this.vz * nz, efh = dot < 0 ? dot * dot / (2 * g) * (1 - 0.5 * Math.max(0, this.f.loose[this.f.index(this.x, this.z)])) : 0;   // equivalent fall height
        if (this.airTime > 0.25) { const L = { air: this.airTime, dist: Math.hypot(this.x - this.tx, this.z - this.tz), efh, z: this.z }; this.landings.push(L); if (L.air > this.best.air) this.best = L; this.hit = efh; }
        if (dot < 0) { this.vx -= dot * nx; this.vy -= dot * ny; this.vz -= dot * nz; if (efh > 1.3) { this.vx *= 0.55; this.vz *= 0.55; } }
        // A spin that comes round to straight rides away clean. Land it sideways and it costs you.
        const turns = Math.round(this.spin / Math.PI), off = Math.abs(this.spin - turns * Math.PI); this.spun = turns * 180; this.caught = this.airTime > 0.25 && off > 0.85;
        if (this.caught) { this.vx *= 0.45; this.vz *= 0.45; this.spun = 0; } if (this.airTime > 0.25) this.landings[this.landings.length - 1].spun = Math.abs(this.spun); this.spin -= turns * Math.PI;
        this.air = false; this.airTime = 0; this.y = s;
      }
    } else this.y = s;
    const c = this.f; this.x = clamp(this.x, c.ox + 4, c.ox + c.W - 4);
    if (this.speed > 0.6) this.heading = Math.atan2(this.vx, this.vz);
  }
}

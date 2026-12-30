// Runs the real snow and driving code with a simple autopilot: is snow conserved,
// and can each contract actually be completed in one night?
import assert from 'node:assert';
import { ELK, CINDER, JUMP, makeField, scoreRun, scoreJump, targetHeight, scoreRoad, stormWeight } from '../js/levels.js';
import { Drive, Ride } from '../js/drive.js';
const BLIZZARD = 0.0009, DT = 1 / 60, idle = { go: 0, steer: 0, blade: 0, angle: 0 };
const only = process.argv[2];            // node test/sim.test.js run|jump|blizzard, or everything
const part = n => !only || only === n;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const aim = (d, x, z) => Math.max(-1, Math.min(1, wrap(Math.atan2(x - d.x, z - d.z) - d.yaw) * 3));
const near = (a, b, t, m) => assert(Math.abs(a - b) < t, `${m}: ${a} vs ${b}`);

if (part('run')) { // Night one
  const f = makeField(ELK), d = new Drive(f, ELK, { x: ELK.centre(9) - 10, z: 9 }), before = f.totalSnow(); let t = 0;
  console.log('elk before', scoreRun(f, ELK));
  const lanes = [-10.3, -5.2, 0, 5.2, 10.3]; d.till = true; d.want = -0.02;
  lanes.forEach((u, i) => {
    const down = i % 2 === 0; let guard = 0;
    while ((down ? d.z < 226 : d.z > 10) && guard++ < 12000) {
      const z = d.z + (down ? 7 : -7); d.step({ ...idle, go: 1, steer: aim(d, ELK.centre(z) + u, z) }, DT); t += DT;
    }
    guard = 0; const next = lanes[i + 1]; if (next === undefined) return;
    while (Math.abs(wrap(d.yaw - (down ? Math.PI : 0))) > 0.12 && guard++ < 1500) { d.step({ ...idle, go: 0.35, steer: 1 * (down ? 1 : -1) }, DT); t += DT; }
  });
  d.step({ ...idle, go: -1 }, DT);
  const s = scoreRun(f, ELK); console.log('elk after', s, 'seconds', t.toFixed(0));
  near(f.totalSnow(), before, before * 0.0005, 'snow conserved on Elk Hollow');
  assert(s.cover > 0.8, 'the run can be covered'); assert(t < 480, 'inside one night');
  const r = new Ride(f, ELK.centre(9), 9); let rt = 0; while (r.z < 222 && rt < 90) { r.step({ steer: Math.max(-1, Math.min(1, (ELK.centre(r.z + 8) - r.x) * 0.25 - r.vx * 0.12)) }, DT); rt += DT; }
  console.log('ride', rt.toFixed(1), 's top', (r.top * 3.6).toFixed(0), 'km/h'); assert(r.z >= 222);
}
const testJump = (f, tag, kind) => {
  const r = new Ride(f, 0, JUMP.dropIn, kind); let rt = 0; while (r.z < 175 && rt < 60) { r.step({ steer: Math.max(-1, Math.min(1, -r.x * 0.4 - r.vx * 0.3)) }, DT); rt += DT; }
  console.log(tag, 'landing', r.best, 'top', (r.top * 3.6).toFixed(0)); return r;
};
if (part('jump')) { // A perfect takeoff, to check the design itself
  const f = makeField(CINDER); for (let j = 0, k = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++, k++) { f.loose[k] = 0; f.mass[k] = targetHeight(CINDER, f.ox + (i + .5) * f.c, (j + .5) * f.c) - f.ground[k]; }
  for (const kind of ['board', 'ski']) { const before = f.totalSnow(), r = testJump(f, 'ideal ' + kind, kind); assert(r.best.air > 0.6 && r.best.efh < 1.2); near(f.totalSnow(), before, 0.01, 'riding only moves snow'); }
  // Spins: all the way round lands clean, half a quarter turn short does not
  for (const [turn, clean] of [[Math.PI * 2, true], [Math.PI * 1.5, false]]) { const r = new Ride(f, 0, JUMP.dropIn); let g = 0; while (!r.landings.length && g++ < 1500) { if (r.air && r.airTime > 0.1 && !r.did) { r.did = 1; r.spin = turn; } r.step({ steer: 0 }, DT); } assert(r.caught === !clean, 'spin landing'); if (clean) assert(r.spun === 360); }
}
for (const state of part('jump') ? ['build', 'buried'] : []) {
  const f = makeField(CINDER, state), d = new Drive(f, CINDER, { x: 0, z: state === 'build' ? 64 : 98, park: true }), before = f.totalSnow(); let t = 0, runs = 0;
  console.log(state, 'before', scoreJump(f, CINDER));
  const go = (c, stop) => { let g = 0; while (!stop() && g++ < 3000) { d.step({ ...idle, ...c() }, DT); t += DT; } };
  while (t < 440 && scoreJump(f, CINDER).shape < 0.93) {
    const x = [0, -1.6, 1.6][runs % 3]; runs++;
    d.want = 0; go(() => ({ go: 1, steer: aim(d, x, d.z + 6) }), () => d.z > JUMP.lip - (state === 'build' ? 2.6 : -4));
    d.want = 0.8; go(() => ({ go: -1, steer: -aim(d, x, d.z + 9) }), () => d.z < (state === 'build' ? 68 : 98));
    if (runs % 4 === 0) console.log(' ', runs, 'pushes', t.toFixed(0), 's', scoreJump(f, CINDER));
  }
  const s = scoreJump(f, CINDER); console.log(state, 'after', s, 'seconds', t.toFixed(0), 'pushes', runs);
  near(f.totalSnow(), before, before * 0.0005, 'snow conserved on Cinder Peak'); testJump(f, state);
  assert(s.shape > 0.75, state + ' can be finished');
}
if (part('blizzard')) { // Blizzard: only the sky adds snow, the wind just moves it, and the road can be kept open
  const f = makeField(ELK, 'storm'), w = stormWeight(ELK, f), d = new Drive(f, ELK, { x: ELK.centre(12) - 2.6, z: 12 }); d.till = true; d.want = 0;
  let total = f.totalSnow(), t = 0, sum = 0, n = 0, dir = 1, lane = -2.6; const at = f.totalSnow();
  while (t < 480) {
    const gust = 11 + 6 * Math.sin(t / 7);
    total += f.storm(BLIZZARD, DT, { weight: w, wind: [gust * 0.86, gust * 0.5] });
    if (dir > 0 ? d.z > 224 : d.z < 11) { dir = -dir; lane = -lane; }
    const z = d.z + dir * 7, off = wrap(d.yaw - (dir > 0 ? 0 : Math.PI)); const turning = Math.abs(off) > 0.5;
    d.step({ ...idle, go: turning ? 0.35 : 1, steer: turning ? 1 : aim(d, ELK.centre(z) + lane, z) }, DT); t += DT;
    if (t > 90 && n++ % 60 === 0) sum += scoreRoad(f, ELK);
  }
  const avg = sum / Math.ceil(n / 60); console.log('blizzard road open', avg.toFixed(2), 'fell', ((total - at) / f.W / f.L).toFixed(2), 'm');
  near(f.totalSnow(), total, total * 0.001, 'snow accounted for in a blizzard'); assert(avg > 0.5 && avg < 0.97, 'hard but possible');
  const idleField = makeField(ELK, 'storm'); for (let i = 0; i < 480 * 60; i++) idleField.storm(BLIZZARD, DT, { weight: w, wind: [10, 5] }); assert(scoreRoad(idleField, ELK) < 0.1, 'left alone, the road closes');
}
console.log('all good');

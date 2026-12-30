import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { ELK, CINDER, JUMP, ROAD, makeField, scoreRun, scoreJump, scoreRoad, stormWeight, noise } from './levels.js';
import { Drive, Ride, CAT } from './drive.js';
import * as S from './scene.js';
import { CatModel } from './cat.js';
import { Rider } from './rider.js';
import { skyReflections, reflect, cover } from './layers.js';
import { Snowfall, Spray, Clods, StormShader, lightCone } from './fx.js';
import { detailTexture } from './detail.js';
import { Sound } from './audio.js';

const $ = id => document.getElementById(id), clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, money = v => '$' + Math.round(v).toLocaleString('en-US'), pct = v => Math.round(v * 100) + '%';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NIGHT = 480, BLIZZARD = 0.0009, CALL = 85, BLADE = 2600, HAUL = 300, SAVE = 'nightcat1';

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const cam = new THREE.PerspectiveCamera(58, 1, 0.08, 2400), rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
const composer = new EffectComposer(renderer, rt), rp = new RenderPass(new THREE.Scene(), cam), bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.65, 1.0); const air = new ShaderPass(StormShader), A = air.uniforms; air.enabled = false; { const r = air.render; air.render = function (g, w, read, ...o) { A.tDepth.value = read.depthTexture; r.call(this, g, w, read, ...o); }; } composer.addPass(rp); composer.addPass(air); composer.addPass(bloom); composer.addPass(new OutputPass());
let quality = Math.min(devicePixelRatio || 1, 1.75);
function resize() { const w = innerWidth, h = innerHeight; cam.aspect = w / h; cam.updateProjectionMatrix(); renderer.setPixelRatio(quality); renderer.setSize(w, h, false); composer.setPixelRatio(quality); composer.setSize(w, h); if (W) { W.spray.U.px.value = h * quality / 900; W.fall.U.res.value.set(w * quality / 2, h * quality / 2); } }

const screen = document.createElement('canvas'); screen.width = 256; screen.height = 192; const sx = screen.getContext('2d'), screenTex = new THREE.CanvasTexture(screen); screenTex.colorSpace = THREE.SRGBColorSpace;
const near = document.createElement('canvas'); near.width = 96; near.height = 72; const nx = near.getContext('2d'), nImg = nx.createImageData(96, 72), stx = $('strip').getContext('2d'), sImg = stx.createImageData(64, 240);

const G = { mode: 'title', cash: 1000, blade: false, day: 1, storm: null, time: 0, sun: 0, gear: 'board', cam: 'chase', orbit: 0, tilt: 0, zoom: 1, t: 0, nights: 0, log: [], paused: false };
const snd = new Sound(), catModel = new CatModel(screenTex, detailTexture(renderer)), riders = { board: new Rider('board', detailTexture(renderer)), ski: new Rider('ski', detailTexture(renderer)) }, maps = skyReflections(renderer, S.sky);
let rider = riders.board;
let W = null, D = null, R = null, job = null, score = null;

// ---------- world ----------
function build(L, state) {
  if (W) { W.scene.remove(catModel.root, riders.board.root, riders.ski.root); W.U.uSnow.value.dispose(); W.U.uGround.value.dispose(); W.own.forEach(m => { m.traverse(o => { o.geometry?.dispose(); }); }); }
  const scene = new THREE.Scene(), f = makeField(L, state), U = S.snowUniforms(f, renderer), mat = S.snowMaterial(U), mesh = new S.SnowMesh(f, mat), sky = S.sky(), far = S.farTerrain(L, f, U.uDetail.value), rg = S.ranges(L.seed, U.uDetail.value), tr = S.trees(L, U.uDetail.value), lf = S.lift(L, U.uDetail.value), po = S.poles(L), fall = new Snowfall(), spray = new Spray(), clods = new Clods(U.uDetail.value);
  scene.fog = new THREE.FogExp2(0x0a1426, 0.0032);
  const hemi = new THREE.HemisphereLight(0x8fb2e6, 0x223044, 0.3), moon = new THREE.DirectionalLight(0xa9c4f5, 0.55); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); const sc = moon.shadow.camera; sc.left = sc.bottom = -48; sc.right = sc.top = 48; sc.near = 10; sc.far = 260; moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.12;
  const cones = [0.75, -0.75].map(x => { const c = lightCone(); c.position.set(x, 3.28, 1.25); c.rotation.set(0.2, x * 0.12, 0); catModel.body.add(c); return c; });
  if (W) W.cones.forEach(c => catModel.body.remove(c));
  scene.add(mesh.group, sky, far, rg, tr, lf, po, fall.mesh, spray.mesh, clods.mesh, hemi, moon, moon.target, catModel.root, riders.board.root, riders.ski.root);
  let ghost = null; if (L === CINDER) { ghost = new S.Ghost(L, f); scene.add(ghost.mesh); }
  W = { L, f, U, mat, mesh, sky, rg, lf, fall, spray, clods, trees: tr, blow: 0, gust: 0, wind: new THREE.Vector3(2.4, -1.8, 0.8), blown: new THREE.Vector3(), hemi, moon, cones, ghost, scene, snowing: 0, fell: 0, stormRate: 0, own: [mesh.group, sky, far, rg, tr, lf, po, fall.mesh, spray.mesh, clods.mesh] }; A.uDetail.value = U.uDetail.value; A.uGround.value = U.uGround.value; A.uOrg.value = U.uOrg.value; A.uGrid.value = U.uGrid.value; A.uCell.value = f.c; rp.scene = scene; riders.board.root.visible = riders.ski.root.visible = false; catModel.root.visible = true; R = null; resize(); sun(0);
}
const C = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
function sun(d) {                                   // 0 is deep night, 1 is first light on the slope
  G.sun = d; const w = W, over = Math.max(w.snowing, w.blow); w.sky.U.uDay.value = w.U.uDay.value = w.fall.U.day.value = d; w.sky.U.uCloud.value = Math.min(1, over * 1.3);
  w.moon.color.copy(C(0xa9c4f5, 0xffc9a0, d)); w.moon.intensity = lerp(0.62 * (1 - over * 0.7), 3.6, d); w.hemi.color.copy(C(0x7ea2dc, 0x9fc0f2, d)); w.hemi.groundColor.copy(C(0x1c2a42, 0x8d95ac, d)); w.hemi.intensity = lerp(0.42, 1.35, d);
  w.scene.fog.color.copy(C(0x0a1426, 0xd9b3b0, d)); w.scene.fog.density = lerp(0.003 + over * 0.004, 0.0014, d);
  const k = 0.55; w.rg.mats.forEach((m, i) => m.color.copy(C([0x3b4c70, 0x2f3f61, 0x26344f][i], [0xf2c3bd, 0xd6b2bd, 0xa7a5c2][i], d)).multiplyScalar(lerp(k, 1, d))); w.rg.mats.forEach(m => { m.emissive.copy(m.color); m.emissiveIntensity = lerp(0.34, 0.45, d); });
  catModel.setLights(1 - d, G.low); w.cones.forEach(c => { c.material.uniforms.k.value = (0.011 + over * 0.06) * (1 - d); }); w.lf.glow.color.setRGB(lerp(3.2, 0.9, d), lerp(1.9, 0.7, d), lerp(0.8, 0.5, d)); w.fall.U.on.value = 1 - d;
  reflect(maps, d); w.spray.U.col.value.copy(C(0x8796ab, 0xffffff, d)); 
}

// ---------- input ----------
const K = {}, touch = { x: 0, y: 0 }, held = {};
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; const k = e.code; if (/^(Arrow|Space|Enter|NumpadEnter)/.test(k) && !$('hud').hidden && !G.paused) e.preventDefault();
  if (e.repeat) return; K[k] = 1; if ($('hud').hidden) return;
  if (k === 'KeyP' || k === 'Escape') pause(); if (G.paused) return;
  if (k === 'KeyF') bladeKey(); if (k === 'Space' || k === 'KeyT') tillKey(); if (k === 'KeyC') camKey(); if (k === 'KeyG' && D) { D.assist = !D.assist; hint(D.assist ? 'Blade assist on: it follows the slope for you' : 'Blade assist off: the blade moves with the cat', 3); }
  if (k === 'KeyL') lightKey(); if (k === 'KeyB' && G.job === 'free' && G.mode === 'night') { G.wild = !G.wild; hint(G.wild ? 'Here it comes. <kbd>B</kbd> calls it off.' : 'The wind is dropping.', 4); }
  if (k === 'KeyM') { snd.mute(!snd.muted); hint(snd.muted ? 'Sound off' : 'Sound on', 1.5); } if (k === 'Enter') endKey();
});
addEventListener('keyup', e => { K[e.code] = 0; }); addEventListener('blur', () => { for (const k in K) K[k] = 0; });
const bladeKey = () => { if (G.mode === 'night') { D.want = D.want > 0.3 ? 0 : 0.7; G.did.blade = 1; } };
const tillKey = () => { if (G.mode === 'night') { D.till = !D.till; G.did.till = 1; } else if (G.mode === 'ride') held.pop = 1; };
const lightKey = () => { if (G.mode !== 'night') return; G.low = !G.low; G.did.lights = 1; sun(G.sun); hint(G.low ? 'High beams off' : 'High beams on', 1.5); };
const camKey = () => { G.cam = G.cam === 'chase' ? 'cab' : 'chase'; G.orbit = G.tilt = 0; G.snap = 1; };
const endKey = () => { if (G.mode === 'night') askEnd(); else if (G.mode === 'ride') finishRide(); };
let drag = null; const view = $('view');
view.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; view.setPointerCapture(e.pointerId); }); view.addEventListener('pointermove', e => { if (!drag) return; G.orbit -= (e.clientX - drag[0]) * 0.006; G.tilt = clamp(G.tilt + (e.clientY - drag[1]) * 0.004, -0.35, 0.9); drag = [e.clientX, e.clientY]; G.still = 0; }); view.addEventListener('pointerup', () => { drag = null; });
view.addEventListener('wheel', e => { e.preventDefault(); G.zoom = clamp(G.zoom * (1 + Math.sign(e.deltaY) * 0.08), 0.6, 2.2); }, { passive: false });
$('bCam').onclick = e => { camKey(); e.target.blur(); }; $('bLight').onclick = e => { lightKey(); e.target.blur(); }; $('bPause').onclick = e => { pause(); e.target.blur(); }; $('bEnd').onclick = e => { endKey(); e.target.blur(); };
{ const p = $('pad'), n = p.firstElementChild, mv = e => { const r = p.getBoundingClientRect(); touch.x = clamp((e.clientX - r.left - 66) / 50, -1, 1); touch.y = clamp((e.clientY - r.top - 66) / 50, -1, 1); n.style.transform = `translate(${touch.x * 40}px,${touch.y * 40}px)`; };
  p.onpointerdown = e => { p.setPointerCapture(e.pointerId); mv(e); p.onpointermove = mv; }; p.onpointerup = p.onpointercancel = () => { p.onpointermove = null; touch.x = touch.y = 0; n.style.transform = ''; };
  for (const b of document.querySelectorAll('#tb button')) { const k = b.dataset.k; b.onpointerdown = () => { if (k === 'blade') bladeKey(); else if (k === 'till') tillKey(); else if (k === 'light') lightKey(); else held[k] = 1; }; b.onpointerup = b.onpointerleave = () => { if (k === 'up' || k === 'down') held[k] = 0; }; } }
let padPrev = [];
function input() {
  const i = { go: (K.KeyW ? 1 : 0) - (K.KeyS ? 1 : 0), steer: (K.KeyA ? 1 : 0) - (K.KeyD ? 1 : 0), blade: (K.ArrowUp || held.up ? 1 : 0) - (K.ArrowDown || held.down ? 1 : 0), angle: (K.ArrowRight ? 1 : 0) - (K.ArrowLeft ? 1 : 0), slow: K.ShiftLeft || K.ShiftRight, brake: K.KeyS, tuck: K.KeyW, pop: held.pop, grab: K.Space };
  if (Math.abs(touch.x) > 0.15) i.steer -= touch.x; if (Math.abs(touch.y) > 0.2) i.go -= touch.y; if (touch.y > 0.5) i.brake = 1;
  const g = navigator.getGamepads?.()[0]; if (g) { const b = n => g.buttons[n]?.value || 0, hit = n => b(n) > 0.5 && !padPrev[n]; if (Math.abs(g.axes[0]) > 0.12) i.steer -= g.axes[0]; i.go += b(7) - b(6); i.blade += b(5) - b(4); if (Math.abs(g.axes[2]) > 0.2) i.angle += g.axes[2]; if (hit(0)) tillKey(); if (hit(2)) bladeKey(); if (hit(3)) camKey(); if (b(6) > 0.4) i.brake = 1; if (b(7) > 0.4) i.tuck = 1; padPrev = g.buttons.map(q => q.value > 0.5); }
  i.go = clamp(i.go, -1, 1); i.steer = clamp(i.steer, -1, 1); held.pop = 0; return i;
}

// ---------- messages ----------
let hintT = 0; function hint(h, s = 0) { if ($('hint').innerHTML !== h) $('hint').innerHTML = h; hintT = s; }
let radT = 0; const queue = []; function radio(who, what) { queue.push([who, what]); }
function radios(dt) { radT -= dt; if (radT < 0) { $('radio').classList.remove('on'); if (radT < -0.5 && queue.length) { const [a, b] = queue.shift(); $('radio').children[0].textContent = a; $('radio').children[1].textContent = b; $('radio').classList.add('on'); radT = 4 + b.length * 0.055; snd.radio(); } } }

// ---------- jobs ----------
const JOBS = {
  elk1: { L: ELK, state: 'worn', name: 'Elk Hollow: main run', pay: 2400, talk: [[2, 'Dispatch', 'Lifts are closed and patrol has swept. The run is yours until six.'], [80, 'Dispatch', 'Three spots on that run are down to dirt. There is snow piled along both edges if you want to push it in.'], [230, 'Snowmaking', 'Clear and cold up top. Anything you till before three will set up hard.'], [360, 'Dispatch', 'Two hours to opening. Finish what you have started.']] },
  elk2: { L: ELK, state: 'worn', name: 'Elk Hollow: second night', pay: 1700, talk: [[2, 'Dispatch', 'Back again? Good. Forecast says snow somewhere after midnight.'], [300, 'Dispatch', 'Anything you tilled before the snow is getting buried. Save a pass for the end if you can.']] },
  build: { L: CINDER, state: 'build', name: 'Cinder Peak: build the jump', pay: 3600, talk: [[2, 'Park crew', 'Landing is done. The takeoff is all yours. There is a pile of snow waiting just below you.'], [70, 'Park crew', 'The blade follows the design on its own when it is down. You just bring it snow.'], [240, 'Park crew', 'Do not forget the run-in. Riders need speed, so till it flat.']] },
  buried: { L: CINDER, state: 'buried', name: 'Cinder Peak: dig out the jump', pay: 4400, talk: [[2, 'Park crew', 'Two feet overnight. The jump is under there somewhere.'], [60, 'Park crew', 'Push the new snow off the end or out to the sides. The blade will stop at the design.'], [240, 'Park crew', 'Till the run-in too, or nobody will reach the landing.']] },
  blizzard: { L: ELK, state: 'storm', name: 'Elk Hollow: blizzard', pay: 5200, talk: [[2, 'Dispatch', 'Ninety kilometre gusts and the lifts are iced. Patrol still needs a road. Keep the middle of that run open.'], [210, 'Dispatch', 'Big gust coming through. If you lose the poles, slow down and trust the screen.'], [340, 'Snowmaking', 'Forty centimetres so far. None of it is staying where it lands.'], [430, 'Dispatch', 'Wind should ease by six. Hold that road a little longer.']] },
  free: { L: ELK, state: 'worn', name: 'Free groom', pay: 0, talk: [[2, 'Dispatch', 'No clock tonight. Enjoy it. Press B if you miss bad weather.']] },
};
const elk = () => job.L === ELK, wild = () => G.job === 'blizzard';
function goals() {
  const s = score; if (wild()) return [['Road open now', s.road, 0.7], ...(G.res < 1 ? [] : [['Patroller', [0, 0, 0.6, 1][G.res], 1, G.res === 3 ? 'Home safe' : G.res === 2 ? 'Take to the lodge' : beacon()]])];
  return elk() ? [['Corduroy', s.cover, 0.85], ['Bare spots filled', s.spots.reduce((a, b) => a + b, 0) / 3, 0.9], ['Smoothness', s.smooth, 0.7]] : [['Takeoff on design', s.shape, 0.85], ['Run-in tilled', s.runIn, 0.8]];
}
const beacon = () => { const d = Math.hypot(W.sled.position.x - D.x, W.sled.position.z - D.z); return d > 75 ? 'No signal' : `${Math.max(1, Math.round(d))} m away`; };
const grade = () => wild() ? clamp(0.6 * Math.min(1, (G.roadN ? G.roadSum / G.roadN : score.road) / 0.75) + 0.4 * [0, 0, 0.5, 1][G.res], 0, 1) : elk() ? clamp(0.45 * Math.min(1, score.cover / 0.92) + 0.27 * goals()[1][1] + 0.18 * Math.min(1, score.smooth / 0.8) + 0.1 * score.set, 0, 1) : clamp(0.72 * Math.min(1, score.shape / 0.92) + 0.28 * Math.min(1, score.runIn / 0.9), 0, 1);
const rescore = () => { score = wild() ? { road: scoreRoad(W.f, W.L) } : elk() ? scoreRun(W.f, W.L, 30) : scoreJump(W.f, W.L); };

function startNight(id) {
  job = JOBS[id]; G.job = id; build(job.L, job.state); G.time = 0; G.mode = 'night'; G.did = {}; G.said = 0; G.cam = 'chase'; G.orbit = G.tilt = 0; G.zoom = 1; G.snap = 1; queue.length = 0; radT = 0; W.fell = 0; G.low = G.wild = false; G.res = 0; G.held = G.roadSum = G.roadN = G.ping = 0;
  D = new Drive(W.f, W.L, job.L === ELK ? { x: ELK.centre(12) - (id === 'blizzard' ? 2.6 : 10.3), z: 12 } : { x: 0, z: id === 'build' ? 62 : 92, park: true }); D.want = D.offset = 0.7;
  G.snowAt = id === 'elk2' && G.storm !== 'miss' ? 180 : id === 'buried' ? 0 : id === 'build' ? 330 : 1e9; G.snowAmt = id === 'elk2' ? 0.75 : id === 'buried' ? 0.18 : 0.2;
  W.weight = stormWeight(ELK, W.f); W.blow = id === 'blizzard' ? 0.75 : 0;
  if (id === 'blizzard') {                 // somewhere along the edge of the run, a snowmobile is stuck
    const z = 80 + Math.random() * 105, s = Math.random() < 0.5 ? -1 : 1, x = ELK.centre(z) + s * (ELK.half - 1.6); W.sled = S.stranded(x, W.f.surface(x, z) - 0.05, z, s * 0.9 + 0.3); W.sled.visible = false; W.scene.add(W.sled); W.own.push(W.sled);
  }
  W.snowing = W.blow; $('bLight').hidden = !(id === 'blizzard' || id === 'free'); sun(0); rescore(); $('jobName').textContent = job.name; $('gauges').hidden = $('strip').hidden = false; $('bEnd').textContent = 'End shift'; $('bCam').hidden = false; show(null); $('hud').hidden = false; view.focus?.();
}
const hour = () => 22 + G.time / 60, clockText = h => { h = ((h % 24) + 24) % 24; const m = Math.floor(h * 60 + 0.01); return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
function teach() {
  if (hintT > 0) return; const d = G.did, k = matchMedia('(pointer:coarse)').matches; if (k) return hint('');
  if (D.travelled < 3) return hint('Drive with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>');
  if (!d.blade) return hint('Lower the blade with <kbd>F</kbd>');
  if (wild()) {
    if (G.res === 1) { const far = Math.hypot(W.sled.position.x - D.x, W.sled.position.z - D.z); return hint(far < 7 ? (Math.abs(D.v) > 0.5 ? 'You found them. Stop here.' : 'Hold still while they climb in') : 'Someone is stuck out here. Their beacon beeps faster as you get closer, and they have a red flare.'); }
    if (G.res === 2) return hint('Patroller aboard. Get them down to the lodge at the bottom of the run.');
    if (!d.till) return hint('Start the tiller with <kbd>Space</kbd>. The road is the bright strip on the map.');
    if (!d.lights) return hint('High beams light up the snow in the air and blind you. Turn them off with <kbd>L</kbd>');
    if (D.v > 4.95 && D.till) return hint('Too fast: the tiller is skipping.'); return hint(W.gust > 0.86 ? 'Whiteout. Follow the screen in the cab with <kbd>C</kbd>' : '');
  }
  if (elk() && !d.till) return hint('Start the tiller with <kbd>Space</kbd> to lay corduroy behind you');
  if (!d.trim && elk() && D.travelled > 60) { if (K.ArrowDown || K.ArrowUp) d.trim = 1; return hint('Trim the blade with <kbd>↑</kbd><kbd>↓</kbd>. Lower digs up snow to carry, higher lets it spill out.'); }
  if (!elk() && D.travelled < 70) return hint(G.job === 'build' ? 'Push the pile downhill into the blue grid. Blue needs snow, orange has too much, green is right.' : 'Push the snow off the orange grid. Green means you have reached the jump.');
  if (!elk() && score.shape > 0.8 && score.runIn < 0.3) return hint('The takeoff is close. Now till the run-in above it with <kbd>Space</kbd>');
  if (D.till && D.v > 4.95) return hint('Too fast: the tiller is skipping. Ease off for clean corduroy.');
  if (grade() > 0.93) return hint('That is excellent work. Press <kbd>Enter</kbd> to call it a night.');
  hint('');
}
function askEnd() { G.paused = true; panel(`<h2>End the shift?</h2><p>It is ${clockText(hour())}. The mountain opens at 06:00. Your work is worth ${money(job.pay * grade())} as it stands.</p><div class="row"><button class="btn" id="y">End shift</button><button class="btn two" id="n">Keep working</button></div>`); $('y').onclick = () => { G.paused = false; morning(); }; $('n').onclick = resume; }
function resume() { G.paused = false; show(null); }
function pause() {
  if (G.paused) return resume(); if (G.mode !== 'night' && G.mode !== 'ride') return; G.paused = true;
  panel(`<h2>Paused</h2>${KEYS}<div class="row"><button class="btn" id="y">Resume</button><button class="btn two" id="q">Quit to title</button></div>`); $('y').onclick = resume; $('q').onclick = () => { G.paused = false; title(); };
}
const KEYS = `<div class="keys"><div>Drive <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span></div><div>Blade down or up <kbd>F</kbd></div><div>Trim blade height <span><kbd>↑</kbd><kbd>↓</kbd></span></div><div>Angle blade <span><kbd>←</kbd><kbd>→</kbd></span></div><div>Tiller <kbd>Space</kbd></div><div>Creep <kbd>Shift</kbd></div><div>High beams <kbd>L</kbd></div><div>Cab or chase view <kbd>C</kbd></div><div>Blade assist <kbd>G</kbd></div><div>Blizzard, in free groom <kbd>B</kbd></div><div>Look around <kbd>drag</kbd></div><div>Sound <kbd>M</kbd></div></div>`;

// ---------- morning ----------
function morning() {
  rescore(); G.mode = 'dawn'; G.dawn = 0; G.grade = grade(); G.final = score; show(null); hint(''); $('gauges').hidden = $('strip').hidden = $('bLight').hidden = true; if (W.ghost) W.ghost.mesh.visible = false; D.till = false; W.stormRate = 0;
}
const top = () => elk() ? 12 : JUMP.dropIn - 6;
function pick() {                                   // the lifts are turning: what will it be?
  G.mode = 'pick'; $('hud').hidden = true; catModel.root.visible = false; for (const k in riders) { riders[k].root.visible = true; } G.orbit = G.tilt = 0; G.zoom = 1; G.snap = 1; hint('', 0);
  panel(`<h2>First chair. Skis or snowboard?</h2><p>You groomed it, so you ride it first.</p><div class="gear"><button class="btn${G.gear === 'board' ? '' : ' two'}" id="pBoard">Snowboard<small>Floats in powder, pops higher, wider arcs</small></button><button class="btn${G.gear === 'ski' ? '' : ' two'}" id="pSki">Skis<small>Quick edges, faster in a tuck, poles for the flats</small></button></div>`);
  $('pBoard').onclick = () => startRide('board'); $('pSki').onclick = () => startRide('ski'); $(G.gear === 'ski' ? 'pSki' : 'pBoard').focus({ preventScroll: true });
}
function startRide(kind = G.gear) {
  G.gear = kind; rider = riders[kind]; riders.board.root.visible = riders.ski.root.visible = false; show(null); $('hud').hidden = false; try { localStorage.setItem('nightcat-gear', kind); } catch {}
  G.mode = 'ride'; catModel.root.visible = false; rider.root.visible = true; const z = top(); R = new Ride(W.f, W.L.centre(z), z, kind); rider.dust.value = 0.2; R.wait = true; G.orbit = G.tilt = 0; G.zoom = 1; G.snap = 1; $('bEnd').textContent = 'Skip ride'; $('bCam').hidden = true;
  hint(matchMedia('(pointer:coarse)').matches ? 'First chair. Push the stick to drop in.' : 'First chair, and it is all yours. <kbd>W</kbd> to drop in, <kbd>A</kbd><kbd>D</kbd> to carve, <kbd>S</kbd> to brake, <kbd>Space</kbd> to pop. In the air, <kbd>A</kbd><kbd>D</kbd> spin and holding <kbd>Space</kbd> grabs.', 99);
}
function finishRide() {
  if (G.mode !== 'ride') return; G.mode = 'report'; const g = G.grade, pay = job.pay * g, b = R.best, s = G.final, landed = !elk() && R.landings.find(l => l.air > 0.4 && l.z > JUMP.lip);
  if (wild()) return stormReport(g, pay);
  G.cash += pay; G.nights++; snd.cash(); $('hud').hidden = true; const words = g > 0.9 ? 'Flawless. They are asking for you by name.' : g > 0.75 ? 'A good morning. The first riders are all smiles.' : g > 0.5 ? 'It is open, but people noticed the rough parts.' : 'They opened it with caution signs up.';
  const st = elk() ? [['Corduroy', pct(s.cover)], ['Bare spots filled', pct(s.spots.reduce((a, c) => a + c, 0) / 3)], ['Smoothness', pct(s.smooth)], ['Top speed', Math.round(R.top * 3.6) + ' km/h']] : [['Takeoff on design', pct(s.shape)], ['Run-in tilled', pct(s.runIn)], ...(landed ? [['Air time', landed.air.toFixed(1) + ' s'], ['Distance', landed.dist.toFixed(1) + ' m'], ['Landed like a drop of', landed.efh.toFixed(1) + ' m']] : [])];
  const note = !elk() ? (landed ? (landed.efh < 1.1 ? 'That landing was soft. The jump works.' : landed.z < 124 ? 'You came up short and hit the flat. Carry more speed off the takeoff.' : landed.z > 135 ? 'You flew past the steep part of the landing. Brake a little before the takeoff.' : 'That one hit your knees. Less speed off the takeoff will soften it.') : 'You never sent the jump, so the crew will test it themselves.') : '';
  G.log.push([job.name, pay]); const end = !elk() && G.job !== 'free', id = G.job;
  panel(`<h2>${words}</h2>${note ? `<p>${note}</p>` : ''}<div class="stats">${st.map(([a, v]) => `<div><b class="num">${v}</b><span>${a}</span></div>`).join('')}</div>${id === 'free' ? '' : `<p>You are paid <b style="font-size:24px;color:var(--ok)">${money(pay)}</b> of a possible ${money(job.pay)}. You now have ${money(G.cash)}.</p>`}<div class="row"><button class="btn" id="y">${id === 'free' ? 'Back to title' : end ? 'See how it ended' : 'Check the map'}</button><button class="btn two" id="r">Ride it again</button></div>`);
  $('y').onclick = () => { if (id === 'free') title(); else if (end) ending(g); else { G.day++; map(); } }; $('r').onclick = () => { G.cash -= pay; G.nights--; G.log.pop(); pick(); };
}

function stormReport(g, pay) {
  snd.cash(); $('hud').hidden = true; const road = G.roadN ? G.roadSum / G.roadN : score.road, home = G.res === 3;
  panel(`<h2>${home ? (g > 0.9 ? 'Everyone is home, and the road held' : 'Everyone is home') : G.res === 2 ? 'Morning found your patroller still in the cab' : G.res === 1 ? 'Another crew brought the patroller in' : 'You came in early'}</h2><p>${home ? 'Patrol is telling the story in the lodge already.' : 'The storm took more than it gave tonight.'} ${road > 0.75 ? 'They could have driven that road in a sedan.' : road > 0.5 ? 'The road was passable most of the night.' : 'The drifts had the road for most of the night.'}</p><div class="stats"><div><b class="num">${pct(road)}</b><span>Road open, all night</span></div><div><b class="num">${home ? clockText(22 + G.home / 60) : 'Not yet'}</b><span>Patroller home</span></div><div><b class="num">${Math.round(W.fell / W.f.W / W.f.L * 150)} cm</b><span>New snow</span></div><div><b class="num">${Math.round(R.top * 3.6)} km/h</b><span>Top speed in powder</span></div></div><p>A night like that pays <b style="font-size:24px;color:var(--ok)">${money(pay)}</b> of a possible ${money(job.pay)}.</p><div class="row"><button class="btn" id="y">Another blizzard</button><button class="btn two" id="r">Ride the powder again</button><button class="btn two" id="q">Back to title</button></div>`);
  $('y').onclick = () => startNight('blizzard'); $('r').onclick = pick; $('q').onclick = title;
}

// ---------- map ----------
function save() { try { localStorage.setItem(SAVE, JSON.stringify(keep())); } catch {} }
const keep = () => ({ at: 'map', cash: G.cash, blade: G.blade, day: G.day, storm: G.storm, nights: G.nights, log: G.log });
function map() {
  G.mode = 'map'; $('hud').hidden = true; if (G.day === 3 && !G.storm) { G.storm = Math.random() < 0.7 ? 'hit' : 'miss'; } save();
  const late = G.day >= 3, hit = G.storm === 'hit', job2 = hit ? 'buried' : 'build'; JOBS.build.pay = late && !hit ? 2900 : 3600; const pay = JOBS[job2].pay, can = G.blade && G.cash >= HAUL;
  const news = !late ? 'A storm is coming off the Pacific. If it holds together it reaches Cinder Peak tomorrow night.' : hit ? 'The storm hit. Cinder Peak got two feet, and their new jump is somewhere underneath it.' : 'The storm slid north and missed. While you waited, another operator took part of the Cinder Peak work, so it pays less now.';
  const fc = !late ? [['Tonight, Tahoe', 15], ['Tomorrow, Tahoe', 70], ['Tomorrow, Colorado', 55]] : hit ? [['Tonight, Tahoe', 30], ['Tonight, Colorado', 45]] : [['Tonight, Tahoe', 10], ['Tonight, Colorado', 20]];
  const snow = Array.from({ length: 34 }, (_, i) => `<circle cx="${70 + (i * 47) % 190}" cy="${120 + (i * 31) % 90}" r="${1.4 + i % 3 * 0.6}"/>`).join(''), stormX = !late ? 'translate(-46 -26)' : hit ? 'translate(26 0)' : 'translate(10 -86) scale(.8)';
  panel(`<div class="cols"><div><svg id="map" viewBox="0 0 640 440" role="img" aria-label="Map with Cinder Peak in Tahoe to the west and Elk Hollow in Colorado to the east">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14305a"/><stop offset="1" stop-color="#2c5c86"/></linearGradient></defs><rect width="640" height="440" fill="url(#s)"/>
    <path d="M0 330 60 270 118 306 190 238 262 300 330 262 402 304 470 250 548 300 640 246V440H0Z" fill="#23486f"/>
    <path d="M40 360 128 214 154 238 176 196 222 268 246 252 316 360Z" fill="#dce9f5"/><path d="M176 196 222 268 246 252 316 360H200L186 292 204 262Z" fill="#8fb0d0"/><path d="M118 360 150 290 142 262 160 300 150 360Z" fill="#b9d0e6"/>
    <path d="M372 366 452 236 476 262 512 204 560 280 584 266 636 366Z" fill="#dce9f5"/><path d="M512 204 560 280 584 266 636 366H530L516 302 536 276Z" fill="#8fb0d0"/><path d="M470 366 494 300 484 276 506 312 498 366Z" fill="#b9d0e6"/>
    <path d="M0 372C90 344 170 372 250 366S430 380 520 366 610 368 640 362V440H0Z" fill="#183a5c"/>${Array.from({ length: 44 }, (_, i) => { const x = (i * 71) % 640, y = 384 + (i * 23) % 46, h = 14 + i % 4 * 4; return `<path d="M${x} ${y}l${h * .34} ${-h} ${h * .34} ${h}z" fill="${i % 3 ? '#0f2b47' : '#143657'}"/>`; }).join('')}
    <path d="M500 378C420 330 280 330 196 376" fill="none" stroke="#ff5532" stroke-width="4" stroke-dasharray="3 10" stroke-linecap="round"/><circle cx="500" cy="378" r="9" fill="#ff5532"/><circle cx="196" cy="378" r="9" fill="none" stroke="#ff5532" stroke-width="4"/>
    <g transform="${stormX}"><path d="M56 120c-30-4-34-46-2-52 4-34 52-44 70-16 22-22 66-12 68 20 36-8 58 36 26 50z" fill="#5d7392"/><path d="M56 120c-22-3-30-26-16-41 26 16 130 24 194 10 8 14 1 27-14 31z" fill="#42566f"/><g fill="#eaf3fb">${snow}</g></g>
    <text x="196" y="418" text-anchor="middle" font-size="25">Cinder Peak</text><text x="500" y="418" text-anchor="middle" font-size="25">Elk Hollow</text></svg>
    <div class="fc">${fc.map(([a, v]) => `<span>${a}</span><i style="--v:${v}%"></i><b>${v}% snow</b>`).join('')}</div></div>
    <div><h2>Day ${G.day}. ${money(G.cash)} in hand</h2><p>${news}</p>
    ${G.blade ? '' : `<div class="offer"><span class="pay">${money(BLADE)}</span><h3>Park blade with grade control</h3><p>It knows the shape of a jump and holds the cutting edge to it. No blade, no park work.${G.cash >= BLADE ? (G.cash - BLADE >= HAUL ? ` You would have ${money(G.cash - BLADE)} left, enough to haul.` : ` You would have ${money(G.cash - BLADE)} left, which does not cover the haul tonight.`) : ''}</p><button class="btn two" id="buy" ${G.cash < BLADE ? 'disabled' : ''}>${G.cash < BLADE ? `${money(BLADE - G.cash)} short` : 'Buy it'}</button></div>`}
    <div class="offer"><span class="pay">${money(pay)}</span><h3>${hit ? 'Dig out the jump' : 'Build a jump'} at Cinder Peak</h3><p>${hit ? 'Uncover the takeoff and get the run-in back.' : 'Shape a takeoff from a pile of snow, then ride it.'} Hauling your cat there costs ${money(HAUL)}.</p><button class="btn" id="go" ${can ? '' : 'disabled'}>${G.blade ? (can ? 'Haul to Tahoe tonight' : 'Not enough for the haul') : 'Needs the park blade'}</button></div>
    <div class="offer"><span class="pay">${money(1700)}</span><h3>Another night at Elk Hollow</h3><p>${late ? 'Steady money.' : 'Steady money, but the storm moves while you work.'}</p><button class="btn two" id="stay">Stay and groom</button></div></div></div>`, true);
  if ($('buy')) $('buy').onclick = () => { G.cash -= BLADE; G.blade = true; snd.good(); map(); };
  $('go').onclick = () => { G.cash -= HAUL; startNight(job2); }; $('stay').onclick = () => startNight('elk2');
}
function ending(g) {
  G.mode = 'end'; try { localStorage.removeItem(SAVE); } catch {}
  panel(`<h2>${g > 0.8 ? 'You are a park builder now' : 'You made it through the storm'}</h2><p>${g > 0.8 ? 'Word gets around. Next season the phone starts ringing before the snow does.' : 'Not every build is pretty. You still have a cat, a blade and a name people know.'}</p><div class="stats"><div><b class="num">${money(G.cash)}</b><span>in the bank</span></div><div><b class="num">${G.nights}</b><span>night${G.nights === 1 ? '' : 's'} worked</span></div></div><p>That is the end of this proof of concept. Taking the other choice at the map changes the second job.</p><div class="row"><button class="btn" id="y">Start over</button><button class="btn two" id="f">Free groom</button></div>`);
  $('y').onclick = () => { fresh(); briefing(); }; $('f').onclick = () => startNight('free');
}
const fresh = () => Object.assign(G, { cash: 1000, blade: false, day: 1, storm: null, nights: 0, log: [] });

// ---------- title and panels ----------
function show(on) { $('panel').hidden = !on; }
function panel(html, wide = false) { $('card').innerHTML = html; $('panel').className = wide ? 'wide' : ''; show(true); $('panel').scrollTop = 0; $('card').querySelector('.btn:not(:disabled)')?.focus({ preventScroll: true }); }
function title() {
  build(ELK, 'worn'); G.mode = 'title'; $('hud').hidden = true; D = new Drive(W.f, ELK, { x: ELK.centre(112), z: 112 }); for (let i = 0; i < 760; i++) { D.till = true; D.want = 0; D.hour = 23; D.step({ go: 1, steer: clamp((Math.atan2(ELK.centre(D.z + 7) - D.x, 7) - D.yaw) * 3, -1, 1), blade: 0, angle: 0 }, 1 / 60); }
  W.f.dirty.length = 0; W.f.syncTex(0, 0, W.f.nx - 1, W.f.nz - 1); W.U.uSnow.value.needsUpdate = true; G.snap = 1; let s = null; try { s = JSON.parse(localStorage.getItem(SAVE)); } catch {}
  panel(`<h1>Night cat</h1><p>The lifts have stopped. You have one snowcat, a wrecked ski run and until six in the morning to fix it. Then a storm changes your plans.</p><div class="row"><button class="btn" id="y">Start the first shift</button>${s ? '<button class="btn two" id="c">Continue</button>' : ''}<button class="btn two" id="b">Blizzard</button><button class="btn two" id="f">Free groom</button></div>${KEYS}`);
  $('b').onclick = () => { snd.start(); stormBrief(); };
  $('y').onclick = () => { snd.start(); fresh(); briefing(); }; $('f').onclick = () => { snd.start(); startNight('free'); }; if (s) $('c').onclick = () => { snd.start(); Object.assign(G, s); map(); };
}
function stormBrief() {
  G.mode = 'brief'; W.blow = W.snowing = 0.75; sun(0); panel(`<h2>Blizzard at Elk Hollow</h2><p>Patrol needs a road down the middle of the run tonight, two passes wide. The snow falls sideways and drifts back over whatever you clear, so keep going around.</p><p>You will not see far. Follow the orange poles, the map and the screen in the cab, and turn the high beams off when the air goes white.</p><div class="row"><button class="btn" id="y">Climb in</button><button class="btn two" id="q">Back</button></div>`); $('y').onclick = () => startNight('blizzard'); $('q').onclick = title;
}
function briefing() {
  G.mode = 'brief'; panel(`<h2>Elk Hollow, 22:00</h2><p>They are short an operator tonight, and they pay by how the run looks at opening.</p><p>Skiers have cut it into moguls and scraped three spots down to dirt. Knock down the bumps, push snow from the edges into the bare spots, and leave corduroy top to bottom.</p><p>The night lasts eight minutes. You can end it sooner.</p><div class="row"><button class="btn" id="y">Climb in</button></div>`); $('y').onclick = () => { snd.start(); startNight('elk1'); };
}

// ---------- drawing the screens ----------
function depthColour(img, o, k, f, inRun) {
  const m = f.mass[k], g = f.groom[k]; let r, a, b; if (m < 0.18) [r, a, b] = [226, 62, 44]; else if (m < 0.42) { const t = (m - 0.18) / 0.24; [r, a, b] = [lerp(226, 222, t), lerp(62, 176, t), lerp(44, 60, t)]; } else { const t = clamp((m - 0.42) / 1.1, 0, 1); [r, a, b] = [lerp(70, 40, t), lerp(142, 92, t), lerp(110, 190, t)]; }
  if (wild()) { const t = clamp(f.fresh[k] / 0.22, 0, 1); [r, a, b] = [lerp(236, 34, t), lerp(244, 78, t), lerp(250, 170, t)]; } else if (g > 0.45) { const t = m < 0.3 ? 0.25 : 0.82; r = lerp(r, 236, t); a = lerp(a, 244, t); b = lerp(b, 250, t); } if (!inRun) { r *= 0.28; a *= 0.28; b *= 0.32; } img[o] = r; img[o + 1] = a; img[o + 2] = b; img[o + 3] = 255;
}
function drawStrip() {
  const f = W.f, L = W.L; for (let j = 0, o = 0; j < 240; j++) { const c = L.centre(j); for (let i = 0; i < 64; i++, o += 4) { const x = 32 - i - 0.5; depthColour(sImg.data, o, f.index(x, j + 0.5), f, Math.abs(x - c) < (wild() ? ROAD : L.half) && j >= L.z0 && j <= L.z1); } } stx.putImageData(sImg, 0, 0);
  if (G.res === 1 && Math.hypot(W.sled.position.x - D.x, W.sled.position.z - D.z) < 30) { stx.fillStyle = '#ff3a2a'; stx.beginPath(); stx.arc(32 - W.sled.position.x, W.sled.position.z, 3.4, 0, 7); stx.fill(); }
  stx.save(); stx.translate(32 - D.x, D.z); stx.rotate(-D.yaw + Math.PI); stx.fillStyle = '#ff5532'; stx.strokeStyle = '#1a0700'; stx.lineWidth = 1; stx.beginPath(); stx.moveTo(0, -6); stx.lineTo(4, 5); stx.lineTo(-4, 5); stx.closePath(); stx.fill(); stx.stroke(); stx.restore();
}
function drawScreen() {
  const f = W.f, fx = D.fx, fz = D.fz; for (let j = 0, o = 0; j < 72; j++) for (let i = 0; i < 96; i++, o += 4) { const u = (i - 48) * 0.28, w = (46 - j) * 0.28, x = D.x - fz * u + fx * w, z = D.z + fx * u + fz * w; depthColour(nImg.data, o, f.index(x, z), f, true); }
  nx.putImageData(nImg, 0, 0); sx.imageSmoothingEnabled = true; sx.drawImage(near, 0, 0, 256, 192); const k = 256 / 96 / 0.28; sx.save(); sx.translate(128, 46 * 192 / 72); sx.fillStyle = '#ff5532'; sx.fillRect(-2 * k, -2 * k, 4 * k, 4 * k); sx.fillStyle = '#10151b'; sx.fillRect(-2.3 * k, -3.4 * k, 4.6 * k, 0.45 * k); sx.fillRect(-2.75 * k, 3.2 * k, 5.5 * k, 0.55 * k); sx.restore();
  sx.fillStyle = 'rgba(8,14,22,.86)'; sx.fillRect(0, 0, 256, 26); sx.fillStyle = '#eef4fa'; sx.font = '600 18px "Barlow Condensed",sans-serif'; sx.fillText('Snow depth', 8, 19); sx.textAlign = 'right'; sx.fillText(`${Math.round(f.mass[f.index(D.x + fx * 3, D.z + fz * 3)] * 100)} cm at blade`, 248, 19); sx.textAlign = 'left'; screenTex.needsUpdate = true;
}
function hud() {
  $('time').textContent = G.mode === 'night' ? (G.job === 'free' ? 'No clock' : clockText(hour())) : clockText(8); $('cash').textContent = G.job === 'free' || wild() ? '' : money(G.cash); $('sky').textContent = W.blow > 0.3 && G.mode === 'night' ? `Blizzard, gusts ${Math.round((9 + W.gust * 17) * 3.6)} km/h` : W.snowing > 0.05 ? 'Snowing' : G.mode === 'night' ? 'Clear, minus 9°C' : 'Sunrise';
  if (G.mode !== 'night') { $('goals').innerHTML = R ? `<div class="goal"><span>Speed</span><b>${Math.round(R.speed * 3.6)} km/h</b></div>` : ''; return; }
  $('goals').innerHTML = goals().map(([a, v, t, say]) => `<div class="goal" style="--v:${pct(v)};--c:${v >= t ? 'var(--ok)' : '#dcebf8'}"><span>${a}</span><b>${say || pct(v)}</b><i></i></div>`).join('');
  const o = D.offset, l = W.f.loadVolume; $('bladeMark').style.left = clamp((o + 0.3) / 1.4 * 100, 0, 98) + '%'; $('bladeTxt').textContent = o > 0.32 ? 'Up' : D.park && D.assist ? (Math.abs(o) < 0.03 ? 'On design' : `${o > 0 ? '+' : '−'}${Math.abs(o * 100).toFixed(0)} cm`) : Math.abs(o) < 0.03 ? 'Level' : `${o > 0 ? '+' : '−'}${Math.abs(o * 100).toFixed(0)} cm`;
  $('loadBar').style.width = clamp(l / 5.5, 0, 1) * 100 + '%'; $('loadTxt').textContent = l.toFixed(1) + ' m³'; $('tillTxt').textContent = D.till ? (D.v < 0.3 ? 'Ready' : D.quality > 0.85 ? 'Clean' : 'Rough') : 'Off'; $('tillTxt').style.color = D.till ? (D.quality > 0.85 ? 'var(--ok)' : '#ffb39f') : ''; $('speedTxt').textContent = Math.abs(D.v * 3.6).toFixed(0) + ' km/h';
}

// ---------- per frame ----------
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), look = new THREE.Vector3(), pos = new THREE.Vector3(), up = new THREE.Vector3();
function placeCam(dt) {
  if (G.eye) { cam.up.set(0, 1, 0); cam.position.set(...G.eye[0]); cam.lookAt(...G.eye[1]); cam.updateProjectionMatrix(); return; }   // fixed camera for test shots
  const s = G.snap ? 1 : 1 - Math.exp(-dt * 5), f = W.f; let fov = 58; cam.up.set(0, 1, 0);
  if (G.mode === 'title' || G.mode === 'brief' || G.mode === 'map' || G.mode === 'end') { const a = 0.55 + Math.sin(G.t * 0.05) * 0.16; v1.set(D.x - 1 + Math.sin(a) * -9.5, 0, D.z + Math.cos(a) * 10.5); v1.y = f.surface(v1.x, v1.z) + 1.9; cam.position.copy(v1); look.set(D.x + (innerWidth > 900 ? 3.4 : 0), D.y + 1.9, D.z - 2); cam.lookAt(look); cam.fov = 44; cam.updateProjectionMatrix(); return; }
  if (G.mode === 'pick') { const z = top(), c = W.L.centre(z), wide = innerWidth > 720, a = G.orbit + Math.sin(G.t * 0.2) * 0.06, d = (wide ? 3.9 : 6.6) * G.zoom, y = f.surface(c, z); cam.position.set(c + Math.sin(a) * d, y + 0.95 + G.tilt * 2, z + Math.cos(a) * d); cam.position.y = Math.max(cam.position.y, f.surface(cam.position.x, cam.position.z) + 0.5); look.set(c - (wide ? 0.8 : 0), y + (wide ? 0.85 : -0.1), z); cam.lookAt(look); cam.fov = 44; cam.updateProjectionMatrix(); return; }
  if (G.mode === 'ride' || G.mode === 'report') { const h = R.heading * 0.75 + G.orbit, d = (3.7 + R.speed * 0.1) * G.zoom; v1.set(R.x - Math.sin(h) * d, R.y + 1.55 + G.tilt * 4, R.z - Math.cos(h) * d); v1.y = Math.max(v1.y, f.surface(clamp(v1.x, -31, 31), Math.max(1, v1.z)) + 0.9); v2.set(R.x + Math.sin(h) * 3, R.y + 0.9, R.z + Math.cos(h) * 3); fov = 60 + R.speed * 0.7; }
  else if (G.cam === 'cab' && G.mode === 'night') { catModel.root.updateMatrixWorld(); const b = catModel.body; cam.position.copy(b.localToWorld(v1.set(0.2, 2.78, 0.16))); const a = G.orbit, t = -0.27 - G.tilt * 0.5; look.copy(b.localToWorld(v2.set(0.2 + Math.sin(a) * Math.cos(t), 2.78 + Math.sin(t), 0.16 + Math.cos(a) * Math.cos(t)))); up.set(0, 1, 0).transformDirection(b.matrixWorld); cam.up.copy(up); cam.lookAt(look); cam.fov = 68; cam.updateProjectionMatrix(); G.snap = 0; if (!drag) { G.still = (G.still || 0) + dt; if (G.still > 2.5 && Math.abs(D.v) > 1) { G.orbit *= 1 - dt * 2; G.tilt *= 1 - dt * 2; } } return; }
  else { const back = D.v < -0.5 ? 0 : 0, h = D.yaw + G.orbit + back, d = 10.2 * G.zoom, e = 0.33 + G.tilt; v1.set(D.x - Math.sin(h) * d * Math.cos(e), D.y + 1.4 + Math.sin(e) * d, D.z - Math.cos(h) * d * Math.cos(e)); v1.y = Math.max(v1.y, f.surface(clamp(v1.x, -31, 31), clamp(v1.z, 1, 238)) + 1.1); v2.set(D.x + Math.sin(D.yaw) * 2.6, D.y + 1.1, D.z + Math.cos(D.yaw) * 2.6); if (!drag) { G.still = (G.still || 0) + dt; if (G.still > 3 && D.v > 1) { G.orbit *= 1 - dt * 1.4; G.tilt *= 1 - dt * 1.4; } } }
  pos.lerp(v1, s); look.lerp(v2, G.snap ? 1 : 1 - Math.exp(-dt * 9)); G.snap = 0; cam.position.copy(pos); if (G.mode === 'ride' && !calm) { const k = R.shake * 0.05; cam.position.x += (Math.random() - 0.5) * k; cam.position.y += (Math.random() - 0.5) * k; } cam.lookAt(look); cam.fov += (fov - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix();
}
// Wind comes in gusts, with a true whiteout every minute or so.
function weather(dt) {
  if (G.mode === 'night' && G.job === 'free') W.blow += clamp((G.wild ? 0.9 : 0) - W.blow, -dt * 0.15, dt * 0.12); else if (wild() && G.mode === 'night') W.blow = Math.min(0.95, W.blow + dt * 0.002);
  const t = G.t, big = Math.max(0, Math.sin(t * 0.105 + 1.2)) ** 14, g = clamp(noise(t * 0.23, 3) * 0.55 + noise(t * 0.9, 8) * 0.3 + big * 0.75 - 0.05, 0, 1); W.gust += (g - W.gust) * Math.min(1, dt * 2);
  const v = lerp(2.5, 10 + W.gust * 17, W.blow), a = 0.5 + Math.sin(t * 0.07) * 0.22; W.wind.set(Math.cos(a) * v, -1.8 - W.blow * 1.6, Math.sin(a) * v); W.blown.addScaledVector(W.wind, dt);
  W.trees.wind.value.set(Math.cos(a), Math.sin(a), W.blow * (0.4 + W.gust), t);
}
function haze(on) {                                 // hand the storm to the air pass
  air.enabled = on > 0.02 || W.blow > 0.02; if (!air.enabled) return; const g = W.gust, n = 1 - G.sun, sled = W.sled;
  A.uThick.value = 0.012 * on + W.blow * (0.05 + 0.15 * g * g); A.uDrift.value = W.blow * (0.12 + 0.5 * g); A.uMove.value.copy(W.blown).multiplyScalar(0.9); A.uTime.value = (A.uTime.value + 0.618034) % 1; A.uAir.value.copy(W.scene.fog.color).multiplyScalar(G.sun > 0 ? 1 : 1.8).addScalar(0.012 * n);
  A.uInv.value.copy(cam.projectionMatrixInverse); A.uWorld.value.copy(cam.matrixWorld); A.uEye.value.copy(cam.position); A.uLamp.value.copy(W.U.uLampF.value); A.uRear.value.copy(W.U.uLampR.value);
  A.uDir.value.set(0, G.low ? -0.45 : -0.16, 1).transformDirection(catModel.body.matrixWorld); A.uLampK.value = n * (G.low ? 0.32 : 1) * (catModel.root.visible ? 1 : 0); A.uGlow.value = n * (Math.sin(G.t * 7) > 0.2 ? 1 : 0.05);
  if (sled?.visible && sled.who.visible) { sled.flare.getWorldPosition(v1); A.uFlare.value.set(v1.x, v1.y, v1.z, (1.5 + Math.sin(G.t * 23) * 0.3 + Math.sin(G.t * 9) * 0.3) * n); } else A.uFlare.value.w = 0;
}
function tumble(cut, dt) {                          // clods roll down the pile and off the blade ends
  const l = W.f.loadVolume; if (D.v < 0.4 || l < 0.5) return; const fx = D.fx, fz = D.fz, L = W.f.load, n = L.length, rate = Math.min(1, l / 3) * D.v * (cut > 0.001 ? 7 : 4) * dt;
  for (let q = rate; q > 0; q--) { if (Math.random() > q) break; const side = Math.random() < 0.45, u = side ? (Math.random() < 0.5 ? -1 : 1) * (CAT.blade + 0.05) : (Math.random() * 2 - 1) * CAT.blade * 0.92, b = clamp((u / CAT.blade + 1) / 2 * n | 0, 0, n - 1), h = Math.min(1.1, Math.sqrt(L[b] / (CAT.blade * 2 / n) * 1.5)); if (h < 0.35) continue;
    const w = CAT.bladeZ + (side ? 0.3 : 0.35 + h * 0.5), x = D.x - fz * u + fx * w, z = D.z + fx * u + fz * w, k = side ? Math.sign(u) * (0.5 + Math.random()) : (Math.random() - 0.5) * 0.6, v = D.v * (side ? 0.6 : 1) + 0.3 + Math.random() * 0.8;
    W.clods.emit(x, D.edgeY + h * (side ? 0.5 : 0.8), z, -fz * k + fx * v, 0.3 + Math.random() * 0.5, fx * k + fz * v, 0.035 + Math.random() ** 3 * 0.13); }
}
function rescue(dt) {
  const s = W.sled; if (tick % 60 === 0 && G.time > 45) { G.roadSum += score.road; G.roadN++; }
  if (G.res === 0 && G.time > CALL) { G.res = 1; s.visible = true; s.position.y = W.f.surface(s.position.x, s.position.z) - 0.05; radio('Patrol', 'We are missing one of ours. Snowmobile went off the edge of your run and they cannot see a thing. Their beacon is on.'); }
  if (G.res === 1) {
    const d = Math.hypot(s.position.x - D.x, s.position.z - D.z), ahead = (s.position.x - D.x) * D.fx + (s.position.z - D.z) * D.fz; s.arm.rotation.z = Math.sin(G.t * 5) * 0.5; if (d < 4.6 && ahead * D.v > 0) D.v = 0;
    if (d < 75 && (G.ping -= dt) < 0) { G.ping = clamp(d / 28, 0.14, 2.4); snd.ping(); }
    G.held = d < 7 && Math.abs(D.v) < 0.5 ? G.held + dt : 0; if (G.held > 2) { G.res = 2; s.who.visible = false; snd.good(); radio('Patroller', 'Am I glad to see your lights. The lodge, please. I will come back for the sled in spring.'); }
  }
  if (G.res === 2 && D.z > 214) { G.res = 3; G.home = G.time; snd.good(); radio('Patrol', 'We have them at the door. Coffee is on us. Now, about that road.'); }
}
let tick = 0;
function step(dt) {
  G.t += dt; tick++; const f = W.f, sp = W.spray; let a = { engine: 0 };
  if (G.mode === 'night' && !G.paused) {
    const inp = input(); D.hour = hour(); D.step(inp, dt); if (G.job !== 'free') G.time += dt;
    const talk = job.talk; while (G.said < talk.length && G.time + (G.job === 'free' ? G.t : 0) >= talk[G.said][0]) { radio(talk[G.said][1], talk[G.said][2]); G.said++; }
    weather(dt);
    const on = G.time > G.snowAt, tgt = W.blow > 0.02 ? W.blow : on ? G.snowAmt : 0; if (Math.abs(tgt - W.snowing) > 0.001) { W.snowing += clamp(tgt - W.snowing, -dt * 0.05, dt * 0.05); sun(0); } if (W.blow > 0.02) W.fell += f.storm(BLIZZARD * W.blow / 0.9, dt, { weight: W.weight, wind: [W.wind.x * W.blow, W.wind.z * W.blow] }); else if (W.snowing > 0.02) W.fell += f.storm(W.snowing * (G.job === 'elk2' ? 0.0011 : 0.00022), dt);
    if (wild()) rescue(dt);
    if (tick % 30 === 0) rescore(); if (tick % 24 === 7) drawStrip(); if (G.cam === 'cab' ? tick % 8 === 3 : tick % 60 === 3) drawScreen(); if (tick % 15 === 5 && W.ghost) W.ghost.update();
    if (tick % 6 === 0) { hud(); teach(); }
    const fx = D.fx, fz = D.fz, cut = D.work.cut; if (cut > 0.002 && D.v > 0.3) for (let i = 0; i < 2; i++) { const u = (Math.random() * 2 - 1) * CAT.blade, x = D.x + fx * 3.6 - fz * u, z = D.z + fz * 3.6 + fx * u; sp.emit(x, f.surface(x, z) + 0.2 + Math.random() * 0.4, z, fx * D.v * 0.8 + Math.random() - 0.5, 0.6 + Math.random(), fz * D.v * 0.8 + Math.random() - 0.5, 0.1 + Math.random() * 0.2, 0.7); }
    if (D.till && D.v > 0.5) for (let i = 0; i < 2; i++) { const u = (Math.random() * 2 - 1) * CAT.tiller, x = D.x - fx * 3.9 - fz * u, z = D.z - fz * 3.9 + fx * u; sp.emit(x, f.surface(x, z) + 0.12, z, -fx * 0.3 + (Math.random() - 0.5) * 0.7, 0.35 + Math.random() * 0.5, -fz * 0.3 + (Math.random() - 0.5) * 0.7, 0.16 + Math.random() * 0.25, 0.9); }
    a = { engine: 1, rpm: Math.abs(D.v) / 6 * 0.7 + Math.abs(inp.go) * 0.3, load: f.loadVolume / 5, till: D.till ? 1 : 0, crunch: Math.min(1, Math.abs(D.v) / 5), wind: Math.max(W.snowing * 0.6, W.blow * (0.7 + W.gust * 0.9)), gale: W.blow * (0.25 + W.gust * 0.75) };
    tumble(cut, dt);
    if (G.time >= NIGHT) { radio('Dispatch', 'That is six o’clock. Park it, we are opening.'); morning(); }
  } else if (G.mode === 'dawn') { G.dawn += dt; D.step({ go: 0, steer: 0, blade: 1, angle: 0 }, dt); W.snowing *= 1 - dt; W.blow *= 1 - dt * 0.9; weather(dt); const t = clamp(G.dawn / 4, 0, 1); sun(t * t * (3 - 2 * t)); if (tick % 6 === 0) hud(); a = { engine: 1 - t, rpm: 0 }; if (G.dawn > 4.6) pick(); }
  else if (G.mode === 'pick') { const z = top(), c = W.L.centre(z); for (const [k, s] of [['board', -1], ['ski', 1]]) { const x = c + s * 0.8, r = riders[k]; r.dust.value = 0.2; r.stand(x, f.surface(x, z), z, s * -0.32, dt); } if (tick % 6 === 0) hud(); a = { wind: 0.05 }; }
  else if (G.mode === 'ride' && !G.paused) {
    const i = input(); if (R.wait) { if (i.go > 0.3 || i.pop) { R.wait = false; hint('', 0); R.vz = 2.5; } } else { const was = R.air; R.step(i, dt); if (was && !R.air) { snd.thump(R.hit || 0); for (let q = 0; q < 26; q++) sp.emit(R.x, R.y + 0.1, R.z, (Math.random() - 0.5) * 5 + R.vx * 0.5, Math.random() * 2.4, (Math.random() - 0.5) * 5 + R.vz * 0.5, 0.14, 0.8); if (R.landings.length > (R.told || 0) && (R.told = R.landings.length) && R.landings[R.told - 1].air > 0.45) hint(R.caught ? 'Caught an edge. Bring the spin all the way round.' : `${R.spun ? Math.abs(R.spun) + ', ' : ''}${R.landings[R.landings.length - 1].air.toFixed(1)} seconds of air, ${R.landings[R.landings.length - 1].dist.toFixed(0)} m`, 3); }
      if (!R.air && (Math.abs(R.lean) > 0.3 || R.brake)) for (let q = 0; q < 3; q++) sp.emit(R.x, R.y + 0.05, R.z, R.lean * -2.4 * Math.cos(R.heading) + Math.random() - 0.5, 0.7 + Math.random() * 1.4, R.vz * 0.35 + Math.random() - 0.5, 0.1 + Math.random() * 0.14, 0.7);
      const end = elk() ? 222 : 182; if (R.z > end || (R.idle = R.speed < 0.4 ? (R.idle || 0) + dt : 0) > 4) finishRide(); }
    if (tick % 6 === 0) hud(); a = { carve: R.air ? 0 : Math.min(1, R.speed / 16) * (0.4 + Math.abs(R.lean) * 0.6 + R.brake * 0.6), wind: Math.min(1, R.speed / 22) };
  }
  hintT -= dt; radios(dt); snd.frame(G.paused ? {} : a);
  if (D && catModel.root.visible) { const q = G.mode === 'title' || G.mode === 'brief'; if (q) { D.v = 0; } catModel.update(D, dt, G.t); catModel.cabView(G.cam === 'cab' && G.mode === 'night'); }
  if (R && G.mode !== 'pick' && rider.root.visible) { const k = f.index(R.x, R.z), l = R.air ? 0 : Math.max(0, f.loose[k]) * R.speed * 0.012 + R.brake * 0.04 * Math.min(1, R.speed / 6); rider.dust.value = clamp(rider.dust.value + (l - 0.012) * dt, 0.12, 0.85); rider.update(R, dt); } sp.update(dt, W.blow * W.wind.x * 0.9, W.blow * W.wind.z * 0.9); W.clods.update(dt, f, D); if (G.mode !== 'night' && G.mode !== 'dawn') weather(dt);
}
function draw(dt) {
  placeCam(dt); lamps(); cam.updateMatrixWorld(); W.mesh.update(cam); W.trees.update(cam); cover.value += (clamp(0.3 + W.fell / 15360 * 1.1 + W.blow * 0.25, 0, 1) - cover.value) * 0.02; uploadIf(); const F = W.fall, on = W.snowing; F.mesh.visible = on > 0.01; F.U.t.value = G.t; F.U.c.value.copy(cam.position); F.set(Math.max(on * 0.8, W.blow * 1.1)); F.U.vel.value.copy(W.wind); F.move.copy(W.blown); F.U.boost.value = 1 + W.blow * (0.5 + W.gust * 1.6); F.U.box.value = lerp(44, 30, W.blow); haze(on); if (F.mesh.visible) { catModel.body.localToWorld(F.U.lp.value.set(0, 3.2, 1.2)); catModel.body.localToWorld(v1.set(0, 2.4, 8)); F.U.ld.value.copy(v1).sub(F.U.lp.value).normalize(); }
  const t = R && rider.root.visible ? R : G.mode === 'pick' ? { x: W.L.centre(top()), y: W.f.surface(0, top()), z: top() } : D, day = G.sun > 0.5, dir = (day ? W.sky.U.uSun : W.sky.U.uMoon).value; W.sky.U.uTime.value = G.t; const q = 4; W.moon.target.position.set(Math.round(t.x / q) * q, t.y, Math.round((t.z + (day ? 14 : 4)) / q) * q); W.moon.position.copy(W.moon.target.position).addScaledVector(day ? v1.copy(dir).setY(0.42).normalize() : dir, 130); W.cones.forEach(c => { c.visible = !air.enabled && (G.cam !== 'cab' || G.mode !== 'night'); });
  W.sky.position.copy(cam.position); composer.render();
}
function lamps() {                                  // tell the snow where the light comes from
  catModel.root.updateMatrixWorld(); const on = catModel.root.visible, U = W.U; if (on) { catModel.body.localToWorld(U.uLampF.value.set(0, 3.3, 1.2)); catModel.body.localToWorld(U.uLampR.value.set(0, 3.2, -3.3)); } else { U.uLampF.value.y = U.uLampR.value.y = 1e4; }
  const d = (G.sun > 0.5 ? W.sky.U.uSun : W.sky.U.uMoon).value; U.uKey.value.copy(d); if (G.sun > 0.5) U.uKey.value.setY(0.42).normalize();
}
const uploadIf = () => S.uploadSnow(renderer, W.f, W.U.uSnow.value);

const F16 = { on: true }; let last = 0, slow = 0, count = 0, manual = false;
function loop(now) {
  if (!manual) requestAnimationFrame(loop); const raw = Math.min(0.25, (now - last) / 1000 || 0.016); last = now; if (document.hidden) return; const dt = Math.min(raw, 0.05); const n = dt > 0.027 ? 2 : 1; for (let i = 0; i < n; i++) step(dt / n); draw(dt);
  if (raw < 0.2) { slow += raw; if (++count === 90) { const fps = 90 / slow; if (fps < 42) { if (quality > 0.8) { quality = Math.max(0.75, quality * 0.78); resize(); } else if (F16.on && air.enabled) { F16.on = false; air.material.fragmentShader = air.material.fragmentShader.replaceAll('i<16', 'i<9').replaceAll('/16.', '/9.'); air.material.needsUpdate = true; } else if (W.trees.reach > 20) W.trees.reach = 18; else if (W.mesh.scale > 0.6) W.mesh.scale = 0.6; else if (renderer.shadowMap.enabled && bloom.enabled) bloom.enabled = false; } G.fps = fps; count = slow = 0; } }
}
addEventListener('resize', resize);
window.game = { G, get W() { return W; }, get D() { return D; }, get R() { return R; }, step, draw, startNight, morning, startRide, pick, riders, map, finishRide, sun, K, air, A, weather, rescore, get score() { return score; }, hold(v) { manual = v; if (!v) requestAnimationFrame(loop); } };
try { G.gear = localStorage.getItem('nightcat-gear') === 'ski' ? 'ski' : 'board'; } catch {}
const boot = d => { title(); if (d?.at === 'map') { Object.assign(G, d); map(); } requestAnimationFrame(loop); };
window.claude?.hot?.snapshot?.(() => G.nights && G.mode !== 'end' ? keep() : {});
(document.fonts?.ready || Promise.resolve()).then(() => { const h = window.claude?.hot; h?.ready ? h.ready(boot) : boot(h?.data); });

// The snowcat: an invented machine built from simple parts. Local +z is forward, +x is the driver's left.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CAT } from './drive.js';
import { noise } from './levels.js';
import { grainy } from './detail.js';

const std = (color, roughness = 0.6, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
export class CatModel {
  constructor(screenTexture, detail) {
    const root = this.root = new THREE.Group(), body = this.body = new THREE.Group(); root.add(body);
    const red = std(0xd4321a, 0.32, 0.25), white = std(0xe9edf0, 0.4), black = std(0x15181b, 0.75), steel = std(0x79828a, 0.38, 0.8), rubber = std(0x0d0f11, 0.9),
      glass = new THREE.MeshPhysicalMaterial({ color: 0x0d1a24, roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
    const box = (w, h, d, m, x, y, z, r = 0.06, p = body) => { const g = new THREE.Mesh(r ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d), m); g.position.set(x, y, z); g.castShadow = true; p.add(g); return g; };
    const rod = (a, b, r, m, p = body) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), g = new THREE.Mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 10), m); g.position.copy(A).lerp(B, 0.5); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.castShadow = true; p.add(g); return g; };
    const poly = (pts, depth, m, x, y, z, p = body) => { const g = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(q => new THREE.Vector2(...q))), { depth, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 }), m); g.rotation.y = -Math.PI / 2; g.position.set(x + depth / 2, y, z); g.castShadow = true; p.add(g); return g; };

    // Chassis, side pods, rear deck
    box(1.5, 0.5, 3.9, black, 0, 0.72, 0, 0.08); this.outside = new THREE.Group(); body.add(this.outside); const O = this.outside;
    poly([[-1.9, 0], [1.55, 0], [1.75, 0.35], [1.3, 0.62], [-0.2, 0.7], [-1.9, 0.62]], 2.1, red, 0, 0.98, 0, O);
    box(2.3, 0.12, 1.75, black, 0, 1.68, -1.05, 0.03, O); box(1.7, 0.42, 1.0, red, 0, 1.9, -0.75, 0.1, O);
    for (let i = 0; i < 5; i++) box(1.35, 0.035, 0.09, black, 0, 2.13, -0.42 - i * 0.16, 0, O);
    for (const s of [-1, 1]) { rod([s * 1.1, 1.72, -0.35], [s * 1.1, 2.15, -0.35], 0.03, steel, O); rod([s * 1.1, 2.15, -0.35], [s * 1.1, 2.15, -1.9], 0.03, steel, O); rod([s * 1.1, 2.15, -1.9], [s * 1.1, 1.72, -1.9], 0.03, steel, O); }
    rod([-0.8, 2.1, -0.4], [-0.8, 2.95, -0.55], 0.075, steel, O);
    // Cab: sloped front, big glass
    const cy = 1.62, frame = std(0xd4321a, 0.32, 0.25); this.cab = new THREE.Group(); body.add(this.cab);
    const prof = [[-0.35, 0], [1.42, 0], [1.72, 0.42], [1.12, 1.42], [-0.3, 1.42]];
    const pillar = (a, b, r = 0.045) => { for (const s of [-0.98, 0.98]) rod([s, cy + a[1], a[0]], [s * 0.94, cy + b[1], b[0]], r, frame, this.cab); };
    pillar(prof[0], prof[4], 0.07); pillar(prof[2], prof[3], 0.05); pillar([0.42, 0], [0.36, 1.42]); pillar(prof[1], prof[2], 0.05);
    for (const [a, b] of [[prof[2], prof[2]], [prof[3], prof[3]], [prof[4], prof[4]]]) rod([-0.95, cy + a[1], a[0]], [0.95, cy + b[1], b[0]], 0.045, frame, this.cab);
    const quad = (a, b, c, d, m) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.computeVertexNormals(); const q = new THREE.Mesh(g, m); this.cab.add(q); return q; };
    const Y = i => cy + prof[i][1], Z = i => prof[i][0]; this.glass = [quad([-0.96, Y(2), Z(2)], [0.96, Y(2), Z(2)], [0.92, Y(3), Z(3)], [-0.92, Y(3), Z(3)], glass)];
    for (const s of [-1, 1]) this.glass.push(quad([s * 0.98, cy + 0.38, -0.32], [s * 0.98, cy + 0.38, 1.7], [s * 0.93, Y(3), Z(3)], [s * 0.93, Y(4), Z(4)], glass));
    this.glass.push(quad([-0.96, cy + 0.4, -0.34], [0.96, cy + 0.4, -0.34], [0.92, Y(4), Z(4)], [-0.92, Y(4), Z(4)], glass));
    for (const s of [-1, 1]) { const g = poly([[-0.35, 0], [1.42, 0], [1.72, 0.42], [-0.35, 0.42]], 0.05, frame, s * 0.96, cy, 0, this.cab); g.position.x = s * 0.96 + 0.025; }
    this.roof = box(2.02, 0.11, 1.62, white, 0, cy + 1.49, 0.38, 0.05, this.cab); this.nose = box(1.9, 0.4, 0.12, frame, 0, cy + 0.2, 1.56, 0.04, O); this.nose.rotation.x = -0.6;
    // Lights
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6.6, 5.6) }), rear = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 4.3, 3.8) }); this.lamps = [lamp, rear]; this.lampBase = lamp.color.clone();
    for (const x of [-0.8, -0.5, 0.5, 0.8]) { box(0.2, 0.15, 0.12, black, x, cy + 1.62, 1.08, 0.02, O); const l = new THREE.Mesh(new THREE.CircleGeometry(0.06, 14), lamp); l.position.set(x, cy + 1.62, 1.145); O.add(l); }
    for (const x of [-0.6, 0.6]) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.06, 14), rear); l.position.set(x, cy + 1.62, -0.48); l.rotation.y = Math.PI; O.add(l); }
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.13, 12), new THREE.MeshBasicMaterial({ color: 0xff8a10 })); this.beacon.position.set(0, cy + 1.62, 0.1); O.add(this.beacon);
    for (const s of [-1, 1]) { rod([s * 1, cy + 1.2, 1.2], [s * 1.36, cy + 1.05, 1.4], 0.02, black, O); box(0.2, 0.42, 0.06, black, s * 1.4, cy + 0.86, 1.4, 0.03, O); }
    this.low = 1; this.spots = [[0.75, 1.0, 13, 0.66, 110, true], [-0.75, -1.0, 13, 0.66, 110, false], [0, 0, 34, 0.4, 420, false]].map(([x, tx, tz, a, i, sh]) => {
      const s = new THREE.SpotLight(0xfff0d8, i, 120, a, 0.75, 1.9); s.base = i; s.position.set(x, cy + 1.62, 1.8); s.target.position.set(tx * 2.6, -2, tz); if (sh) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.camera.near = 1.2; s.shadow.camera.far = 60; s.shadow.bias = -0.0004; s.shadow.normalBias = 0.04; } body.add(s, s.target); return s; });
    const rs = new THREE.SpotLight(0xf4f2ff, 34, 50, 0.85, 0.8, 1.7); rs.base = 34; rs.position.set(0, cy + 1.6, -3.3); rs.target.position.set(0, -1.6, -9); body.add(rs, rs.target); this.spots.push(rs);

    const deck = new THREE.PointLight(0xffe2c0, 5, 7, 1.8); deck.base = 5; deck.position.set(0, cy + 2.3, -2.6); body.add(deck); this.spots.push(deck);

    // Interior, seen in the cab camera: seat bolsters, wheel, joystick arm, two screens
    const I = this.inside = new THREE.Group(); body.add(I); const dash = std(0x1b1f23, 0.85), soft = std(0x24282c, 0.95);
    box(1.8, 0.24, 0.34, dash, 0, cy + 0.24, 1.42, 0.08, I).rotation.x = 0.35; box(0.42, 0.2, 1.2, dash, -0.42, cy + 0.2, 0.55, 0.07, I); box(0.5, 0.16, 0.5, soft, 0.18, cy + 0.02, 0.1, 0.07, I); box(0.5, 0.7, 0.14, soft, 0.18, cy + 0.42, -0.2, 0.07, I);
    const wheel = this.wheel = new THREE.Group(); wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 10, 30, 4.9), rubber)); wheel.children[0].rotation.z = -0.88; const hub = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.04), rubber); wheel.add(hub); wheel.position.set(0.2, cy + 0.46, 0.93); wheel.rotation.x = -0.75 + Math.PI; I.add(wheel); rod([0.2, cy + 0.44, 0.96], [0.2, cy + 0.2, 1.22], 0.03, rubber, I);
    const stick = this.stick = new THREE.Group(); const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.12, 4, 10), rubber); grip.position.y = 0.14; stick.add(grip); for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), std([0xd43020, 0xe9b020, 0x3080d0][i % 3], 0.4)); b.position.set(-0.012 + (i % 2) * 0.024, 0.12 + (i >> 1) * 0.025, -0.036); stick.add(b); } stick.position.set(-0.34, cy + 0.3, 0.78); I.add(stick);
    for (let i = 0; i < 12; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 10), new THREE.MeshStandardMaterial({ color: 0x20262b, emissive: [0xd04020, 0xd09a20, 0x2f7fd0, 0x37a35c][i % 4], emissiveIntensity: 0.7 })); b.position.set(-0.52 + (i % 3) * 0.05, cy + 0.306, 0.42 + (i / 3 | 0) * 0.055); I.add(b); }
    this.screenMat = new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false }); const sc = this.screen = new THREE.Group(); sc.add(new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.35, 0.03, 2, 0.012), rubber)); const sp = new THREE.Mesh(new THREE.PlaneGeometry(0.43, 0.32), this.screenMat); sp.rotation.y = Math.PI; sp.position.z = -0.017; sc.add(sp); sc.position.set(-0.36, cy + 0.56, 1.1); sc.rotation.set(-0.28, 0.32, 0); I.add(sc);
    const il = new THREE.PointLight(0x7fb6e8, 0.35, 2.4, 2); il.position.set(-0.1, cy + 0.85, 0.8); I.add(il);
    I.visible = false;

    // Running gear
    const N = 46; this.bars = new THREE.InstancedMesh(new RoundedBoxGeometry(1.24, 0.09, 0.055, 1, 0.015), std(0x9aa3aa, 0.42, 0.75), N * 2); this.bars.castShadow = true; this.bars.frustumCulled = false; body.add(this.bars); this.N = N; this.roll = [0, 0];
    this.path = []; const len = 3.0, r = 0.42, per = 2 * len + 2 * Math.PI * r; this.per = per;
    this.at = s => { s = ((s % per) + per) % per; if (s < len) return [0, len / 2 - s, 0]; s -= len; if (s < Math.PI * r) { const a = s / r; return [r - Math.cos(a) * r, -len / 2 - Math.sin(a) * r, a]; } s -= Math.PI * r; if (s < len) return [2 * r, -len / 2 + s, Math.PI]; s -= len; const a = s / r; return [r + Math.cos(a) * r, len / 2 + Math.sin(a) * r, Math.PI + a]; };
    for (const s of [-1, 1]) for (const o of [-0.38, 0, 0.38]) { const pts = []; for (let i = 0; i < 60; i++) { const p = this.at(i / 60 * per); pts.push(new THREE.Vector3(s * 1.42 + o, p[0] + 0.05, p[1])); } const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 80, 0.035, 5, true), rubber); body.add(t); }
    this.wheels = []; for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.34, 18), rubber); w.rotation.z = Math.PI / 2; const h = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.36, 10), steel); w.add(h); w.position.set(s * 1.42, 0.44, -1.44 + i * 0.72); body.add(w); this.wheels.push(w); }

    // Blade: curved face with folding wings
    const B = this.blade = new THREE.Group(); root.add(B); const face = std(0x23282d, 0.45, 0.55, { side: THREE.DoubleSide }), W = CAT.blade; const mold = (x0, x1, za, zb) => { const P = [], I2 = [], n = 9; for (let i = 0; i <= n; i++) { const t = i / n, y = t * 0.98, c = -0.2 * Math.sin(t * Math.PI) + (t > 0.8 ? (t - 0.8) * 0.5 : 0); P.push(x0, y, za + c, x1, y, zb + c); if (i < n) { const a = i * 2; I2.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I2); g.computeVertexNormals(); const m = new THREE.Mesh(g, face); m.castShadow = true; B.add(m); };
    mold(-W + 0.55, W - 0.55, 0, 0); mold(-W, -W + 0.55, 0.3, 0); mold(W - 0.55, W, 0, 0.3);
    box(3.6, 0.1, 0.08, steel, 0, 0.03, 0.0, 0.01, B); box(3.5, 0.14, 0.14, red, 0, 0.42, -0.26, 0.03, B); box(3.5, 0.1, 0.1, black, 0, 0.8, -0.2, 0.02, B);
    for (let i = 0; i < 15; i++) box(0.035, 0.34, 0.03, black, -1.68 + i * 0.24, 1.14, 0.08, 0, B); box(3.5, 0.05, 0.05, black, 0, 1.31, 0.08, 0.01, B); box(3.5, 0.05, 0.05, black, 0, 1.14, 0.08, 0.01, B);
    for (const x of [-1.2, -0.4, 0.4, 1.2]) box(0.07, 0.8, 0.12, black, x, 0.5, -0.18, 0.01, B);
    this.arms = [-0.6, 0.6].map(x => [x, rod([x, 0, 0], [x, 1, 0], 0.075, red, root), rod([x * 0.6, 0, 0], [x * 0.6, 1, 0], 0.045, steel, root)]);
    // The load carried in front of the blade
const MA = this.moundA = 56, MZ = this.moundZ = 14, mg = new THREE.BufferGeometry(), mi = []; mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array((MA + 1) * (MZ + 1) * 3), 3));
    for (let i = 0; i < MA; i++) for (let k = 0; k < MZ; k++) { const a = i * (MZ + 1) + k; mi.push(a, a + 1, a + MZ + 1, a + 1, a + MZ + 2, a + MZ + 1); } mg.setIndex(mi); mg.computeVertexNormals();
    this.rolled = { value: 0 }; this.mound = new THREE.Mesh(mg, grainy(std(0xe9eff6, 0.85, 0, { side: THREE.DoubleSide }), detail, { size: 1.1, amount: 0.5, roll: this.rolled })); this.mound.receiveShadow = this.mound.castShadow = true; this.mound.frustumCulled = false; B.add(this.mound);

    // Tiller: housing, spinning cutter, rubber comb
    const T = this.tiller = new THREE.Group(); root.add(T); const w = CAT.tiller * 2 - 0.1; box(w, 0.3, 0.55, black, 0, 0.42, 0, 0.1, T); box(w * 0.98, 0.07, 0.3, red, 0, 0.6, 0.02, 0.03, T);
    const cut = this.cutter = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, w * 0.97, 10), steel); cut.rotation.z = Math.PI / 2; cut.position.set(0, 0.2, 0.12); T.add(cut);
    const comb = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, 0.03, 0.75, 44, 1, 1), std(0x101214, 0.9)); comb.position.set(0, 0.14, -0.6); comb.rotation.x = -0.2; T.add(comb); for (const s of [-1, 1]) { const e = poly([[-0.75, 0], [0.35, 0], [0.35, 0.5], [-0.2, 0.55]], 0.04, std(0xf0b018, 0.5), s * w / 2, 0.08, 0, T); e.position.x = s * w / 2 + 0.02; }
    this.hitch = rod([0, 0, 0], [0, 1, 0], 0.1, steel, root);
    this.m4 = new THREE.Matrix4(); this.e = new THREE.Euler(); this.q = new THREE.Quaternion(); this.v3 = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1);
  }
  link(m, a, b) { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), l = D.length(); m.position.copy(A).addScaledVector(D, 0.5); m.scale.y = l / m.geometry.parameters.height; m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize()); }
  update(d, dt, time) {
    this.root.position.set(d.x, d.y, d.z); this.root.rotation.set(-d.pitch, d.yaw, -d.roll, 'YXZ');
    const jig = Math.min(1, Math.abs(d.v) / 4); this.body.position.y = Math.sin(time * 31) * 0.004 * (0.5 + jig); this.body.rotation.z = Math.sin(time * 7.3) * 0.004 * jig;
    // Blade sits at its true working height, whatever the cat is doing
    const cp = Math.cos(d.pitch), by = (d.edgeY - d.y) * cp - Math.sin(d.pitch) * CAT.bladeZ; this.by = (this.by ?? by) + (Math.max(-0.7, Math.min(1.5, by)) - (this.by ?? by)) * Math.min(1, dt * 14);
    this.blade.position.set(0, this.by, CAT.bladeZ); this.blade.rotation.y = -d.angle; 
    for (const [x, arm, ram] of this.arms) { this.link(arm, [x, 0.62, 1.7], [x, this.by + 0.42, CAT.bladeZ - 0.28]); this.link(ram, [x * 0.6, 1.05, 1.75], [x * 0.6, this.by + 0.75, CAT.bladeZ - 0.25]); }
    const ty = (1 - d.tillDrop) * 0.75; this.tiller.position.set(0, ty, CAT.tillerZ + 0.1); this.tiller.rotation.x = -(1 - d.tillDrop) * 0.28; this.cutter.rotation.x += d.till ? dt * 30 : 0; this.link(this.hitch, [0, 0.75, -1.9], [0, ty + 0.45, CAT.tillerZ + 0.3]);
    const N = this.N; for (let s = 0; s < 2; s++) { const side = s ? 1 : -1; this.roll[s] += (d.v - side * d.turn * 1.42) * dt;
      for (let i = 0; i < N; i++) { const [y, z, a] = this.at(i / N * this.per + this.roll[s]); this.m4.compose(this.v3.set(side * 1.42, y + 0.02, z), this.q.setFromEuler(this.e.set(a, 0, 0)), this.one); this.bars.setMatrixAt(s * N + i, this.m4); } }
    this.bars.instanceMatrix.needsUpdate = true; for (const w of this.wheels) w.rotation.x += d.v * dt / 0.33;
    this.wheel.rotation.z = -d.turn * 1.8; this.stick.rotation.x = -d.v * 0.03; this.stick.rotation.z = d.angle * 0.4;
    // The pile: height follows the load across the blade, with clods that roll over as it is pushed
    const P = this.mound.geometry.attributes.position, L = d.f.load, A = this.moundA, Z = this.moundZ, bins = L.length, wide = CAT.blade * 2; let any = 0; this.rolled.value = d.travelled * 0.8 % 100;
    for (let i = 0; i <= A; i++) {
      const u = i / A, q = Math.min(bins - 1.001, Math.max(0, u * bins - 0.5)), b = q | 0, l = (L[b] + (L[b + 1] - L[b]) * (q - b)) / (wide / bins), x = CAT.blade - u * wide, end = Math.min(1, Math.min(u, 1 - u) * 11), r = Math.min(1.12, Math.sqrt(l * 1.55)) * Math.sqrt(end); any += l;
      for (let k = 0; k <= Z; k++) {
        const t = k / Z, roll = d.travelled * 1.3 - t * 1.6, n = (noise(x * 2.6 + 40, roll * 2 + 90) - 0.5) * 0.34 + (noise(x * 7 + 9, roll * 6 + 50) - 0.5) * 0.16, w = r * Math.min(1, t * 4 + 0.3) * (1 - t ** 6);
        P.setXYZ(i * (Z + 1) + k, x, (1 - t ** 1.7) * r * 0.98 - t * 0.1 + n * w, 0.02 + (t ** 0.85) * r * 1.3 + (Math.abs(x) > 1.75 ? (Math.abs(x) - 1.75) * 0.5 : 0) + n * w * 0.8);
      }
    }
    P.needsUpdate = true; this.mound.geometry.computeVertexNormals(); this.mound.visible = any > 0.6;
    this.beacon.material.color.setRGB(...(Math.sin(time * 7) > 0.2 ? [6, 2.4, 0.2] : [0.5, 0.2, 0.03]));
  }
  setLights(k, low = false) { this.spots.forEach((s, i) => { s.intensity = s.base * k * (low ? [0.75, 0.75, 0.04, 0.6, 1][i] : 1); }); this.lamps.forEach(l => l.color.copy(this.lampBase).multiplyScalar(0.12 + 0.88 * k)); }
  cabView(on) { this.inside.visible = on; this.outside.visible = !on; this.roof.visible = true; for (const g of this.glass) g.visible = !on; }
}

export class Rider {
  constructor() {
    const g = this.root = new THREE.Group(), J = this.fig = new THREE.Group(); g.add(J); const jacket = std(0xe6502a, 0.8), pant = std(0x27323d, 0.9), skin = std(0x15181b, 0.4), helm = std(0xf1f3f5, 0.4), brd = std(0x16b8b0, 0.35);
    const cap = (a, b, r, m) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), D = B.clone().sub(A), o = new THREE.Mesh(new THREE.CapsuleGeometry(r, D.length(), 5, 12), m); o.position.copy(A).addScaledVector(D, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize()); o.castShadow = true; J.add(o); };
    const b = new THREE.Mesh(new RoundedBoxGeometry(0.29, 0.03, 1.56, 3, 0.014), brd); b.position.y = 0.03; b.castShadow = true; J.add(b); for (const s of [-1, 1]) { const t = new THREE.Mesh(new RoundedBoxGeometry(0.27, 0.03, 0.2, 2, 0.013), brd); t.position.set(0, 0.06, s * 0.82); t.rotation.x = -s * 0.4; J.add(t); }
    cap([0, 0.13, 0.26], [0.13, 0.46, 0.22], 0.085, pant); cap([0.13, 0.46, 0.22], [-0.05, 0.78, 0.08], 0.095, pant); cap([0, 0.13, -0.26], [0.13, 0.46, -0.24], 0.085, pant); cap([0.13, 0.46, -0.24], [-0.05, 0.78, -0.08], 0.095, pant);
    cap([-0.05, 0.85, 0], [0.1, 1.24, 0.03], 0.16, jacket); cap([0.1, 1.3, 0.17], [0.18, 1.1, 0.46], 0.06, jacket); cap([0.18, 1.1, 0.46], [0.2, 1.04, 0.7], 0.052, jacket); cap([0.1, 1.3, -0.15], [0.05, 1.08, -0.42], 0.06, jacket); cap([0.05, 1.08, -0.42], [0.12, 1.02, -0.64], 0.052, jacket);
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.14, 20, 16), helm); h.position.set(0.14, 1.54, 0.05); h.castShadow = true; J.add(h); const v = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), skin); v.position.set(0.17, 1.53, 0.1); J.add(v);
  }
  update(r, dt) {
    this.root.position.set(r.x, r.y + 0.02, r.z); this.root.rotation.y = r.heading; const e = 0.5, fx = Math.sin(r.heading), fz = Math.cos(r.heading), p = Math.atan2(r.ground(r.x + fx * e, r.z + fz * e) - r.ground(r.x - fx * e, r.z - fz * e), 2 * e);
    const tp = r.air ? 0.12 : p; this.p = (this.p ?? p) + (tp - (this.p ?? p)) * Math.min(1, dt * (r.air ? 2 : 12)); this.fig.rotation.set(-this.p, 0, -r.lean * 0.55); const sq = r.air ? 0.86 : 1 - r.brake * 0.1 - Math.abs(r.lean) * 0.06; this.fig.scale.y += (sq - this.fig.scale.y) * Math.min(1, dt * 9); this.fig.rotation.y = r.brake * 1.1;
  }
}

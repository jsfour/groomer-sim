// The skier and the snowboarder. A small skeleton is posed every frame from what the ride is
// doing (speed, lean, braking, air, landings), hands and feet are placed first, and knees and
// elbows are solved to reach them. Clothing is a set of tubes stretched over that skeleton.
import * as THREE from 'three';
import { cloth, layered, shiny } from './layers.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t;
const UP = V(0, 1, 0);

class Tube {                                   // cloth over a chain of points
  constructor(parent, mat, rings, shape, length, segs = 18) {
    this.n = rings; this.m = segs; this.shape = shape; const P = (rings + 1) * (segs + 1), uv = [], I = [];
    for (let i = 0; i <= rings; i++) for (let j = 0; j <= segs; j++) uv.push(j / segs, i / rings * length);
    for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) { const a = i * (segs + 1) + j, c = a + segs + 1; I.push(a, a + 1, c, a + 1, c + 1, c); }
    const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(P * 3), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(I);
    const m = this.mesh = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; parent.add(m);
    this.c = Array.from({ length: rings + 1 }, () => V()); this.T = V(); this.N = V(); this.B = V();
  }
  // a, b, c: start, joint, end. The corner at b is rounded so sleeves bend instead of folding flat.
  limb(a, b, c, front) {
    const la = a.distanceTo(b), lb = b.distanceTo(c), j = la / (la + lb), w = 0.13;
    for (let i = 0; i <= this.n; i++) {
      const t = i / this.n, p = this.c[i]; if (t < j - w) p.lerpVectors(a, b, t / j); else if (t > j + w) p.lerpVectors(b, c, (t - j) / (1 - j));
      else { const q = (t - j + w) / (2 * w), s = (1 - q) * (1 - q), e = q * q, k = 2 * q * (1 - q), ta = w / j, tb = w / (1 - j); p.set(0, 0, 0).addScaledVector(b, s * (1 - ta) + k + e * (1 - tb)).addScaledVector(a, s * ta).addScaledVector(c, e * tb); }
    }
    this.skin(() => front);
  }
  skin(front) {
    const { c, n, m, T, N, B } = this, P = this.g.attributes.position.array, Q = this.g.attributes.normal.array; let k = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n, [rx, rz, ox = 0] = this.shape(t), r2 = this.shape(Math.min(1, t + 0.02)), r1 = this.shape(Math.max(0, t - 0.02)), len = c[0].distanceTo(c[n]) || 1, sl = clamp(-(r2[0] - r1[0]) / (0.04 * len * 1.1), -3, 3);
      T.subVectors(c[Math.min(n, i + 1)], c[Math.max(0, i - 1)]).normalize(); N.copy(front(t)); N.addScaledVector(T, -N.dot(T)).normalize(); B.crossVectors(T, N);
      for (let j = 0; j <= m; j++) { const a = j / m * Math.PI * 2, u = Math.cos(a), v = Math.sin(a), z = u * rz + ox; for (const q of ['x', 'y', 'z']) { P[k] = c[i][q] + N[q] * z + B[q] * v * rx; Q[k++] = N[q] * u + B[q] * v + T[q] * sl; } }
    }
    this.g.attributes.position.needsUpdate = this.g.attributes.normal.needsUpdate = true;
  }
}
const profile = pts => t => { let i = 1; while (i < pts.length - 1 && t > pts[i][0]) i++; const a = pts[i - 1], b = pts[i], q = clamp((t - a[0]) / (b[0] - a[0]), 0, 1), s = q * q * (3 - 2 * q); return a.slice(1).map((v, k) => mix(v, b[k + 1], s)); };

// Two bones from a to c with a preferred direction for the joint.
function solve(a, c, l1, l2, pole, out) {
  const d = V().subVectors(c, a), L = d.length(), max = (l1 + l2) * 0.998; if (L > max) { c.copy(a).addScaledVector(d, max / L); } const D = Math.min(L, max); d.normalize();
  const x = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(); return out.copy(a).addScaledVector(d, x).addScaledVector(p, h);
}

// A ski or a board: outline with sidecut, round ends, turned-up tips and a printed top sheet.
function plank({ length, waist, wide, tip, curlF, curlB, thick, art }) {
  const n = 56, P = [], uv = [], I = [], rows = [], half = length / 2;
  for (let i = 0; i <= n; i++) {
    const s = -Math.cos(i / n * Math.PI), z = s * half, over = Math.max(0, (Math.abs(z) - half + tip) / tip), w = mix(waist, wide, Math.min(1, (Math.abs(z) / (half - tip)) ** 2)) / 2 * Math.sqrt(Math.max(0, 1 - over ** 2.4)), y = (z > 0 ? curlF : curlB) * over ** 2 + 0.006 * (1 - (z / half) ** 2);
    rows.push([z, Math.max(w, 0.001), y]);
  }
  const strip = (f, u0, u1) => { const b = P.length / 3; rows.forEach(([z, w, y]) => { const [x0, y0, x1, y1] = f(w, y); P.push(x0, y0, z, x1, y1, z); const v = z / length + 0.5; uv.push(u0(w), v, u1(w), v); }); for (let i = 0; i < n; i++) { const a = b + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }, U = w => 0.5 + w / wide * 0.96, L = w => 0.5 - w / wide * 0.96;
  strip((w, y) => [-w, y + thick, w, y + thick], L, U); const top = I.length; strip((w, y) => [w, y, -w, y], U, L); const base = I.length; strip((w, y) => [w, y + thick, w, y], () => 0, () => 0); strip((w, y) => [-w, y, -w, y + thick], () => 0, () => 0);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(I); g.computeVertexNormals(); g.addGroup(0, top, 0); g.addGroup(top, base - top, 1); g.addGroup(base, I.length - base, 2);
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 1024; art(cv.getContext('2d'), 256, 1024); const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
  const mats = [new THREE.MeshStandardMaterial({ map: tx, roughness: 0.24 }), new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.35 }), new THREE.MeshStandardMaterial({ color: 0xaeb6bd, roughness: 0.3, metalness: 0.9 })]; shiny.push(...mats);
  const m = new THREE.Mesh(g, mats); m.castShadow = m.receiveShadow = true; return m;
}
const boardArt = (c, w, h) => {                // a printed mountain at dusk
  const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0d2c4d'); g.addColorStop(0.45, '#1d8f97'); g.addColorStop(0.75, '#f2b45a'); g.addColorStop(1, '#e8502c'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.fillStyle = '#f7e6c4'; c.beginPath(); c.arc(w / 2, h * 0.7, 66, 0, 7); c.fill();
  [['#19607a', 0.62, 90], ['#123f5c', 0.52, 120], ['#0a2338', 0.4, 90]].forEach(([k, y, a], n) => { c.fillStyle = k; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, h * y); for (let i = 0; i <= 8; i++) c.lineTo(i / 8 * w, h * y + (i % 2 ? a : 0) * (0.5 + 0.5 * Math.sin(i * 3 + n * 2))); c.lineTo(w, 0); c.fill(); });
  c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 5; c.strokeRect(10, -10, w - 20, h + 20); for (const y of [0.33, 0.67]) for (let i = 0; i < 6; i++) { c.fillStyle = '#c9d3da'; c.beginPath(); c.arc(w / 2 + (i % 2 ? 26 : -26), h * y + ((i >> 1) - 1) * 30, 5, 0, 7); c.fill(); }
};
const skiArt = (c, w, h) => {
  c.fillStyle = '#f1f3f2'; c.fillRect(0, 0, w, h); c.fillStyle = '#14202b'; c.fillRect(0, h * 0.34, w, h * 0.3); for (let i = 0; i < 7; i++) { c.fillStyle = i % 2 ? '#ff5532' : '#16a3a0'; c.beginPath(); const y = h * (0.66 + i * 0.045); c.moveTo(0, y); c.lineTo(w, y + 60); c.lineTo(w, y + 84); c.lineTo(0, y + 24); c.fill(); }
  c.fillStyle = '#ff5532'; c.fillRect(0, 0, w, h * 0.12); c.fillStyle = '#14202b'; c.fillRect(0, h * 0.12, w, 14);
};

export class Rider {
  constructor(kind, detail) {
    this.kind = kind; const ski = kind === 'ski', root = this.root = new THREE.Group(), fig = this.fig = new THREE.Group(); root.add(fig); this.dust = { value: 0.25 }; const dust = this.dust;
    const jacket = ski ? { a: 0x1f7f86, b: 0x122a3a, c: 0xf0b63a, quilt: 1 } : { a: 0xd8552b, b: 0x2a2f3a, c: 0xf0e6d2, quilt: 0 }, pants = ski ? { a: 0x1b2430, b: 0x10161d, c: 0xf0b63a } : { a: 0x6d6a4c, b: 0x4c4a36, c: 0x2a2f3a };
    const body = cloth(detail, { ...jacket, girth: 1, joint: 0.16, block: ski ? [0.4, 0.7] : [0.36, 0.7], dust }), sleeve = cloth(detail, { ...jacket, girth: 0.42, joint: 0.29, block: ski ? [0, 0.09] : [0.4, 0.47], dust }), leg = cloth(detail, { ...pants, girth: 0.55, joint: 0.44, block: [0.4, 0.6], stripe: ski ? 0.8 : 0, dust }), knit = cloth(detail, { a: ski ? 0xf0b63a : 0x2a2f3a, b: 0x1a2028, girth: 0.4, joint: 0.05, dust });
    // Torso: hem, waist, chest, shoulders, collar. Each entry is position, half width, half depth, offset forward.
    this.torso = new Tube(fig, body, 26, profile([[0, 0.02, 0.02, 0], [0.012, 0.226, 0.205, 0.01], [0.16, 0.2, 0.172, 0.004], [0.38, 0.165, 0.128, 0], [0.62, 0.195, 0.145, 0.01], [0.79, 0.205, 0.128, 0], [0.88, 0.14, 0.105, -0.005], [0.94, 0.09, 0.09, 0], [1, 0.082, 0.085, 0]]), 0.72, 26);
    this.arms = [0, 1].map(() => new Tube(fig, sleeve, 22, profile([[0, 0.02, 0.02], [0.02, 0.07, 0.07], [0.12, 0.08, 0.082], [0.45, 0.064, 0.066], [0.55, 0.066, 0.066], [0.9, 0.054, 0.054], [1, 0.05, 0.05]]), 0.56));
    this.legs = [0, 1].map(() => new Tube(fig, leg, 26, profile([[0, 0.05, 0.055], [0.08, 0.09, 0.096], [0.25, 0.096, 0.103], [0.48, 0.078, 0.084], [0.56, 0.078, 0.084], [0.8, 0.083, 0.087], [0.95, ...(ski ? [0.092, 0.096] : [0.1, 0.108])], [1, ...(ski ? [0.09, 0.094] : [0.102, 0.112])]]), 0.86));
    this.neck = new Tube(fig, knit, 6, () => [0.07, 0.074], 0.14, 14);

    const std = (color, roughness, metalness = 0, extra) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }), hard = (c, r = 0.35) => layered(std(c, r), detail, 'plastic', { frost: 0.35, snow: 0.6 }), group = () => { const g = new THREE.Group(); fig.add(g); return g; };
    const put = (p, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz); m.castShadow = m.receiveShadow = true; p.add(m); return m; }, ball = (r, w = 24, h = 18, ...a) => new THREE.SphereGeometry(r, w, h, ...a), cap = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 14), bx = (x, y, z) => new THREE.BoxGeometry(x, y, z, 2, 2, 2), tor = (R, r, arc = 6.2832) => new THREE.TorusGeometry(R, r, 10, 36, arc);

    // Head: helmet with vents and brim, goggles with a mirrored lens, a bit of face, gaiter
    const H = this.head = group(), shell = hard(ski ? 0xe9ecee : 0x23282f, 0.28), dark = hard(0x14181d, 0.6), skin = std(0xc98f6b, 0.55), lens = new THREE.MeshPhysicalMaterial({ color: ski ? 0xd8622a : 0x2c7fb8, roughness: 0.05, metalness: 0.95, iridescence: 1, iridescenceIOR: 1.7 }); shiny.push(lens);
    put(H, ball(0.108), skin, 0, -0.012, 0.012, 0, 0, 0, 0.84, 1.08, 0.95); put(H, ball(0.018, 12, 10), skin, 0, -0.028, 0.115, 0.3, 0, 0, 0.8, 1.2, 1);
    put(H, ball(0.142, 36, 24, 0, 6.2832, 0, 1.66), shell, 0, 0.026, -0.014, -0.34, 0, 0, 0.93, 1.02, 1.1); put(H, tor(0.138, 0.009), dark, 0, 0.012, -0.018, Math.PI / 2 - 0.34, 0, 0, 0.93, 1.1, 1);
    for (const s of [-1, 1]) { put(H, ball(0.055, 16, 12), dark, s * 0.112, -0.035, -0.008, 0, 0, 0, 0.42, 1.15, 0.95); for (let i = 0; i < 3; i++) put(H, bx(0.012, 0.008, 0.05), dark, s * (0.03 + i * 0.026), 0.158 - i * i * 0.007 - i * 0.004, 0.02, 0.06, 0, -s * i * 0.25); }
    put(H, ball(0.121, 30, 16, 0.42, 2.3, 1.18, 0.78), lens, 0, 0.004, 0.012, 0, 0, 0, 1.0, 0.95, 1.06); put(H, ball(0.118, 30, 16, 0.3, 2.54, 1.06, 1.02), dark, 0, 0.004, 0.01, 0, 0, 0, 1.0, 0.95, 1.04); put(H, ball(0.112, 26, 14, 0, 6.2832, 1.62, 1.2), hard(ski ? 0x1b2f3c : 0x3a3f47, 0.85), 0, 0.0, 0.012, 0, 0, 0, 0.9, 1.12, 1.02); put(H, tor(0.1405, 0.0065, 3.9), ski ? hard(0xf0b63a, 0.7) : hard(0xf0e6d2, 0.7), 0, 0.02, -0.012, Math.PI / 2 - 0.12, 0, -3.52, 0.955, 1.1, 2.8);
    // Snowboarder wears a hood down, skier a small pack
    const K = this.back = group();
    if (ski) { const pk = cloth(detail, { a: 0xf0b63a, b: 0x14202b, girth: 0.8, joint: 2, block: [0.1, 0.16], dust }); const g = new THREE.CapsuleGeometry(0.1, 0.18, 10, 24); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setY(i, u.getY(i) * 0.4); put(K, g, pk, 0, -0.17, -0.17, 0.06, 0, 0, 1.25, 1, 0.75); for (const s of [-1, 1]) { put(K, tor(0.15, 0.014, 3.6), dark, s * 0.105, -0.13, -0.02, 0, Math.PI / 2, 0.2, 1.05, 1.15, 1); } put(K, bx(0.17, 0.018, 0.012), dark, 0, -0.14, 0.148); }
    else { const hd = cloth(detail, { ...jacket, girth: 0.6, joint: 0.05, dust }), g = new THREE.TorusGeometry(0.105, 0.05, 14, 30); put(K, g, hd, 0, 0.03, -0.055, 1.15, 0, 0, 1.1, 1, 1.3); put(K, ball(0.1, 18, 14), hd, 0, -0.06, -0.125, 0, 0, 0, 1.15, 1.1, 0.62); }
    // Hands
    const glove = hard(ski ? 0x14202b : 0x1b1e23, 0.75), trim = hard(ski ? 0xf0b63a : 0xd8552b, 0.7);
    this.hands = [0, 1].map(i => { const g = group(), s = i ? -1 : 1; put(g, cap(0.036, 0.05), glove, 0, 0, 0.055, Math.PI / 2, 0, 0, 1.2, 1, 0.82); if (ski) put(g, cap(0.028, 0.05), glove, 0, -0.035, 0.075, 0, 0, Math.PI / 2); put(g, cap(0.016, 0.035), glove, s * -0.036, 0.0, 0.055, 1.2, 0, s * 0.5); put(g, new THREE.CylinderGeometry(0.046, 0.054, 0.085, 18), glove, 0, 0, -0.012, Math.PI / 2); put(g, tor(0.05, 0.009), trim, 0, 0, -0.045); return g; });
    // Boots and gear
    const G = this.gear = [], bootC = hard(ski ? 0xe8ebec : 0x2b2622, 0.3), bootD = hard(ski ? 0xff5532 : 0x15171a, 0.5), alloy = layered(std(0xb9c0c6, 0.3, 0.9), detail, 'metal', { frost: 0.2, snow: 0.3 });
    this.boots = [0, 1].map(() => { const g = group();   // origin at the sole, +z towards the toes, ankle at y 0.13
      put(g, cap(0.05, 0.17), bootD, 0, 0.045, 0.045, Math.PI / 2, 0, 0, 1, 1, 0.82); put(g, cap(0.052, 0.12), bootC, 0, 0.078, 0.03, Math.PI / 2, 0, 0, 1.02, 1.1, 0.95); put(g, new THREE.CylinderGeometry(0.068, 0.06, ski ? 0.2 : 0.11, 22), bootC, 0, ski ? 0.19 : 0.145, -0.018, 0.2, 0, 0, 0.94, 1, 1.12); put(g, tor(0.066, 0.011), bootD, 0, ski ? 0.285 : 0.198, ski ? 0.001 : -0.01, Math.PI / 2 + 0.2, 0, 0, 0.94, 1.12, 1);
      if (ski) for (let i = 0; i < 4; i++) { put(g, bx(0.1, 0.014, 0.018), alloy, 0, 0.1 + i * 0.05, 0.062 - (i > 1 ? 0.004 : 0) + (i === 0 ? 0.02 : 0), 0.2); put(g, bx(0.022, 0.024, 0.03), bootD, 0.052, 0.1 + i * 0.05, 0.046); } else for (let i = 0; i < 3; i++) put(g, bx(0.055, 0.006, 0.012), trim, 0, 0.11 + i * 0.034, 0.058 - i * 0.003 + (i < 1 ? 0.02 : 0), 0.35, 0, i % 2 ? 0.3 : -0.3);
      return g; });
    if (ski) for (let i = 0; i < 2; i++) {
      const g = group(); g.add(plank({ length: 1.72, waist: 0.092, wide: 0.128, tip: 0.2, curlF: 0.075, curlB: 0.022, thick: 0.014, art: skiArt })); put(g, bx(0.075, 0.035, 0.09), bootD, 0, 0.04, 0.175); put(g, bx(0.05, 0.05, 0.05), alloy, 0, 0.06, 0.16); put(g, bx(0.07, 0.035, 0.12), bootD, 0, 0.04, -0.135); put(g, bx(0.055, 0.075, 0.04), alloy, 0, 0.072, -0.125, -0.25); put(g, bx(0.02, 0.012, 0.11), trim, 0, 0.1, -0.17, -0.35); G.push(g);
    } else {
      const g = group(); g.add(plank({ length: 1.56, waist: 0.255, wide: 0.3, tip: 0.24, curlF: 0.075, curlB: 0.065, thick: 0.013, art: boardArt })); G.push(g);
      for (const s of [1, -1]) { const b = new THREE.Group(); b.position.set(0, 0.02, s * 0.26); b.rotation.y = -Math.PI / 2 + s * 0.22; g.add(b); put(b, new THREE.CylinderGeometry(0.05, 0.052, 0.012, 22), alloy, 0, 0.006, 0); put(b, bx(0.12, 0.018, 0.25), bootD, 0, 0.012, 0); for (const q of [-1, 1]) put(b, bx(0.01, 0.06, 0.16), bootD, q * 0.063, 0.04, -0.03);
        const hb = put(b, new THREE.CylinderGeometry(0.076, 0.07, 0.13, 20, 1, true, 2.3, 1.68), hard(0x15171a, 0.5), 0, 0.105, -0.022, 0.2); hb.material.side = THREE.DoubleSide; put(b, tor(0.07, 0.013, 3.1416), trim, 0, 0.082, 0.0, -0.55, 0, 0, 0.98, 1.0, 1.7); put(b, tor(0.06, 0.011, 3.1416), trim, 0, 0.035, 0.095, 0.2, 0, 0, 0.98, 1.05, 1.7); }
    }
    this.poles = ski ? [0, 1].map(() => { const g = group(); put(g, new THREE.CylinderGeometry(0.0085, 0.0055, 1.1, 10), layered(std(0xd8dde0, 0.3, 0.8), detail, 'metal', { frost: 0.1, snow: 0 }), 0, -0.55, 0); put(g, cap(0.015, 0.09), bootD, 0, -0.01, 0); put(g, new THREE.ConeGeometry(0.043, 0.012, 18), bootD, 0, -1.02, 0); put(g, tor(0.045, 0.004), glove, 0, -0.03, 0.03, 0.4); return g; }) : [];
    this.s = { h: 0.1, hv: 0, lean: 0, tuck: 0, brake: 0, air: 0, rest: 1, grab: 0, plant: 0, side: 1, push: 0, spin: 0 }; this.t = 0;
    this.j = { P: V(), C: V(), Hd: V(), hip: [V(), V()], sh: [V(), V()], an: [V(), V()], kn: [V(), V()], ha: [V(), V()], el: [V(), V()] }; this.mat = new THREE.Matrix4();
  }
  place(g, pos, fwd, up) { const z = fwd.clone().normalize(), x = V().crossVectors(up, z).normalize(), y = V().crossVectors(z, x); this.mat.makeBasis(x, y, z); g.quaternion.setFromRotationMatrix(this.mat); g.position.copy(pos); }
  // Something for the menu: stand still and breathe.
  stand(x, y, z, yaw, dt) { this.pose({ x, y, z, heading: yaw, speed: 0, lean: Math.sin(this.t * 0.6 + (this.kind === 'ski' ? 0 : 2)) * 0.06, brake: 0, air: false, shake: 0, spin: 0, ground: () => 0 }, dt, 0); }
  update(r, dt) { const e = 0.5, fx = Math.sin(r.heading), fz = Math.cos(r.heading); this.pose(r, dt, Math.atan2(r.ground(r.x + fx * e, r.z + fz * e) - r.ground(r.x - fx * e, r.z - fz * e), 2 * e)); }
  pose(r, dt, slope) {
    const ski = this.kind === 'ski', s = this.s, J = this.j, v = r.speed, to = (k, x, rate) => { s[k] += (x - s[k]) * Math.min(1, dt * rate); }; this.t += dt; const t = this.t;
    to('lean', r.lean, 7); to('brake', r.air ? 0 : r.brake, 6); to('tuck', !r.air && r.tucked && v > 7 ? 1 : 0, 3); to('air', r.air ? 1 : 0, r.air ? 7 : 12); to('rest', v < 1.2 ? 1 : 0, 3); to('grab', r.air && r.grab ? 1 : 0, 8); to('push', r.pushing ? 1 : 0, 6);
    if (this.was && !r.air) s.hv += 3 + Math.min(5, (r.hit || 0) * 3); if (!this.was && r.air) s.hv -= 2.2; this.was = r.air;
    const want = 0.34 + Math.abs(s.lean) * 0.2 + s.tuck * 0.42 + s.air * 0.22 + s.grab * 0.35 + s.brake * 0.18 - s.rest * 0.3 + (r.shake || 0) * 0.12 * Math.sin(t * 26); s.hv += ((want - s.h) * 90 - s.hv * 13) * dt; s.h = clamp(s.h + s.hv * dt, -0.02, 1.05); const h = s.h;
    this.root.position.set(r.x, r.y + 0.012, r.z); this.root.rotation.y = r.heading + (r.spin || 0); const tp = r.air ? 0.14 : slope; this.p = (this.p ?? tp) + (tp - (this.p ?? tp)) * Math.min(1, dt * (r.air ? 2 : 12)); this.fig.rotation.x = -this.p;

    // Gear: edge angle follows the lean, and braking turns it across the slope
    const bank = s.lean * clamp(v / 10, 0.25, 1) * 0.72 * (1 - s.air * 0.6), yaw = s.brake * 1.2 * (this.dir = v > 1 && !s.brake ? (s.lean < 0 ? -1 : 1) : this.dir || 1) * (ski ? 1 : 1), edge = -bank * 1.15 - s.brake * 0.34 * Math.sign(yaw || 1), cy = Math.cos(yaw), sy = Math.sin(yaw), incl = V(Math.sin(bank), Math.cos(bank), 0);
    const gq = new THREE.Quaternion().setFromEuler(new THREE.Euler(s.air * 0.1, yaw, edge, 'YXZ')), wide = 0.115 + Math.abs(bank) * 0.13 + s.air * 0.03, lift = s.grab * (ski ? 0.16 : 0.2) + s.air * 0.06;
    const facing = (a) => V(Math.sin(a), 0, Math.cos(a)), left = d => V(d.z, 0, -d.x);
    let hipA, chestA;
    if (ski) { hipA = yaw * 0.55; chestA = yaw * 0.12 - s.lean * 0.18; } else { hipA = -1.25 + yaw * 0.9 - s.lean * 0.15; chestA = -0.8 + yaw * 0.75 - s.lean * 0.3 + s.tuck * 0.15; }
    const hipF = facing(hipA), hipL = left(hipF), chF = facing(chestA), chL = left(chF);
    for (let i = 0; i < 2; i++) {
      const q = i ? -1 : 1, boot = this.boots[i]; let foot, dir;
      if (ski) { const inside = clamp(bank * q * 2, -1, 1), x = q * wide, z = inside * 0.09 + s.push * Math.sin(t * 5 + i * 3.14) * 0.05; foot = V(x * cy + z * sy, lift, -x * sy + z * cy); if (s.grab > 0.01) foot.x += q * s.grab * 0.05; dir = V(0, 0, 1).applyQuaternion(gq); const gu = V(0, 1, 0).applyQuaternion(gq), sk = this.gear[i]; sk.quaternion.copy(gq); if (s.grab > 0.05) sk.rotateY(-q * s.grab * 0.22); sk.position.copy(foot).addScaledVector(gu, 0); foot.addScaledVector(gu, 0.045); this.place(boot, foot, dir, gu); J.an[i].copy(foot).addScaledVector(gu, 0.2).addScaledVector(dir, 0.012); }
      else { const gu = V(0, 1, 0).applyQuaternion(gq); this.gear[0].quaternion.copy(gq); this.gear[0].position.set(0, lift, 0); foot = V(0, 0.036, q * 0.26).applyQuaternion(gq); foot.y += lift; dir = facing(-Math.PI / 2 + q * 0.22).applyQuaternion(gq); this.place(boot, foot, dir, gu); J.an[i].copy(foot).addScaledVector(gu, 0.13).addScaledVector(dir, 0.012); }
    }
    const mid = V().addVectors(J.an[0], J.an[1]).multiplyScalar(0.5), tall = mix(ski ? 0.7 : 0.77, ski ? 0.33 : 0.4, clamp(h, 0, 1)) - s.grab * 0.05;
    J.P.copy(mid).addScaledVector(incl, tall).addScaledVector(hipF, -0.05 - 0.17 * h); J.P.z -= s.brake * 0.2; if (!ski) { J.P.x += bank > 0 ? bank * 0.1 : bank * 0.02; J.P.z += s.lean * 0.02; } J.P.y += Math.sin(t * 1.9) * 0.004 * s.rest;
    const flex = (ski ? 0.3 + h * 0.62 + s.tuck * 0.35 : 0.2 + h * 0.62) * (1 - s.rest * 0.55), up = V(Math.sin(bank * 0.35), Math.cos(bank * 0.35), 0), spine = up.clone().multiplyScalar(Math.cos(flex)).addScaledVector(chF, Math.sin(flex)).normalize(); J.C.copy(J.P).addScaledVector(spine, 0.46);
    // Torso curve, from below the hips to the collar
    const T = this.torso, nk = spine.clone().lerp(up, 0.55).normalize(), low = J.P.clone().addScaledVector(up, -0.13).addScaledVector(hipF, 0.02), bend = J.P.clone().addScaledVector(up.clone().lerp(spine, 0.4).normalize(), 0.2), collar = J.C.clone().addScaledVector(nk, 0.13);
    for (let i = 0; i <= T.n; i++) { const q = i / T.n, a = (1 - q) ** 3, b = 3 * q * (1 - q) ** 2, c = 3 * q * q * (1 - q), d = q ** 3; T.c[i].set(0, 0, 0).addScaledVector(low, a).addScaledVector(bend, b).addScaledVector(J.C, c).addScaledVector(collar, d); }
    T.skin(q => V().lerpVectors(hipF, chF, clamp(q * 1.3, 0, 1)));
    this.place(this.back, J.C, chF.clone().addScaledVector(spine, -chF.dot(spine)), spine);
    // Head stays level and looks where the ride is going
    const look = facing((ski ? 0 : -0.12) + s.lean * 0.35 - (r.spin ? 0 : 0) + s.rest * (ski ? 0.12 : -0.35) + Math.sin(t * 0.5) * 0.12 * s.rest); look.y = -0.06 + s.tuck * 0.06 + this.p * -0.3 * (1 - s.rest); J.Hd.copy(J.C).addScaledVector(nk, 0.25).addScaledVector(look, 0.03); this.place(this.head, J.Hd, look, up);
    this.neck.c.forEach((c, i) => c.copy(J.C).addScaledVector(nk, 0.09 + i / 6 * 0.1)); this.neck.skin(() => chF);
    // Legs
    for (let i = 0; i < 2; i++) { const q = i ? -1 : 1; J.hip[i].copy(J.P).addScaledVector(hipL, q * 0.088).addScaledVector(incl, -0.02); const pole = ski ? facing(yaw).addScaledVector(hipL, q * 0.08) : hipF.clone().addScaledVector(V(0, 0, 1), q * 0.38); solve(J.hip[i], J.an[i], 0.43, 0.42, pole, J.kn[i]); this.legs[i].limb(J.hip[i], J.kn[i], J.an[i], hipF); }
    // Hands
    if (ski && Math.sign(s.lean) !== s.side && Math.abs(s.lean) > 0.25) { s.side = Math.sign(s.lean); s.plant = 1; } s.plant = Math.max(0, s.plant - dt * 1.9);
    for (let i = 0; i < 2; i++) {
      const q = i ? -1 : 1, S = J.sh[i].copy(J.C).addScaledVector(chL, q * 0.165).addScaledVector(spine, 0.03), Hn = J.ha[i], at = (f, l, u) => V().copy(J.C).addScaledVector(chF, f).addScaledVector(chL, q * l).addScaledVector(UP, u); let dir;
      if (ski) {
        Hn.copy(at(0.33, 0.33, -0.22 + Math.abs(bank) * 0.02)); Hn.lerp(at(0.4, 0.09, -0.16), s.tuck); Hn.lerp(at(0.18, 0.46, 0.02 + q * 0.04), s.air * (1 - s.grab)); dir = V(q * 0.12, -0.74, -0.66); dir.lerp(V(q * 0.1, 0.06, -1), s.tuck);
        const pl = s.side === q ? Math.sin(s.plant * Math.PI) : 0; Hn.lerp(at(0.46, 0.27, -0.12), pl); dir.lerp(V(q * 0.06, -0.95, 0.3), pl);
        const pu = s.push * (0.5 + 0.5 * Math.sin(t * 5)); Hn.lerp(at(0.42, 0.24, 0.0), s.push * (1 - pu)); Hn.lerp(at(-0.18, 0.3, -0.42), s.push * pu); dir.lerp(V(0, -0.8, -0.6), s.push); Hn.lerp(at(0.16, 0.3, -0.4), s.rest * (1 - s.push)); dir.lerp(V(q * 0.16, -0.98, 0.14), s.rest * (1 - s.push));
        if (i === 1) Hn.lerp(V(-0.18, lift + 0.12, 0.02), s.grab); dir.applyAxisAngle(V(0, 1, 0), yaw * 0.2).normalize();
      } else {
        const lead = q > 0; Hn.copy(lead ? at(0.16, 0.5, -0.2) : at(0.14, 0.46, -0.16)); Hn.y += (lead ? -1 : 1) * s.lean * 0.09; Hn.lerp(lead ? at(0.24, 0.4, -0.3) : at(-0.02, 0.36, -0.28), s.tuck); Hn.lerp(at(0.12, 0.5, lead ? 0.12 : 0.02), s.air * (1 - s.grab)); Hn.lerp(at(0.1, 0.25, -0.45), s.rest);
        if (!lead) Hn.lerp(V(-0.17, lift + 0.05, 0.02), s.grab); else Hn.lerp(at(-0.05, 0.45, 0.3), s.grab);
      }
      const elbow = V().addScaledVector(chL, q * (ski ? 0.7 : 0.4)).addScaledVector(chF, -0.55).add(V(0, -0.65, 0)); solve(S, Hn, 0.285, 0.27, elbow, J.el[i]); this.arms[i].limb(S, J.el[i], Hn, chF);
      const fo = V().subVectors(Hn, J.el[i]).normalize(); this.place(this.hands[i], Hn, fo, Math.abs(fo.y) > 0.9 ? chF : UP); if (ski) { const pp = this.poles[i], g = V(0, 0, 0.075).applyQuaternion(this.hands[i].quaternion).add(Hn); pp.position.copy(g); pp.quaternion.setFromUnitVectors(V(0, -1, 0), dir); }
    }
  }
}

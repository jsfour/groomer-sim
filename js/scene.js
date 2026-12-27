// Everything you see that isn't the cat: snow surface, far terrain, sky, trees, lift.
import * as THREE from 'three';
import { fbm, noise, targetHeight, JUMP } from './levels.js';

const SNOW_GLSL = /* glsl */`
uniform sampler2D uSnow, uGround; uniform vec2 uOrg, uGrid; uniform float uCell, uDay, uTime;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
`;

export function snowUniforms(field, renderer) {
  const mk = (data, fmt, lin) => {
    const t = new THREE.DataTexture(data, field.nx, field.nz, fmt, THREE.FloatType);
    t.minFilter = t.magFilter = lin ? THREE.LinearFilter : THREE.NearestFilter; t.needsUpdate = true; return t;
  };
  const lin = !!renderer.getContext().getExtension('OES_texture_float_linear');
  const snow = mk(field.tex, THREE.RGBAFormat, true), ground = mk(field.ground, THREE.RedFormat, false);
  if (!lin) snow.internalFormat = 'RGBA16F';
  return { uSnow: { value: snow }, uGround: { value: ground }, uOrg: { value: new THREE.Vector2(field.ox, field.oz) }, uGrid: { value: new THREE.Vector2(field.nx, field.nz) },
    uCell: { value: field.c }, uDay: { value: 0 }, uTime: { value: 0 } };
}

// Send only the patches that changed this frame.
export function uploadSnow(renderer, field, tex) {
  const gl = renderer.getContext(), p = renderer.properties.get(tex);
  if (!p.__webglTexture) { field.dirty.length = 0; field.syncTex(0, 0, field.nx - 1, field.nz - 1); return; }
  if (!field.dirty.length) return;
  renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, p.__webglTexture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, field.nx);
  for (const [i0, j0, i1, j1] of field.dirty) {
    field.syncTex(i0, j0, i1, j1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, i0, j0, i1 - i0 + 1, j1 - j0 + 1, gl.RGBA, gl.FLOAT, field.tex, (j0 * field.nx + i0) * 4);
  }
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); field.dirty.length = 0;
}

export function snowMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      ${SNOW_GLSL}
      attribute vec2 aOff; attribute float aSkirt; varying vec2 vP; varying vec2 vG;
      float gAt(ivec2 i){ return texelFetch(uGround, clamp(i, ivec2(0), ivec2(uGrid)-1), 0).r; }
      float gnd(vec2 p){ vec2 q=(p-uOrg)/uCell-.5; vec2 f=fract(q); ivec2 i=ivec2(floor(q)); return mix(mix(gAt(i),gAt(i+ivec2(1,0)),f.x),mix(gAt(i+ivec2(0,1)),gAt(i+ivec2(1,1)),f.x),f.y); }`)
      .replace('#include <beginnormal_vertex>', `vP = position.xz + aOff; vec2 uvS=(vP-uOrg)/(uGrid*uCell);
        vG = vec2(gnd(vP+vec2(.4,0.))-gnd(vP-vec2(.4,0.)), gnd(vP+vec2(0.,.4))-gnd(vP-vec2(0.,.4)))/.8;
        vec3 objectNormal = normalize(vec3(-vG.x,1.,-vG.y));`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(vP.x, gnd(vP)+textureLod(uSnow,uvS,0.).r-aSkirt*.7, vP.y);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      ${SNOW_GLSL}
      varying vec2 vP; varying vec2 vG; vec4 S; float gGlint; vec3 gN;`)
      .replace('#include <color_fragment>', `
        vec2 uvS=(vP-uOrg)/(uGrid*uCell), e=1./uGrid; S=texture2D(uSnow,uvS);
        float dir=texelFetch(uSnow,ivec2((vP-uOrg)/uCell),0).b;
        vec2 gr=vG+vec2(texture2D(uSnow,uvS+vec2(e.x,0.)).r-texture2D(uSnow,uvS-vec2(e.x,0.)).r, texture2D(uSnow,uvS+vec2(0.,e.y)).r-texture2D(uSnow,uvS-vec2(0.,e.y)).r)/(2.*uCell);
        vec2 F=vec2(sin(dir),cos(dir)), Rt=vec2(-F.y,F.x);
        float px=length(fwidth(vP)), cord=smoothstep(.15,.6,S.g), trk=smoothstep(.15,.7,-S.g), rough=(1.-cord)*(1.-trk);
        float a1=dot(vP,Rt)/.13, f1=1.-smoothstep(.02,.075,px);
        gr+=Rt*cos(a1*6.2832)*.62*cord*f1;
        float a2=fract(dot(vP,F)/.34), f2=1.-smoothstep(.04,.17,px); float bar=smoothstep(.0,.12,a2)-smoothstep(.42,.54,a2);
        gr+=F*(smoothstep(.0,.1,a2)*(1.-smoothstep(.1,.2,a2))-smoothstep(.4,.5,a2)*(1.-smoothstep(.5,.6,a2)))*1.1*trk*f2;
        float f3=1.-smoothstep(.02,.2,px); vec2 q=vP*5.; float n0=vn(q);
        gr+=vec2(vn(q+vec2(.25,0.))-n0,vn(q+vec2(0.,.25))-n0)*1.5*rough*f3;
        vec2 q2=vP*1.3; float n1=vn(q2); gr+=vec2(vn(q2+vec2(.2,0.))-n1,vn(q2+vec2(0.,.2))-n1)*.6*rough;
        gN=normalize(vec3(-gr.x,1.,-gr.y));
        float ice=smoothstep(.1,.7,-S.a)*rough;
        vec3 col=mix(vec3(.86,.9,.95),vec3(.93,.95,.98),clamp(S.a*2.,0.,1.));
        col=mix(col,vec3(.56,.7,.82),ice*.8);
        col*=1.-trk*.16*(1.-bar*.6); col*=1.-cord*.1*(.5+.5*sin(a1*6.2832))*f1;
        vec3 V0=normalize(cameraPosition-vec3(vP.x,0.,vP.y)); col*=1.+cord*.09*sign(F.y)*.6;
        float bare=1.-smoothstep(.03,.17,S.r+(n0-.5)*.12); vec3 dirt=mix(vec3(.16,.12,.085),vec3(.3,.26,.2),n0); col=mix(col,dirt,bare);
        diffuseColor.rgb*=col; gGlint=(1.-bare)*(1.-ice);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=mix(roughness,.28,ice);`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal=normalize((viewMatrix*vec4(gN,0.)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec2 gp=vP*26.; vec2 gi=floor(gp); float r=h21(gi), r2=h21(gi+7.3); vec3 vd=normalize(vViewPosition);
          float tw=pow(max(0.,sin(r*40.+dot(vd,vec3(31.,17.,23.))*9.+r2*6.)),28.);
          float d=length(fract(gp)-vec2(.25+.5*r,.25+.5*r2)); float near=1.-smoothstep(.012,.05,px);
          reflectedLight.directSpecular+=reflectedLight.directDiffuse*smoothstep(.22,.0,d)*tw*near*gGlint*step(.72,r2)*14.; }`);
  };
  m.customProgramCacheKey = () => 'snow';
  return m;
}

// The snow surface is drawn in 10 m tiles: fine near the camera, coarse far away.
export class SnowMesh {
  constructor(field, material) {
    this.f = field; this.T = 10; this.group = new THREE.Group(); this.lod = [0.2, 0.5, 1, 2.5].map((s, i) => this.tile(s, material, i));
    this.tiles = []; for (let x = 0; x < field.W - 0.1; x += this.T) for (let z = 0; z < field.L - 0.1; z += this.T) this.tiles.push([field.ox + x, z]);
    this.scale = 1;
  }
  tile(s, material) {
    const n = Math.round(this.T / s), P = [], K = [], I = [], row = n + 3;
    for (let j = -1; j <= n + 1; j++) for (let i = -1; i <= n + 1; i++) {
      P.push(Math.min(n, Math.max(0, i)) * s, 0, Math.min(n, Math.max(0, j)) * s); K.push(i < 0 || j < 0 || i > n || j > n ? 1 : 0);
    }
    for (let j = 0; j < n + 2; j++) for (let i = 0; i < n + 2; i++) { const a = j * row + i; I.push(a, a + row, a + 1, a + 1, a + row, a + row + 1); }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aSkirt', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const off = new THREE.InstancedBufferAttribute(new Float32Array(240 * 2), 2); off.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aOff', off); g.instanceCount = 0;
    const m = new THREE.Mesh(g, material); m.frustumCulled = false; m.receiveShadow = true; this.group.add(m); return { g, off };
  }
  update(cam) {
    const n = [0, 0, 0, 0], T = this.T, k = this.scale, fr = this.fr || (this.fr = new THREE.Frustum()), M = this.M || (this.M = new THREE.Matrix4()), b = this.b || (this.b = new THREE.Box3());
    fr.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const [x, z] of this.tiles) {
      const y = this.f.ground[this.f.index(x + 5, z + 5)]; b.min.set(x, y - 6, z); b.max.set(x + T, y + 8, z + T);
      if (!fr.intersectsBox(b)) continue;
      const d = Math.hypot(Math.max(0, Math.abs(cam.position.x - x - 5) - 5), Math.max(0, Math.abs(cam.position.z - z - 5) - 5));
      const l = d < 14 * k ? 0 : d < 38 * k ? 1 : d < 90 * k ? 2 : 3; const o = this.lod[l].off; o.array[n[l] * 2] = x; o.array[n[l] * 2 + 1] = z; n[l]++;
    }
    this.lod.forEach((q, i) => { q.g.instanceCount = n[i]; q.off.needsUpdate = true; });
  }
}

export function farTerrain(L, f) {
  const xs = [], zs = []; for (let x = -420; x <= 420; x += Math.abs(x) < 60 ? 4 : 12) xs.push(x); for (let z = -330; z <= 640; z += z > -40 && z < 280 ? 5 : 15) zs.push(z);
  const P = [], C = [], I = [];
  for (const z of zs) for (const x of xs) {
    const inF = x > f.ox - 1 && x < f.ox + f.W + 1 && z > -1 && z < f.L + 1, deep = x > f.ox + 4 && x < f.ox + f.W - 4 && z > 5 && z < f.L - 5;
    P.push(x, L.ground(x, z) + (deep ? -5 : inF ? 0.8 : 0.95), z); const c = 0.86 + 0.1 * fbm(x / 9, z / 9); C.push(c * 0.95, c * 0.985, c * 1.03);
  }
  const w = xs.length; for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i; I.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })); m.receiveShadow = true; return m;
}

export function sky() {
  const U = { uDay: { value: 0 }, uCloud: { value: 0 }, uTime: { value: 0 }, uMoon: { value: new THREE.Vector3(-0.45, 0.42, 0.6).normalize() }, uSun: { value: new THREE.Vector3(0.62, 0.13, 0.75).normalize() } };
  const m = new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
    fragmentShader: `varying vec3 d; uniform float uDay,uCloud,uTime; uniform vec3 uMoon,uSun;
      float h(vec3 p){ return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5); }
      float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y); }
      float fb(vec2 p){ return n(p)*.5+n(p*2.1)*.27+n(p*4.3)*.14+n(p*8.7)*.09; }
      void main(){ vec3 v=normalize(d); float y=max(v.y,0.);
        vec3 night=mix(vec3(.035,.06,.125),vec3(.006,.011,.032),pow(y,.45)); night+=vec3(.05,.035,.03)*exp(-y*14.)*smoothstep(-.2,.9,v.z);
        vec3 c0=floor(v*190.); float s=h(c0); vec3 sp=fract(v*190.)-.5; night+=smoothstep(.9972,1.,s)*smoothstep(.45,.05,length(sp))*vec3(.9,.95,1.1)*1.6*smoothstep(.02,.25,y)*(1.-uCloud);
        float md=dot(v,uMoon); night+=(smoothstep(.99955,.9997,md)*vec3(2.6,2.6,2.4)*(.8+.2*n(v.xy*160.))+pow(max(md,0.),240.)*vec3(.2,.24,.32)+pow(max(md,0.),18.)*vec3(.018,.026,.045))*(1.-uCloud*.85);
        float sd=max(dot(v,uSun),0.); vec3 day=mix(vec3(1.,.62,.42),vec3(.28,.47,.8),smoothstep(0.,.42,y)); day=mix(day,vec3(.95,.72,.68),exp(-y*7.)*.7);
        day+=pow(sd,8.)*vec3(.6,.28,.1)+pow(sd,300.)*vec3(4.,2.8,1.6);
        vec2 cp=v.xz/(y+.12); float cl=smoothstep(.46,.82,fb(cp*1.3+uTime*.004))*smoothstep(.0,.2,y);
        night=mix(night,vec3(.03,.042,.07),clamp(cl*.6+uCloud*.92,0.,1.)); day=mix(day,mix(vec3(1.,.7,.6),vec3(1.),y),cl*.6);
        gl_FragColor=vec4(mix(night,day,uDay),1.); }` });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), m); mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.U = U; return mesh;
}

export function ranges(seed) {                       // distant ridgelines
  const g = new THREE.Group(); g.mats = [];
  [[760, 150, 0], [640, 95, 1], [540, 48, 2]].forEach(([r, h, n]) => {
    const P = [], C = [], I = [], N = 260, R = 5;
    for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI * 2, q = 40 + seed * 9 + n * 31, cx = Math.cos(a) * 3.4 + q, cy = Math.sin(a) * 3.4 + q;
      const top = h * (0.35 + 1.05 * Math.pow(fbm(cx * 1.6, cy * 1.6), 1.25) + 0.22 * Math.abs(noise(cx * 7, cy * 7) - 0.5));
      for (let k = 0; k <= R; k++) { const t = k / R, w = (noise(cx * 9 + k * 3, cy * 9) - 0.5) * 34 * (t < 1 ? 1 : 0); P.push(Math.cos(a) * (r - (1 - t) * 90 + w * 0.6), -190 + (top + 190) * (0.35 + 0.65 * t) + w * 0.25, Math.sin(a) * (r - (1 - t) * 90 + w * 0.6)); const c = 0.4 + 0.6 * t; C.push(c, c, c); }
    }
    const w = R + 1; for (let i = 0; i < N; i++) for (let k = 0; k < R; k++) { const a = i * w + k; I.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
    let geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I); geo = geo.toNonIndexed(); geo.computeVertexNormals();
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false, emissive: 0xffffff, emissiveIntensity: 0, color: [0x5b6f96, 0x6f84ab, 0x7f93b8][n] }); g.mats.push(m); const me = new THREE.Mesh(geo, m); me.position.y = -60; g.add(me);
  });
  return g;
}

function conifer() {
  const P = [], C = []; let s = 5; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  const tri = (a, b, c, ca, cb, cc) => { P.push(...a, ...b, ...c); C.push(...ca, ...cb, ...cc); };
  const dark = [0.035, 0.07, 0.06], green = [0.07, 0.13, 0.1], snow = [0.8, 0.86, 0.94], N = 9;
  for (let t = 0; t < 8; t++) {
    const y = 0.1 + t * 0.115, r = 0.2 * Math.pow(1 - t / 8.6, 0.9) + 0.015, top = [0, y + 0.19, 0];
    for (let i = 0; i < N; i++) {
      const a0 = (i / N + t * 0.13) * 6.283, a1 = ((i + 1) / N + t * 0.13) * 6.283, am = (a0 + a1) / 2, q = 0.82 + rnd() * 0.36, tip = [Math.cos(am) * r * q, y - 0.035 * q, Math.sin(am) * r * q];
      const p0 = [Math.cos(a0) * r * 0.5, y + 0.045, Math.sin(a0) * r * 0.5], p1 = [Math.cos(a1) * r * 0.5, y + 0.045, Math.sin(a1) * r * 0.5], sn = rnd() < 0.72 ? snow : green;
      tri(top, p1, p0, green, green, green); tri(p0, p1, tip, sn, sn, green); tri(p1, p0, [tip[0] * 0.5, y - 0.03, tip[2] * 0.5], dark, dark, dark);
    }
  }
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283, b = (i + 1) / 5 * 6.283, k = 0.018, br = [0.09, 0.065, 0.05]; tri([Math.cos(a) * k, 0, Math.sin(a) * k], [Math.cos(a) * k, 0.2, Math.sin(a) * k], [Math.cos(b) * k, 0, Math.sin(b) * k], br, br, br); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); return g;
}

export function trees(L, count = 1500) {
  const tm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  tm.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    transformed *= smoothstep(4.5, 7., distance(cameraPosition.xz, (modelMatrix * instanceMatrix[3]).xz));`); };   // keep trees out of the lens
  const m = new THREE.InstancedMesh(conifer(), tm, count), o = new THREE.Object3D(), c = new THREE.Color();
  let s = 77 + L.seed, n = 0; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let q = 0; q < count * 6 && n < count; q++) {
    const z = -70 + rnd() * 390, side = rnd() < 0.5 ? -1 : 1, d = L.half + 6.5 + Math.pow(rnd(), 1.7) * 120, x = L.centre(z) + side * d;
    if (fbm(x / 17 + 9, z / 17) < 0.42 && d > L.half + 10) continue; if (Math.abs(x - L.centre(z) - L.half - 8) < 2.4) continue;   // lift line
    const h = 6 + rnd() * 11 * Math.min(1, 0.55 + d / 70); o.position.set(x, L.ground(x, z) + 0.5, z); o.rotation.set((rnd() - 0.5) * 0.06, rnd() * 6.28, (rnd() - 0.5) * 0.06); o.scale.set(h * (0.85 + rnd() * 0.35), h, h * (0.85 + rnd() * 0.35)); o.updateMatrix();
    m.setMatrixAt(n, o.matrix); m.setColorAt(n++, c.setScalar(0.75 + rnd() * 0.5));
  }
  m.count = n; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; return m;
}

export function lift(L) {
  const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: 0x5a6570, roughness: 0.55, metalness: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: 0x1d242b, roughness: 0.7 }), X = z => L.centre(z) + L.half + 8;
  const pts = []; for (let z = -10; z <= 262; z += 34) { const x = X(z), y = L.ground(x, z); pts.push(new THREE.Vector3(x, y + 11, z));
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, 12, 10), steel); t.position.set(x, y + 5.2, z); const a = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.26, 0.3), steel); a.position.set(x, y + 11, z); t.castShadow = a.castShadow = true; g.add(t, a);
    for (const s of [-2.1, 2.1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 2.2), dark); w.position.set(x + s, y + 11.1, z); g.add(w); } }
  const seats = []; for (const s of [-2.1, 2.1]) { const c = new THREE.CatmullRomCurve3(pts.flatMap((p, i) => { const q = p.clone(); q.x += s; q.y += 0.3; if (!pts[i + 1]) return [q]; const m = q.clone().lerp(pts[i + 1].clone().add(new THREE.Vector3(s, 0.3, 0)), 0.5); m.y -= 1; return [q, m]; }));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 160, 0.03, 4), dark)); for (let i = 1; i < 19; i++) seats.push(c.getPoint(i / 19)); }
  const chair = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.09, 0.5), dark, seats.length), back = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.5, 0.06), dark, seats.length), arm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 5), steel, seats.length), M = new THREE.Matrix4();
  seats.forEach((p, i) => { chair.setMatrixAt(i, M.makeTranslation(p.x, p.y - 2.2, p.z)); back.setMatrixAt(i, M.makeTranslation(p.x, p.y - 1.9, p.z - 0.25)); arm.setMatrixAt(i, M.makeTranslation(p.x, p.y - 1.1, p.z)); });
  g.add(chair, back, arm);
  // Base lodge with lit windows
  const lx = L.centre(250) - 20, lz = 268, ly = L.ground(lx, lz) + 0.8, wood = new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 0.9 }), roof = new THREE.MeshStandardMaterial({ color: 0xdfe8f2, roughness: 0.9 }), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.9, 0.8) });
  const body = new THREE.Mesh(new THREE.BoxGeometry(22, 6, 10), wood); body.position.set(lx, ly + 2.6, lz); g.add(body);
  const rs = new THREE.Shape([new THREE.Vector2(-7, 0), new THREE.Vector2(0, 5.4), new THREE.Vector2(7, 0), new THREE.Vector2(6.3, 0), new THREE.Vector2(0, 4.8), new THREE.Vector2(-6.3, 0)]), rf = new THREE.Mesh(new THREE.ExtrudeGeometry(rs, { depth: 24, bevelEnabled: false }), roof); rf.rotation.y = Math.PI / 2; rf.position.set(lx - 12, ly + 5.2, lz); g.add(rf);
  for (let i = 0; i < 7; i++) for (const y of [1.6, 4]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.2), glow); w.position.set(lx - 9 + i * 3, ly + y, lz - 5.03); w.rotation.y = Math.PI; g.add(w); }
  g.glow = glow; return g;
}

// Red and orange edge markers so you can see where the run is in the dark.
export function poles(L) {
  const g = new THREE.CylinderGeometry(0.035, 0.035, 1.7, 6), n = [], M = new THREE.Matrix4(); for (let z = 14; z < 230; z += 14) for (const s of [-1, 1]) { const x = L.centre(z) + s * (L.half + 1.9); n.push([x, L.ground(x, z) + 1.6, z]); }
  const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xff5a1f, emissive: 0xff4a10, emissiveIntensity: 0.25 }), n.length); n.forEach((p, i) => m.setMatrixAt(i, M.makeTranslation(...p))); return m;
}

// The jump design, drawn as grid lines: blue where snow is missing, orange where there's too much.
export class Ghost {
  constructor(L, f) {
    this.f = f; this.L = L; const P = [], s = 0.5, W = JUMP.half + 1.2, xs = [], zs = [];
    for (let x = -W; x <= W + 0.01; x += s) xs.push(x); for (let z = JUMP.z0 - 1; z <= JUMP.lip + 0.01; z += s) zs.push(z);
    const p = (x, z) => P.push(x, targetHeight(L, x, z) + 0.05, z);
    for (let i = 0; i < xs.length; i++) for (let j = 0; j < zs.length; j++) { if (i + 1 < xs.length) { p(xs[i], zs[j]); p(xs[i + 1], zs[j]); } if (j + 1 < zs.length) { p(xs[i], zs[j]); p(xs[i], zs[j + 1]); } }
    this.P = P; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 4), 4));
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, fog: false })); this.mesh.renderOrder = 5; this.mesh.frustumCulled = false; this.update();
  }
  update() {
    const c = this.mesh.geometry.attributes.color, P = this.P;
    for (let i = 0; i < P.length / 3; i++) {
      const e = this.f.surface(P[i * 3], P[i * 3 + 2]) - P[i * 3 + 1] + 0.05, a = Math.min(1, Math.abs(e) / 0.5);
      if (Math.abs(e) < 0.17) c.setXYZW(i, 0.4, 1.5, 0.7, 0.22); else if (e < 0) c.setXYZW(i, 0.25, 0.75, 2, 0.35 + a * 0.5); else c.setXYZW(i, 2, 0.6, 0.15, 0.35 + a * 0.5);
    }
    c.needsUpdate = true;
  }
}

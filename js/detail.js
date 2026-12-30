// The grain of snow: one tiling texture of crystals and clods, made once at start-up,
// that every snowy thing in the game samples at several sizes.
import * as THREE from 'three';

let shared = null;
export function detailTexture(renderer) {
  if (shared) return shared;
  const N = 512, H = new Float32Array(N * N), D = new Uint8Array(N * N * 4); let s = 9; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  const waves = (cells, amp) => {               // smooth noise that wraps at the edges
    const g = Float32Array.from({ length: cells * cells }, rnd), q = N / cells;
    for (let y = 0, k = 0; y < N; y++) for (let x = 0; x < N; x++, k++) {
      const a = x / q, b = y / q, i = a | 0, j = b | 0, f = a - i, h = b - j, u = f * f * (3 - 2 * f), v = h * h * (3 - 2 * h), I = (i + 1) % cells, J = (j + 1) % cells;
      H[k] += amp * ((g[j * cells + i] * (1 - u) + g[j * cells + I] * u) * (1 - v) + (g[J * cells + i] * (1 - u) + g[J * cells + I] * u) * v);
    }
  };
  waves(5, 9); waves(11, 6); waves(27, 3.2); waves(64, 2); waves(128, 1.3);
  const grains = new Float32Array(N * N);
  const lumps = (count, r0, r1, amp) => {       // half-buried crumbs
    for (let n = 0; n < count; n++) {
      const r = r0 + (r1 - r0) * rnd() ** 3, cx = rnd() * N, cy = rnd() * N, sx = 0.7 + rnd() * 0.6, R = Math.ceil(r * 1.4);
      for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const d = (x * x * sx + y * y / sx) / (r * r); if (d >= 1) continue; const k = (((cy + y) | 0) + N) % N * N + (((cx + x) | 0) + N) % N; grains[k] = Math.max(grains[k], Math.sqrt(1 - d) * r * amp); }
    }
  };
  lumps(5000, 1.4, 3.6, 0.55); lumps(160, 4, 11, 0.4);
  let hi = -1e9, lo = 1e9; for (let k = 0; k < N * N; k++) { H[k] += grains[k]; hi = Math.max(hi, H[k]); lo = Math.min(lo, H[k]); }
  for (let y = 0, k = 0; y < N; y++) for (let x = 0; x < N; x++, k++) {
    const gx = H[y * N + (x + 1) % N] - H[y * N + (x + N - 1) % N], gy = H[(y + 1) % N * N + x] - H[(y + N - 1) % N * N + x], c = v => Math.max(0, Math.min(255, 127.5 + v * 42));
    D[k * 4] = c(gx); D[k * 4 + 1] = c(gy); D[k * 4 + 2] = (H[k] - lo) / (hi - lo) * 255; D[k * 4 + 3] = rnd() * 255;
  }
  const t = shared = new THREE.DataTexture(D, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
  return t;
}

export const GRAIN = /* glsl */`
uniform sampler2D uDetail;
vec3 grain(vec2 p, float size, float a){                // slope in x and z, then height
  float c=cos(a), s=sin(a); vec3 t=texture2D(uDetail, mat2(c,s,-s,c)*p/size).rgb*2.-1.; t+=.004;
  return vec3(c*t.x+s*t.y, -s*t.x+c*t.y, t.z); }
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
// Glints: each crystal is a tiny mirror with its own tilt. It flashes only when it lines up
// between the light and your eye. Crystals grow with distance so far snow still sparkles.
float glints(vec2 p, vec3 n, vec3 h, float px){
  float lv=log2(max(px*5.,.008)), k=floor(lv), sum=0.;
  for(int i=0;i<2;i++){ float cell=exp2(k+float(i)); vec2 g=p/cell, id=floor(g); float r=h21(id+k*3.1+float(i)*3.1), r2=h21(id+19.7), r3=h21(id+51.3);
    vec3 m=normalize(n+vec3(r-.5,0.,r2-.5)*1.5); float d=length(fract(g)-.25-.5*vec2(r2,r3));
    sum+=pow(max(dot(m,h),0.),900.)*smoothstep(.34,.05,d)*(i==0?1.-fract(lv):fract(lv)); }
  return sum; }
`;

// The same grain for snow that isn't on the grid: far slopes, the pile on the blade, clods.
export function grainy(material, detail, { size = 1.6, amount = 1, roll = null } = {}) {
  material.onBeforeCompile = s => {
    s.uniforms.uDetail = { value: detail }; s.uniforms.uRoll = roll || { value: 0 };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO, vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position; vON=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO, vON; uniform float uRoll; uniform mat4 modelMatrix;\n${GRAIN}\nvec3 gT;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        { vec3 w=abs(normalize(vON)); w*=w; w/=w.x+w.y+w.z; vec3 o=vO; o.yz+=vec2(uRoll,-uRoll);
          vec3 a=grain(o.xz,${size.toFixed(2)},0.)+grain(o.xz,${(size * 4.3).toFixed(2)},.7), b=grain(o.xy,${size.toFixed(2)},0.)+grain(o.xy,${(size * 4.3).toFixed(2)},.7), c=grain(o.zy,${size.toFixed(2)},0.);
          gT=vec3(a.x*w.y+b.x*w.z, b.y*w.z+c.y*w.x, a.y*w.y+c.x*w.x)*${amount.toFixed(2)};
          gT*=1.-smoothstep(.012,.05,length(fwidth(vO))/${size.toFixed(2)});
          normal=normalize(normal-normalize(normalMatrix*vec3(1.,0.,0.))*gT.x-normalize(normalMatrix*vec3(0.,1.,0.))*gT.y-normalize(normalMatrix*vec3(0.,0.,1.))*gT.z);
          diffuseColor.rgb*=.93+.1*(a.z*w.y+b.z*w.z)*(1.-smoothstep(.012,.05,length(fwidth(vO))/${size.toFixed(2)})); }`).replace('uniform mat4 modelMatrix;', 'uniform mat3 normalMatrix;');
  };
  material.customProgramCacheKey = () => 'grainy' + size + amount; return material;
}

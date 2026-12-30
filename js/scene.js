// Everything you see that isn't the cat: snow surface, far terrain, sky, trees, lift.
import * as THREE from 'three';
import { fbm, noise, targetHeight, JUMP } from './levels.js';
import { detailTexture, grainy, GRAIN } from './detail.js';
import { layered } from './layers.js';

const FIELD = /* glsl */`
uniform sampler2D uSnow, uGround; uniform vec2 uOrg, uGrid; uniform float uCell, uDay, uTime;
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
    uCell: { value: field.c }, uDay: { value: 0 }, uTime: { value: 0 }, uDetail: { value: detailTexture(renderer) },
    uLampF: { value: new THREE.Vector3() }, uLampR: { value: new THREE.Vector3() }, uKey: { value: new THREE.Vector3(0, 1, 0) } };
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

// Bumps in the snow throw their own shadows: from each point, walk towards the light and
// see whether the snow rises above the ray. Done for the lamps in front, behind, and the moon.
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin
  .replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', 'getSpotLightInfo( spotLight, geometryPosition, directLight ); directLight.color *= UNROLLED_LOOP_INDEX < 3 ? shF : shR;')
  .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= shK;');

export function snowMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      ${FIELD}
      attribute vec2 aOff; attribute float aSkirt; varying vec3 vP; varying vec2 vG;
      float gAt(ivec2 i){ return texelFetch(uGround, clamp(i, ivec2(0), ivec2(uGrid)-1), 0).r; }
      float gnd(vec2 p){ vec2 q=(p-uOrg)/uCell-.5; vec2 f=fract(q); ivec2 i=ivec2(floor(q)); return mix(mix(gAt(i),gAt(i+ivec2(1,0)),f.x),mix(gAt(i+ivec2(0,1)),gAt(i+ivec2(1,1)),f.x),f.y); }`)
      .replace('#include <beginnormal_vertex>', `vec2 p0 = position.xz + aOff, uvS=(p0-uOrg)/(uGrid*uCell);
        vG = vec2(gnd(p0+vec2(.4,0.))-gnd(p0-vec2(.4,0.)), gnd(p0+vec2(0.,.4))-gnd(p0-vec2(0.,.4)))/.8;
        vec3 objectNormal = normalize(vec3(-vG.x,1.,-vG.y));`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(p0.x, gnd(p0)+textureLod(uSnow,uvS,0.).r-aSkirt*.7, p0.y); vP=transformed;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      ${FIELD} ${GRAIN}
      uniform vec3 uLampF, uLampR, uKey;
      varying vec3 vP; varying vec2 vG; vec4 S; float gGlint, gHollow, gPx, shF, shR, shK; vec3 gN;
      float snowAt(vec2 p){ return textureLod(uSnow,(p-uOrg)/(uGrid*uCell),0.).r; }
      float march(vec3 to, float reach, float soft){
        float l=max(length(to.xz),.001), rise=to.y/l; vec2 d=to.xz/l; float across=dot(vG,d), hide=0.;
        for(int i=1;i<=10;i++){ float t=reach*pow(float(i)*.1,1.7); hide=max(hide,(snowAt(vP.xz+d*t)+(across-rise)*t-S.r-.006)/(t*soft+.022)); }
        return 1.-smoothstep(0.,1.,hide); }`)
      .replace('#include <color_fragment>', `
        vec2 q=vP.xz, uvS=(q-uOrg)/(uGrid*uCell), e=1./uGrid; S=texture2D(uSnow,uvS);
        float dir=texelFetch(uSnow,ivec2((q-uOrg)/uCell),0).b;
        float sl=texture2D(uSnow,uvS-vec2(e.x,0.)).r, sr=texture2D(uSnow,uvS+vec2(e.x,0.)).r, sd=texture2D(uSnow,uvS-vec2(0.,e.y)).r, su=texture2D(uSnow,uvS+vec2(0.,e.y)).r;
        vec2 gr=vG+vec2(sr-sl,su-sd)/(2.*uCell);
        float r4=.45, around=(snowAt(q+vec2(r4,0.))+snowAt(q-vec2(r4,0.))+snowAt(q+vec2(0.,r4))+snowAt(q-vec2(0.,r4)))*.25;
        gHollow=clamp((around-S.r)*5.,0.,1.);                      // how far down in a dip this point sits
        vec2 F=vec2(sin(dir),cos(dir)), Rt=vec2(-F.y,F.x);
        gPx=length(fwidth(q)); float cord=smoothstep(.15,.6,S.g), trk=smoothstep(.15,.7,-S.g), rough=(1.-cord)*(1.-trk), steep=smoothstep(.5,1.25,length(gr));
        vec3 g1=grain(q,1.1,0.), g2=grain(q,3.7,.9), g3=grain(q,15.,2.1);
        // Layers in the snow: loose powder lies in the hollows of a packed base, wind scours that base to a glaze,
        // and wherever something has cut a steep face you can see the old storms stacked up inside.
        float soft=smoothstep(-.1,.16,(S.a-.32)*1.5-g2.z*.42-g3.z*.35), cut=rough*(1.-soft), glaze=cut*smoothstep(.12,.34,g3.z+g2.z*.35)*smoothstep(.45,.1,S.a), lip=soft*(1.-soft)*4.*rough;
        float bed=grain(vec2((q.x+q.y)*.05+g3.z*.1,S.r*1.35+g2.z*.05),.9,0.).z, seam=smoothstep(.12,.3,bed)*steep*(1.-cord);
        gr+=vec2(g2.x,g2.y)*lip*.35;
        gr+=g1.xy*(.24*cut+.1*cord+.16*trk+.07*soft)+g2.xy*(.42*cut+.05*cord+.14*trk+.1*soft)+g3.xy*(.24*cut+.03+.16*soft);
        // Corduroy: rounded ridges with a narrow groove between them, slightly crumbled
        float a1=dot(q,Rt)/.13+g2.z*.1, c1=fract(a1), w1=clamp(gPx/.13*1.3,0.,1.), f1=1.-smoothstep(.35,.95,w1), edge=smoothstep(0.,.14+w1*.2,min(c1,1.-c1));
        gr+=Rt*cos(c1*3.1416)*edge*1.15*cord*f1*(.85+g1.z*.5);
        float groove=(1.-smoothstep(0.,.26+w1*.2,min(c1,1.-c1)))*cord*f1;
        // Track prints: a deep slot from each grouser bar
        float a2=fract(dot(q,F)/.34+g2.z*.05), f2=1.-smoothstep(.04,.2,gPx), slot=smoothstep(0.,.13,a2)*(1.-smoothstep(.26,.42,a2));
        gr+=F*(smoothstep(.0,.07,a2)*(1.-smoothstep(.09,.16,a2))-smoothstep(.24,.32,a2)*(1.-smoothstep(.34,.44,a2)))*-1.25*trk*f2;
        gN=normalize(vec3(-gr.x,1.,-gr.y));
        float ice=max(smoothstep(.1,.7,-S.a)*rough,glaze*.5);
        vec3 col=mix(vec3(.86,.9,.945),vec3(.945,.96,.98),clamp(S.a*2.,0.,1.));
        col=mix(col,vec3(.52,.68,.8)*(.9+.2*g2.z),ice*.8);
        col*=mix(vec3(1.),vec3(.72,.8,.9),seam*.75); col*=1.+steep*bed*.2; col*=1.-lip*.05; col=mix(col,vec3(.955,.965,.985),soft*rough*.5);
        col*=1.+(g1.z*.1*(cut+.4*trk)+g2.z*.1*cut)*(1.-smoothstep(.05,.3,gPx));   // crumbs catch light, gaps don't
        col*=mix(vec3(1.),vec3(.6,.72,.86),clamp(gHollow*.75+groove*.8+slot*trk*f2*.4,0.,1.));
        col*=1.-trk*.07; col*=1.+cord*.055*sign(F.y);
        float bare=1.-smoothstep(.03,.17,S.r+g2.z*.05+g1.z*.03); vec3 dirt=mix(vec3(.13,.1,.07),vec3(.32,.28,.22),clamp(.5+g1.z+g2.z*.5,0.,1.)); col=mix(col,dirt,bare);
        diffuseColor.rgb*=col; gGlint=(1.-bare)*(1.-ice*.7)*(.55+.45*soft+.2*cord);
        shF=march(uLampF-vP,2.6,.1); shR=march(uLampR-vP,2.,.12); shK=march(uKey,2.6,.14);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=mix(roughness,.24,ice);`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal=normalize((viewMatrix*vec4(gN,0.)).xyz);`)
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec3 V=normalize(cameraPosition-vP), dd=reflectedLight.directDiffuse; float lum=dot(dd,vec3(.33));
          // Light soaks into snow and comes back out bluer, so half-lit slopes and hollows glow
          reflectedLight.directDiffuse=dd*mix(vec3(.8,.93,1.1),vec3(1.),smoothstep(.0,.35,lum));
          reflectedLight.indirectDiffuse*=(1.-gHollow*.45)*mix(vec3(1.),vec3(.85,.96,1.1),gHollow);
          float gl=glints(q,gN,normalize(V+normalize(uLampF-vP)),gPx)+glints(q+3.7,gN,normalize(V+normalize(uKey)),gPx)*(.35+uDay*.65);
          reflectedLight.directSpecular+=dd*gl*gGlint*(9.+uDay*6.); }`);
  };
  m.customProgramCacheKey = () => 'snow2';
  return m;
}

// The snow surface is drawn in 10 m tiles: fine near the camera, coarse far away.
export class SnowMesh {
  constructor(field, material) {
    this.f = field; this.T = 10; this.group = new THREE.Group(); this.lod = [0.125, 0.25, 0.625, 2].map((s, i) => this.tile(s, material, i));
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
      const l = d < 12 * k ? 0 : d < 34 * k ? 1 : d < 90 * k ? 2 : 3; const o = this.lod[l].off; o.array[n[l] * 2] = x; o.array[n[l] * 2 + 1] = z; n[l]++;
    }
    this.lod.forEach((q, i) => { q.g.instanceCount = n[i]; q.off.needsUpdate = true; });
  }
}

export function farTerrain(L, f, detail) {
  const xs = [], zs = []; for (let x = -420; x <= 420; x += Math.abs(x) < 60 ? 4 : 12) xs.push(x); for (let z = -330; z <= 640; z += z > -40 && z < 280 ? 5 : 15) zs.push(z);
  const P = [], C = [], I = [];
  for (const z of zs) for (const x of xs) {
    const inF = x > f.ox - 1 && x < f.ox + f.W + 1 && z > -1 && z < f.L + 1, deep = x > f.ox + 4 && x < f.ox + f.W - 4 && z > 5 && z < f.L - 5;
    P.push(x, L.ground(x, z) + (deep ? -5 : inF ? 0.8 : 0.95), z); const c = 0.86 + 0.1 * fbm(x / 9, z / 9); C.push(c * 0.95, c * 0.985, c * 1.03);
  }
  const w = xs.length; for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i; I.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals();
  const m = new THREE.Mesh(g, grainy(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), detail, { size: 6, amount: 0.3 })); m.receiveShadow = true; return m;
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

// Distant ridgelines. Spurs run down from each summit, and the surface is built in layers:
// banded rock, snow wherever it is flat enough to stay, dark forest below the treeline, then haze.
export function ranges(seed, detail) {
  const g = new THREE.Group(); g.mats = [];
  [[760, 175, 0], [640, 105, 1], [540, 50, 2]].forEach(([r, h, n]) => {
    const P = [], T = [], I = [], N = 420, R = 14;
    for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI * 2, q = 40 + seed * 9 + n * 31, cx = Math.cos(a) * 3.4 + q, cy = Math.sin(a) * 3.4 + q, spur = 1 - Math.abs(noise(cx * 5.3, cy * 5.3) * 2 - 1), fine = 1 - Math.abs(noise(cx * 13, cy * 13) * 2 - 1);
      const top = h * (0.35 + 1.05 * Math.pow(fbm(cx * 1.6, cy * 1.6), 1.25) + 0.16 * spur + 0.07 * fine);
      for (let k = 0; k <= R; k++) { const t = k / R, out = (1 - t), bulge = (spur * 62 + fine * 24 * (0.4 + t)) * Math.sin(Math.min(1, out * 1.6) * Math.PI / 2) + (noise(cx * 9 + k * 0.7, cy * 9) - 0.5) * 16 * out, d = r - out * 95 - bulge; P.push(Math.cos(a) * d, -190 + (top + 190) * (0.35 + 0.65 * Math.pow(t, 0.92)), Math.sin(a) * d); T.push(t, a * r); }
    }
    const w = R + 1; for (let i = 0; i < N; i++) for (let k = 0; k < R; k++) { const a = i * w + k; I.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('aT', new THREE.Float32BufferAttribute(T, 2)); geo.setIndex(I); geo.computeVertexNormals();
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, fog: false, emissive: 0xffffff, emissiveIntensity: 0 }); g.mats.push(m);
    m.onBeforeCompile = s => { s.uniforms.uDetail = { value: detail }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aT; varying vec2 vT; varying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvT=aT; vO=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vT; varying vec3 vO;\n${GRAIN}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 q=vec2(vT.y,vO.y*1.15); vec3 a=grain(q*vec2(1.,.42),150.,.1), b=grain(q*vec2(1.,.3),46.,-.12), c=grain(q*vec2(1.,.55),15.,.2), d=grain(q,5.5,1.); vec3 wN=inverseTransformDirection(normal,viewMatrix);
          float slope=1.-clamp(abs(wN.y)*1.25,0.,1.), hold=.42-slope*.62+a.z*.6+b.z*.8+c.z*.55+d.z*.3+(vT.x-.6)*.45, snow=smoothstep(-.2,.2,hold);
          float band=grain(vec2(vT.y*.12,vO.y+a.z*14.),46.,0.).z; vec3 rock=mix(vec3(.34,.35,.41),vec3(.62,.59,.62),clamp(.5+band*1.1+c.z*.5+d.z*.4,0.,1.));
          float wood=smoothstep(.12,-.1,vT.x-.52+a.z*.22+b.z*.18)*smoothstep(-.3,.0,c.z+.12); vec3 lay=mix(rock,vec3(1.08,1.1,1.14)*(1.+c.z*.1),snow); lay=mix(lay,vec3(.13,.17,.19)*(1.+c.z*1.4)+snow*.16,wood*.85);
          vec2 g2=a.xy*.5+b.xy*.55*(1.-snow*.5)+c.xy*.5*(1.-snow*.6); vec3 t=normalize(cross(vec3(0.,1.,0.),wN)); wN=normalize(wN-t*g2.x+vec3(0.,-1.,0.)*g2.y*.8); normal=normalize((viewMatrix*vec4(wN,0.)).xyz);
          diffuseColor.rgb*=lay*1.15; totalEmissiveRadiance*=mix(vec3(1.),lay*1.1,.55); }`); };
    m.customProgramCacheKey = () => 'range'; const me = new THREE.Mesh(geo, m); me.position.y = -60; g.add(me);
  });
  return g;
}

// One spruce branch, painted once: twigs, thousands of needles, and separately where snow sits on it.
let branch = null;
function branchTexture() {
  if (branch) return branch; const S = 512, c = document.createElement('canvas'), d = document.createElement('canvas'); c.width = d.width = c.height = d.height = S; const x = c.getContext('2d'), y = d.getContext('2d'); let s = 5; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  y.fillStyle = '#000'; y.fillRect(0, 0, S, S); x.lineCap = y.lineCap = 'round'; const twigs = [];
  const line = (a, b, p, q, w, k) => { x.strokeStyle = k; x.lineWidth = w; x.beginPath(); x.moveTo(a, b); x.lineTo(p, q); x.stroke(); };
  const twig = (a, b, ang, len, dens) => { const e = [a + Math.sin(ang) * len, b - Math.cos(ang) * len]; twigs.push([a, b, ...e]); for (let t = 0; t < 1; t += dens / len) { const px = a + (e[0] - a) * t, py = b + (e[1] - b) * t, l = 26 * (1 - t * 0.55) * (0.75 + rnd() * 0.4); for (const q of [-1, 1]) { const an = ang + q * (0.62 + rnd() * 0.35), g = 0.55 + rnd() * 0.75; line(px, py, px + Math.sin(an) * l, py - Math.cos(an) * l, 2.6, `rgb(${34 * g | 0},${62 * g | 0},${44 * g | 0})`); } } line(a, b, ...e, 4, '#4a3728'); };
  for (let i = 0; i < 11; i++) { const t = i / 11, py = S * (0.97 - t * 0.8), l = S * 0.44 * Math.pow(1 - t, 0.75) * (0.45 + Math.min(1, t * 5) * 0.55) + 14; for (const q of [-1, 1]) twig(S / 2, py - rnd() * 14, q * (0.95 - t * 0.35 + rnd() * 0.12), l, 3.2); } twig(S / 2, S, 0, S * 0.94, 3.2); line(S / 2, S, S / 2, S * 0.3, 9, '#4a3728');
  for (const [a, b, p, q] of twigs) { const L = Math.hypot(p - a, q - b); for (let t = 0.05; t < 1; t += 9 / L) { const r = (22 - t * 9) * (0.55 + rnd() * 0.7), X = a + (p - a) * t + (rnd() - 0.5) * 9, Y = b + (q - b) * t + (rnd() - 0.5) * 9, g = y.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); y.fillStyle = g; y.fillRect(X - r, Y - r, r * 2, r * 2); } }
  // Pack both into one texture: green detail in red, wood in green, snow height in blue, cut-out in alpha
  const A = x.getImageData(0, 0, S, S), B = y.getImageData(0, 0, S, S), D = new Uint8Array(S * S * 4); for (let i = 0; i < S * S; i++) { const k = i * 4, j = ((S - 1 - (i / S | 0)) * S + i % S) * 4, al = A.data[k + 3], sn = B.data[k]; D[j] = al ? A.data[k + 1] * 2.2 : 90; D[j + 1] = al && A.data[k] > A.data[k + 1] ? 255 : 0; D[j + 2] = sn; D[j + 3] = Math.max(al, sn > 150 ? 255 : 0); }
  const t = branch = new THREE.DataTexture(D, S, S, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// A tree is a trunk plus rings of drooping branch cards. `rings` and `bend` set how much geometry it costs.
function conifer(rings, bend, seed) {
  const P = [], Q = [], U = [], K = [], I = []; let s = seed; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, v = (p, n, u, k) => { P.push(...p); Q.push(...n); U.push(...u); K.push(k); return P.length / 3 - 1; };
  const sides = bend > 1 ? 9 : 5; for (let i = 0; i <= 5; i++) for (let j = 0; j <= sides; j++) { const a = j / sides * 6.2832, y = -0.04 + i / 5 * 1.0, r = 0.021 * (1 - i / 5.4) * (i ? 1 : 1.5); v([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a), 0, Math.sin(a)], [j / sides * 2, y * 14], 1); if (i < 5 && j < sides) { const q = i * (sides + 1) + j; I.push(q, q + sides + 1, q + 1, q + 1, q + sides + 1, q + sides + 2); } }
  for (let t = 0; t < rings; t++) {
    const f = t / (rings - 1), y = 0.09 + 0.87 * Math.pow(f, 0.92), len = (0.215 * Math.pow(1 - f, 0.82) + 0.028) * (0.85 + rnd() * 0.25), num = Math.round(4.4 + (1 - f) * (rings > 20 ? 4.4 : rings > 12 ? 2.6 : 1.6)), droop = 0.72 - f * 0.8, off = rnd() * 6.28;
    for (let i = 0; i < num; i++) {
      const a = off + (i + (rnd() - 0.5) * 0.5) / num * 6.2832, l = len * (0.8 + rnd() * 0.4), wd = l * (rings > 20 ? 0.64 : rings > 12 ? 0.86 : 1.15), dx = Math.cos(a), dz = Math.sin(a), y0 = y + (rnd() - 0.5) * 0.02, id = [];
      for (let j = 0; j <= bend; j++) { const q = j / bend, out = l * q, yy = y0 - l * droop * (q * 1.25 - q * q * 0.55) , up = 0.75; for (const e of [-1, 0, 1]) { const px = dx * out - dz * e * wd, pz = dz * out + dx * e * wd, sag = Math.abs(e) * wd * 0.58 * (0.35 + q); id.push(v([px, yy - sag, pz], [dx * 0.55 - dz * e * 0.45, up, dz * 0.55 + dx * e * 0.45], [0.5 + e * 0.5, q], 0)); } }
      for (let j = 0; j < bend; j++) for (let e = 0; e < 2; e++) { const q = j * 3 + e; I.push(id[q], id[q + 1], id[q + 3], id[q + 1], id[q + 4], id[q + 3]); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('aBark', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I); return g;
}

export function trees(L, detail, count = 1500) {
  const wind = { value: new THREE.Vector4() }, map = branchTexture(), tm = new THREE.MeshStandardMaterial({ map, roughness: 0.9, side: THREE.DoubleSide, alphaTest: 0.42 }); tm.alphaToCoverage = true;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.4, side: THREE.DoubleSide }), bark = s => { s.vertexShader = 'attribute float aBark; varying float vBark;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBark=aBark;'); s.fragmentShader = 'varying float vBark;\n' + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nif(vBark>.5) diffuseColor.a=1.;'); };
  depth.onBeforeCompile = bark;
  tm.onBeforeCompile = s => { s.uniforms.uWind = wind; s.uniforms.uDetail = { value: detail }; s.vertexShader = ('uniform vec4 uWind; attribute float aBark; varying float vBark, vTree; varying vec3 vO;\n' + s.vertexShader).replace('#include <begin_vertex>', `#include <begin_vertex>
    vBark=aBark; vO=position; { vec3 b=(modelMatrix*instanceMatrix[3]).xyz; vTree=fract(b.x*.37+b.z*.73); float s=uWind.z*position.y*position.y*(.035+.03*sin(uWind.w*2.3+b.x*.3+b.z*.21)+.012*sin(uWind.w*7.+b.x)+.02*length(position.xz)*sin(uWind.w*11.+position.y*40.+b.z)); transformed+=inverse(mat3(instanceMatrix))*vec3(uWind.x,0.,uWind.y)*s*length(instanceMatrix[1].xyz); }
    transformed *= smoothstep(4.5, 7., distance(cameraPosition.xz, (modelMatrix * instanceMatrix[3]).xz));`);   // keep trees out of the lens
    s.fragmentShader = ('varying float vBark, vTree; varying vec3 vO;\n' + s.fragmentShader).replace('#include <common>', `#include <common>\n${GRAIN}`)
      // Layers: bark or needles, new growth at the tips, rime, then snow piled along the twigs
      .replace('#include <map_fragment>', `vec4 br=texture2D(map,vMapUv); float lod=max(0.,log2(max(length(dFdx(vMapUv)),length(dFdy(vMapUv)))*512.)), inner=clamp(length(vO.xz)*6.,0.,1.), top=float(gl_FrontFacing);
        vec3 n1=grain(vMapUv*vec2(1.,.8),.5,vTree*6.); vec3 leaf=mix(vec3(.012,.032,.022),mix(vec3(.05,.12,.068),vec3(.075,.125,.095),vTree),br.r)*(.55+.6*inner); leaf=mix(leaf,vec3(.09,.15,.075),smoothstep(.72,1.,vMapUv.y)*.5); leaf=mix(leaf,vec3(.085,.055,.038),br.g*.8);
        leaf=mix(leaf,vec3(.42,.5,.55),clamp(.1+n1.z*.35,0.,.3)*top); float pile=top*smoothstep(.27,.46,br.b+n1.z*.16+(vTree-.5)*.12-(1.-inner)*.12); leaf=mix(leaf,vec3(.84,.89,.96)*(.86+.3*br.b),pile);
        vec3 bk=mix(vec3(.05,.035,.027),vec3(.17,.125,.1),clamp(.5+grain(vMapUv*vec2(1.,.35),.55,0.).z*1.6,0.,1.)); bk=mix(bk,vec3(.8,.86,.93),smoothstep(.1,.3,grain(vMapUv,1.7,.4).z)*.7);
        diffuseColor.rgb*=mix(leaf,bk,step(.5,vBark)); diffuseColor.a=vBark>.5?1.:min(1.,br.a*(1.+lod*.34));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n normal=normalize(normal*(gl_FrontFacing?1.:-1.)); if(vBark<.5){ normal=normalize(normal+(viewMatrix*vec4(n1.x*.5,pile*.35,n1.y*.5,0.)).xyz); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n if(vBark<.5){ float ao=mix(.35,1.,inner)*(gl_FrontFacing?1.:.62); reflectedLight.indirectDiffuse*=ao; reflectedLight.directDiffuse*=mix(.55,1.,inner); }`); };
  tm.customProgramCacheKey = () => 'spruce'; depth.customProgramCacheKey = () => 'spruce-shadow';
  const near = new THREE.InstancedMesh(conifer(34, 3, 5), tm, 160), mid = new THREE.InstancedMesh(conifer(20, 1, 9), tm, 700), far = new THREE.InstancedMesh(conifer(12, 1, 3), tm, count), g = new THREE.Group(), o = new THREE.Object3D(), list = [];
  let s = 77 + L.seed; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let q = 0; q < count * 6 && list.length < count; q++) {
    const z = -70 + rnd() * 390, side = rnd() < 0.5 ? -1 : 1, d = L.half + 6.5 + Math.pow(rnd(), 1.7) * 120, x = L.centre(z) + side * d;
    if (fbm(x / 17 + 9, z / 17) < 0.42 && d > L.half + 10) continue; if (Math.abs(x - L.centre(z) - L.half - 8) < 2.4) continue;   // lift line
    const h = 6 + rnd() * 11 * Math.min(1, 0.55 + d / 70); o.position.set(x, L.ground(x, z) + 0.5, z); o.rotation.set((rnd() - 0.5) * 0.06, rnd() * 6.28, (rnd() - 0.5) * 0.06); o.scale.set(h * (0.85 + rnd() * 0.35), h, h * (0.85 + rnd() * 0.35)); o.updateMatrix(); list.push({ x, z, m: o.matrix.clone() });
  }
  for (const m of [near, mid, far]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.customDepthMaterial = depth; m.count = 0; g.add(m); }
  let lx = 1e9, lz = 1e9, reach = 0; g.wind = wind; g.reach = 36;
  g.update = cam => {                          // detailed trees close by, light ones beyond
    if (Math.hypot(cam.position.x - lx, cam.position.z - lz) < 2.5 && reach === g.reach) return; lx = cam.position.x; lz = cam.position.z; reach = g.reach; let a = 0, b = 0, c = 0;
    for (const t of list) { const d = Math.hypot(t.x - lx, t.z - lz); if (d < reach && a < 160) near.setMatrixAt(a++, t.m); else if (d < reach * 2.6 && b < 700) mid.setMatrixAt(b++, t.m); else far.setMatrixAt(c++, t.m); }
    near.count = a; mid.count = b; far.count = c; for (const m of [near, mid, far]) m.instanceMatrix.needsUpdate = true;
  };
  return g;
}

export function lift(L, detail) {
  const g = new THREE.Group(), steel = layered(new THREE.MeshStandardMaterial({ color: 0x7a858f, roughness: 0.5, metalness: 0.7 }), detail, 'metal'), dark = layered(new THREE.MeshStandardMaterial({ color: 0x1d242b, roughness: 0.7 }), detail, 'plastic'), X = z => L.centre(z) + L.half + 8;
  const pts = []; for (let z = -10; z <= 262; z += 34) { const x = X(z), y = L.ground(x, z); pts.push(new THREE.Vector3(x, y + 11, z));
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, 12, 10), steel); t.position.set(x, y + 5.2, z); const a = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.26, 0.3), steel); a.position.set(x, y + 11, z); t.castShadow = a.castShadow = true; g.add(t, a);
    for (const s of [-2.1, 2.1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 2.2), dark); w.position.set(x + s, y + 11.1, z); g.add(w); } }
  const seats = []; for (const s of [-2.1, 2.1]) { const c = new THREE.CatmullRomCurve3(pts.flatMap((p, i) => { const q = p.clone(); q.x += s; q.y += 0.3; if (!pts[i + 1]) return [q]; const m = q.clone().lerp(pts[i + 1].clone().add(new THREE.Vector3(s, 0.3, 0)), 0.5); m.y -= 1; return [q, m]; }));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 160, 0.03, 4), dark)); for (let i = 1; i < 19; i++) seats.push(c.getPoint(i / 19)); }
  const chair = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.09, 0.5), dark, seats.length), back = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.5, 0.06), dark, seats.length), arm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 5), steel, seats.length), M = new THREE.Matrix4();
  seats.forEach((p, i) => { chair.setMatrixAt(i, M.makeTranslation(p.x, p.y - 2.2, p.z)); back.setMatrixAt(i, M.makeTranslation(p.x, p.y - 1.9, p.z - 0.25)); arm.setMatrixAt(i, M.makeTranslation(p.x, p.y - 1.1, p.z)); });
  g.add(chair, back, arm);
  // Base lodge with lit windows
  const lx = L.centre(250) - 20, lz = 268, ly = L.ground(lx, lz) + 0.8, wood = layered(new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.9 }), detail, 'wood'), roof = layered(new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.8 }), detail, 'plastic', { snow: 1 }), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.9, 0.8) });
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

// The stranded patroller: a snowmobile nose-down in a drift, and someone waving a flare.
export function stranded(x, y, z, yaw) {
  const g = new THREE.Group(), m = (c, r = 0.6, e = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, ...e }), red = m(0xc4281a, 0.4), dark = m(0x15181b, 0.8), skin = m(0xe9b48c), snow = m(0xeaf0f6, 0.9);
  const add = (geo, mat, px, py, pz, rx = 0, ry = 0, rz = 0, p = g) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.rotation.set(rx, ry, rz); o.castShadow = true; p.add(o); return o; }, cap = (r, l) => new THREE.CapsuleGeometry(r, l, 5, 12);
  const sled = new THREE.Group(); sled.rotation.set(0.24, 0, 0.16); g.add(sled);
  add(cap(0.34, 0.9), red, 0, 0.62, 0.75, Math.PI / 2, 0, 0, sled).scale.set(1, 1, 0.75); add(cap(0.2, 0.95), dark, 0, 0.82, -0.35, Math.PI / 2, 0, 0, sled); add(new THREE.BoxGeometry(0.4, 0.34, 2), dark, 0, 0.3, -0.3, 0, 0, 0, sled); add(new THREE.BoxGeometry(0.62, 0.42, 0.03), m(0x9fc4dd, 0.1, { transparent: true, opacity: 0.45 }), 0, 1.12, 0.62, -0.6, 0, 0, sled); add(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), dark, 0, 1.12, 0.3, 0, 0, Math.PI / 2, sled);
  for (const s of [-0.45, 0.45]) add(new THREE.BoxGeometry(0.14, 0.04, 1.3), dark, s, 0.08, 1.1, 0, 0, 0, sled);
  add(new THREE.SphereGeometry(1, 20, 12), snow, 0.1, -0.05, 1.6, 0, 0, 0).scale.set(1.3, 0.62, 0.9); add(new THREE.SphereGeometry(1, 16, 10), snow, -0.5, -0.1, -0.9, 0, 0, 0).scale.set(0.9, 0.45, 1.1);
  const who = g.who = new THREE.Group(); who.position.set(1.5, 0, 0.2); g.add(who);
  for (const s of [-0.1, 0.1]) add(cap(0.085, 0.6), dark, s, 0.42, 0, 0, 0, 0, who); add(cap(0.17, 0.42), red, 0, 1.06, 0, 0, 0, 0, who); for (const [w, h, d, px, py] of [[0.05, 0.3, 0.02, 0, 1.12], [0.2, 0.06, 0.02, 0, 1.12]]) add(new THREE.BoxGeometry(w, h, d), m(0xffffff), px, py, 0.18, 0, 0, 0, who);
  add(new THREE.SphereGeometry(0.13, 18, 14), m(0xf2f4f6, 0.35), 0, 1.5, 0, 0, 0, 0, who); add(new THREE.SphereGeometry(0.1, 14, 10), skin, 0, 1.47, 0.06, 0, 0, 0, who); add(cap(0.06, 0.42), red, -0.22, 1.02, 0, 0, 0, -0.2, who);
  const arm = g.arm = new THREE.Group(); arm.position.set(0.2, 1.24, 0); who.add(arm); add(cap(0.06, 0.42), red, 0, 0.25, 0, 0, 0, 0, arm); add(new THREE.CylinderGeometry(0.018, 0.018, 0.26, 8), red, 0, 0.62, 0, 0, 0, 0, arm);
  g.flare = add(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 0.9, 0.3) }), 0, 0.77, 0, 0, 0, 0, arm); g.light = new THREE.PointLight(0xff2a12, 30, 24, 1.8); g.light.position.set(0, 0.85, 0); arm.add(g.light);
  g.position.set(x, y, z); g.rotation.y = yaw; return g;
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

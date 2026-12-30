// Layered materials. Real things are never one colour: paint has scratches, then grime,
// then frost, then settled snow on top. Each layer has its own colour, roughness and relief,
// and the snow layer grows on whatever faces the sky.
import * as THREE from 'three';
import { GRAIN } from './detail.js';

export const cover = { value: 0.35 };        // how much snow has settled on machines and buildings, 0 to 1
export const shiny = [];                     // materials that reflect the sky

const BASE = {
  paint: `float scr=smoothstep(.16,.42,grain(o2*vec2(.35,5.),1.7,.3).z)*smoothstep(.1,.4,n3.z+n2.z*.5);
    diffuseColor.rgb*=.9+.24*n3.z; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.4,.38),scr*.55); roughnessFactor=clamp(roughnessFactor+n2.z*.12+scr*.3,.08,1.); metalnessFactor=mix(metalnessFactor,.7,scr*.6); slope=g1*.02+g2*.015;`,
  metal: `float worn=smoothstep(-.1,.4,n2.z+n3.z), line=grain(o2*vec2(.2,7.),.9,0.).z; diffuseColor.rgb*=.68+.45*worn+.16*line; roughnessFactor=clamp(roughnessFactor+.22-.3*worn+line*.12,.12,1.); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.2,.1,.055),smoothstep(.22,.5,n1.z*.6-n3.z)*.5); slope=g1*.07;`,
  plastic: `diffuseColor.rgb*=.85+.35*n2.z+.1*n1.z; roughnessFactor=clamp(roughnessFactor+n1.z*.15,.2,1.); slope=g1*.14;`,
  wood: `float board=fract(vO.y/.28), k=h21(vec2(floor(vO.y/.28),3.)); float ring=grain(vec2(o2.x*.22,o2.y*3.)+k*7.,1.4,0.).z; diffuseColor.rgb*=(.65+.5*k)*(1.+ring*.5)*smoothstep(0.,.07,board); roughnessFactor=.85; slope=vec3(0.,(smoothstep(0.,.05,board)*(1.-smoothstep(.05,.14,board)))*-1.2,0.)+g1*.1;`,
  glass: `slope=vec3(0.);`,
};
// frame.value turns world positions into the machine's own space, so grime sits low on it wherever it goes.
export function layered(material, detail, kind, { frame = null, grime = 0, frost = 0.5, snow = 1 } = {}) {
  shiny.push(material);
  material.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uDetail: { value: detail }, uFrame: frame || { value: new THREE.Matrix4() }, uCover: cover, uGrime: { value: grime }, uFrost: { value: frost }, uSettle: { value: snow } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO, vON, vR; uniform mat4 uFrame;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vO=position; vON=normal; vec4 wp=vec4(position,1.);
      #ifdef USE_INSTANCING
        wp=instanceMatrix*wp;
      #endif
      vR=(uFrame*modelMatrix*wp).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO, vON, vR; uniform mat3 normalMatrix; uniform float uCover, uGrime, uFrost, uSettle;\n${GRAIN}
      vec3 tri3(vec3 o, vec3 w, float size, out vec3 g){ vec3 a=grain(o.xz,size,0.), b=grain(o.xy,size,.5), c=grain(o.zy,size,1.); g=vec3(a.x*w.y+b.x*w.z, b.y*w.z+c.y*w.x, a.y*w.y+c.x*w.x); return vec3(0.,0.,a.z*w.y+b.z*w.z+c.z*w.x); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 w=abs(normalize(vON)); w=w*w*w; w/=w.x+w.y+w.z; vec2 o2=w.x>.5?vO.zy:w.y>.5?vO.xz:vO.xy; vec3 g1,g2,g3, slope;
        vec3 n1=tri3(vO,w,.42,g1), n2=tri3(vR+3.,w,1.9,g2), n3=tri3(vR,w,6.5,g3); vec3 wN=inverseTransformDirection(normal,viewMatrix);
        ${BASE[kind]}
        float gr=uGrime*(1.-smoothstep(.5,2.1,vR.y+n3.z*.9))*smoothstep(-.35,.3,n2.z+n1.z*.6); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.095,.085,.075)*(1.+n1.z),gr*.8); roughnessFactor=mix(roughnessFactor,.9,gr); metalnessFactor*=1.-gr*.8;
        float fr=uFrost*smoothstep(-.05,.5,n1.z*.7+n2.z*.6+.22-abs(wN.y)*.2); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.7,.78,.88),fr*.32); roughnessFactor=mix(roughnessFactor,.62,fr*.7);
        ${kind === 'glass' ? 'diffuseColor.a=mix(diffuseColor.a,.8,clamp(fr*.5*smoothstep(2.75,2.05,vR.y)+smoothstep(2.12,2.02,vR.y+n2.z*.2)*.8,0.,1.)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.75,.82,.9),fr*smoothstep(2.75,2.05,vR.y));' : ''}
        float th=.93-uCover*.42, lay=(wN.y-th)*2.6+n2.z*.55+n1.z*.22, sn=uSettle*smoothstep(0.,.2,lay)*smoothstep(.1,.35,wN.y), lip=sn*(1.-sn)*4.;
        slope=mix(slope,g1*.16+g2*.14,sn); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.9,.96)*(1.+n1.z*.12-lip*.14),sn); roughnessFactor=mix(roughnessFactor,.82,sn); metalnessFactor*=1.-sn;
        normal=normalize(normal-normalize(normalMatrix*vec3(1.,0.,0.))*slope.x-normalize(normalMatrix*vec3(0.,1.,0.))*slope.y-normalize(normalMatrix*vec3(0.,0.,1.))*slope.z); }`);
  };
  material.customProgramCacheKey = () => 'layer-' + kind; return material;
}

// Outdoor clothing: shell or quilted down, colour blocks, seams, folds that gather at the
// joints, a fine weave, and powder that sticks to it the longer you ride.
export function cloth(detail, { a, b, c = b, quilt = 0, joint = 0.5, girth = 0.45, block = [-1, -1], stripe = 0, dust }) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0 });
  m.onBeforeCompile = s => {
    const col = v => ({ value: new THREE.Color(v) });
    Object.assign(s.uniforms, { uDetail: { value: detail }, cA: col(a), cB: col(b), cC: col(c), uQuilt: { value: quilt }, uJoint: { value: joint }, uGirth: { value: girth }, uBlock: { value: new THREE.Vector2(...block) }, uStripe: { value: stripe }, uDust: dust });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=uv;').replace('#include <uv_vertex>', '');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vC; uniform vec3 cA,cB,cC; uniform vec2 uBlock; uniform float uQuilt,uJoint,uGirth,uStripe,uDust;\n${GRAIN}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { float side=abs(fract(vC.x+.25)-.5)*2.; vec2 q=vec2(side*uGirth*.5,vC.y); vec3 f1=grain(q*vec2(1.,.6)+uGirth*3.,.62,.35), f2=grain(q,.2,1.1), fw=grain(q,.035,0.); float px=length(fwidth(q));
        float d=(vC.y-uJoint)/.1, gather=exp(-d*d), fold=sin(vC.y*95.+f1.z*7.+side*2.)*gather;
        float baf=fract(vC.y/.085), puff=pow(sin(baf*3.1416),.45);
        float fine=1.-smoothstep(.0015,.005,px);
        vec2 sl=f1.xy*.62+f2.xy*.3*(1.-uQuilt*.3)+fw.xy*.22*fine; sl.y+=cos(vC.y*95.+f1.z*7.+side*2.)*gather*.42*(1.-uQuilt*.6)+uQuilt*cos(baf*3.1416)*(.35+.65*pow(abs(2.*baf-1.),3.))*.95;
        float blk=smoothstep(-.0015,.0015,vC.y-uBlock.x)*(1.-smoothstep(-.0015,.0015,vC.y-uBlock.y)); vec3 base=mix(cA,cB,blk);
        base=mix(base,cC,uStripe*smoothstep(.1,.09,abs(side-.5)*1.));
        float seam=(1.-smoothstep(.002,.005,abs(vC.y-uBlock.x)))+(1.-smoothstep(.002,.005,abs(vC.y-uBlock.y)))+(1.-smoothstep(.004,.012,side))*.8; base*=1.-clamp(seam,0.,1.)*.45;
        base*=.84+.26*smoothstep(-.4,.35,f1.z)+.1*fold+.12*fw.z; base*=mix(1.,.72+.32*puff,uQuilt);
        vec3 p1=dFdx(-vViewPosition), p2=dFdy(-vViewPosition); vec2 u1=dFdx(q), u2=dFdy(q); vec3 tu=p1*u2.y-p2*u1.y, tv=p2*u1.x-p1*u2.x; float dt=u1.x*u2.y-u1.y*u2.x; tu*=sign(dt); tv*=sign(dt);
        tu/=max(length(tu),1e-7); tv/=max(length(tv),1e-7); normal=normalize(normal-tu*sl.x-tv*sl.y); vec3 wN=inverseTransformDirection(normal,viewMatrix);
        float sn=smoothstep(.42,.72,uDust*(.5+.5*smoothstep(-.2,.9,wN.y))+f2.z*.45+f1.z*.4+fw.z*.2); base=mix(base,vec3(.86,.9,.95),sn*.92);
        diffuseColor.rgb*=base; roughnessFactor=mix(.72+f2.z*.15,.85,sn); }`)
      .replace('#include <opaque_fragment>', `{ float rim=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),3.); outgoingLight+=diffuseColor.rgb*rim*(reflectedLight.indirectDiffuse/max(diffuseColor.rgb,vec3(.03)))*.7; }\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'cloth'; return m;
}

// The sky as a reflection, once for night and once for dawn.
export function skyReflections(renderer, makeSky) {
  const gen = new THREE.PMREMGenerator(renderer);
  return [0, 1].map(day => {
    const sc = new THREE.Scene(), sk = makeSky(); sk.U.uDay.value = day; sk.renderOrder = 0; sc.add(sk);
    const g = new THREE.Mesh(new THREE.CircleGeometry(400, 40), new THREE.MeshBasicMaterial({ color: day ? new THREE.Color(0.75, 0.72, 0.8) : new THREE.Color(0.05, 0.07, 0.12) })); g.rotation.x = -Math.PI / 2; g.position.y = -12; sc.add(g);
    for (let i = 0; i < 70; i++) { const a = i / 70 * 6.283 + Math.sin(i * 7) * 0.03, t = new THREE.Mesh(new THREE.ConeGeometry(5, 26 + Math.sin(i * 13) * 9, 6), new THREE.MeshBasicMaterial({ color: day ? 0x24302f : 0x04070a })); t.position.set(Math.cos(a) * 90, -2, Math.sin(a) * 90); sc.add(t); }
    const t = gen.fromScene(sc, 0.01, 0.1, 1000).texture; sk.geometry.dispose(); return t;
  });
}
export function reflect(maps, day) {
  const map = maps[day > 0.5 ? 1 : 0], k = day > 0.5 ? 0.35 + (day - 0.5) * 1.2 : 1.6 * (1 - day);
  for (const m of shiny) { if (m.envMap !== map) { if (!m.envMap) m.needsUpdate = true; m.envMap = map; } m.envMapIntensity = k; }
}

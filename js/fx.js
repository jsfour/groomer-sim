// Particles: snowfall that lights up in the work lights, and spray off the blade, tiller and board.
import * as THREE from 'three';
import { grainy } from './detail.js';
// Each flake is a thin card stretched along the path it travels during one camera exposure:
// round in still air, long streaks in a gale.
export class Snowfall {
  constructor(n = 16000) {
    const P = new Float32Array(n * 3), R = new Float32Array(n); for (let i = 0; i < n * 3; i++) P[i] = Math.random(); for (let i = 0; i < n; i++) R[i] = Math.random();
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('seed', new THREE.InstancedBufferAttribute(P, 3)); g.setAttribute('r', new THREE.InstancedBufferAttribute(R, 1)); this.n = n;
    this.move = new THREE.Vector3(); this.g = g;
    this.U = { t: { value: 0 }, c: { value: new THREE.Vector3() }, lp: { value: new THREE.Vector3() }, ld: { value: new THREE.Vector3(0, 0, 1) }, on: { value: 1 }, day: { value: 0 }, vel: { value: new THREE.Vector3(2.4, -1.8, 0.8) }, move: { value: this.move }, boost: { value: 1 }, box: { value: 44 }, res: { value: new THREE.Vector2(16, 9) } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.U, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 seed; attribute float r; uniform float t,on,day,box,boost; uniform vec3 c,lp,ld,vel,move; uniform vec2 res; varying float a; varying vec2 q; varying float asp;
        void main(){ vec3 B=vec3(box,box*.55,box), p=seed*B+move*(.72+.56*r); float calm=1./(1.+length(vel.xz)*.2);
          p.xz+=vec2(sin(t*1.3+r*40.),cos(t*1.1+r*30.))*.35*calm; p=mod(p-c+B*.5,B)-B*.5+c;
          vec3 k=p-lp; float d=length(k), cone=smoothstep(.6,.94,dot(k/d,ld))*on, glow=on*.5/(1.+d*d*.12);
          vec4 A=viewMatrix*vec4(p,1.), Z=viewMatrix*vec4(p-vel*(.72+.56*r)*.014,1.); float near=smoothstep(.5,2.2,-A.z); if(A.z>-.3||Z.z>-.3){ gl_Position=vec4(2.,2.,2.,1.); return; }
          vec4 pa=projectionMatrix*A, pz=projectionMatrix*Z; vec2 sa=pa.xy/pa.w*res, sz=pz.xy/pz.w*res, dir=sa-sz; float len=length(dir); dir=len>1e-4?dir/len:vec2(0.,1.);
          float w=max((.007+.008*r)*projectionMatrix[1][1]*res.y/-A.z,.75), thin=min(1.,(.007+.008*r)*projectionMatrix[1][1]*res.y/-A.z/.75); asp=(len*.5+w)/w;
          vec2 s=mix(sz,sa,.5)+dir*position.y*(len*.5+w)+vec2(-dir.y,dir.x)*position.x*w; q=vec2(position.x,position.y*asp);
          a=(cone*min(1.,46./(10.+d*d*.12))*.6+glow*.45+.03*boost+day*.4)*boost*near*mix(.35,1.,thin)*(1.3/(1.+len*.035)); gl_Position=vec4(s/res*pa.w,pa.z,pa.w); }`,
      fragmentShader: `varying float a; varying vec2 q; varying float asp; void main(){ float d=length(vec2(q.x,max(0.,abs(q.y)-asp+1.))); gl_FragColor=vec4(vec3(1.,.98,.94)*a*smoothstep(1.,.15,d),1.); }` })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
  }
  set(amount) { this.g.instanceCount = Math.round(this.n * Math.min(1, amount)); }
}

// Snow in the air as a volume. For every pixel, walk from the camera to whatever it can see
// and add up drifting snow, lit by the cat's lamps, the beacon and any flare out there.
export const StormShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uWorld: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uDetail: { value: null }, uGround: { value: null }, uOrg: { value: new THREE.Vector2() }, uGrid: { value: new THREE.Vector2(1, 1) }, uCell: { value: 1 },
    uThick: { value: 0 }, uDrift: { value: 0 }, uMove: { value: new THREE.Vector3() }, uLamp: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(0, 0, 1) }, uRear: { value: new THREE.Vector3() }, uLampK: { value: 1 }, uGlow: { value: 0 }, uFlare: { value: new THREE.Vector4(0, 0, 0, 0) }, uAir: { value: new THREE.Color() }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: `varying vec2 v; uniform sampler2D tDiffuse,uDetail,uGround; uniform highp sampler2D tDepth; uniform mat4 uInv,uWorld; uniform vec3 uEye,uMove,uLamp,uDir,uRear,uAir; uniform vec4 uFlare; uniform vec2 uOrg,uGrid; uniform float uCell,uThick,uDrift,uLampK,uGlow,uTime;
    void main(){ vec4 col=texture2D(tDiffuse,v); float z=texture2D(tDepth,v).r; vec4 p=uInv*vec4(v*2.-1.,z*2.-1.,1.); p/=p.w; vec3 ray=(uWorld*vec4(p.xyz,0.)).xyz; float far=min(length(ray),60.); ray=normalize(ray);
      float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uTime), T=1., last=0.; vec3 sum=vec3(0.);
      for(int i=0;i<16;i++){ float t=far*pow((float(i)+j)/16.,1.6), dt=max(t-last,.01); last=t; vec3 q=uEye+ray*t, m=q-uMove;
        float n=texture2D(uDetail,m.xz*.019+m.y*vec2(.021,.013)).b*1.1+texture2D(uDetail,m.zx*.053+m.y*vec2(.017,.041)).b*.9-.45;
        ivec2 g=ivec2((q.xz-uOrg)/uCell); float up=q.y-texelFetch(uGround,clamp(g,ivec2(0),ivec2(uGrid)-1),0).r-.8;
        float s=texture2D(uDetail,m.xz*vec2(.09,.03)+m.y*.05).b; float dens=uThick*clamp(.25+n*n*2.6,.1,3.)+uDrift*exp(-max(up,0.)*1.9)*smoothstep(.38,.68,s);
        vec3 L=q-uLamp; float d2=dot(L,L), d=sqrt(d2), cone=smoothstep(.62,.93,dot(L/d,uDir)); vec3 lit=uAir+vec3(1.,.93,.8)*uLampK*(cone*7./(d2+3.)+.05/(d2*.3+1.))*exp(-uThick*d*.7);
        vec3 R=q-uRear; float r2=dot(R,R); lit+=vec3(1.,.97,.92)*uLampK*1.1*smoothstep(.45,.9,dot(R/sqrt(r2),normalize(vec3(-uDir.x,-.35,-uDir.z))))/(r2+2.);
        lit+=vec3(1.,.36,.04)*uGlow*.5/(d2*.5+1.); vec3 f=q-uFlare.xyz; float f2=dot(f,f); lit+=vec3(1.,.07,.03)*uFlare.w/(f2*.35+.6);
        float a=1.-exp(-dens*dt); sum+=T*a*lit; T*=1.-a; if(T<.01) break; }
      gl_FragColor=vec4(col.rgb*T+sum,1.); }`,
};

// Lumps of snow that tumble off the blade. For show only: the real snow is on the grid.
export class Clods {
  constructor(detail, n = 260) {
    const g = new THREE.SphereGeometry(1, 14, 10), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 0.88 + 0.16 * Math.sin(x * 2.6 + y * 2.3 + 1) + 0.1 * Math.sin(y * 3.9 + z * 3.4); P.setXYZ(i, x * k, y * k * 0.85, z * k); } g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, grainy(new THREE.MeshStandardMaterial({ color: 0xeaf0f6, roughness: 0.85 }), detail, { size: 7, amount: 0.3 }), n); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.n = n; this.i = 0; this.a = Array.from({ length: n }, () => ({ life: 0, p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), r: 0, q: new THREE.Quaternion() })); this.M = new THREE.Matrix4(); this.S = new THREE.Vector3(); this.ax = new THREE.Vector3(); this.dq = new THREE.Quaternion(); for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, this.M.makeScale(0, 0, 0));
  }
  emit(x, y, z, vx, vy, vz, r) { const c = this.a[this.i = (this.i + 1) % this.n]; c.life = 7; c.p.set(x, y, z); c.v.set(vx, vy, vz); c.r = r; c.q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, 0)); c.new = 1; }
  update(dt, f, d) {                                  // d is the cat, which crushes what it drives over
    for (let i = 0; i < this.n; i++) { const c = this.a[i]; if (c.life <= 0) continue; c.life -= dt; const p = c.p, v = c.v; if (d && c.life > 0.3) { const x = p.x - d.x, z = p.z - d.z; if (Math.abs(x * d.fz - z * d.fx) < 2.8 && Math.abs(x * d.fx + z * d.fz) < 2.7) c.life = 0.3; }
      v.y -= 9.8 * dt; p.addScaledVector(v, dt); const g = f.surface(p.x, p.z) + c.r * 0.45;
      if (p.y < g) { p.y = g; v.y = Math.abs(v.y) * 0.18; const e = 0.3, k = Math.exp(-dt * 3.2); v.x = v.x * k - (f.surface(p.x + e, p.z) - g + c.r * 0.45) / e * 5 * dt; v.z = v.z * k - (f.surface(p.x, p.z + e) - g + c.r * 0.45) / e * 5 * dt; }
      const s = Math.hypot(v.x, v.z); if (s > 0.02) c.q.premultiply(this.dq.setFromAxisAngle(this.ax.set(v.z / s, 0, -v.x / s), s * dt / c.r)); const k = c.r * Math.min(1, c.life * 0.8); this.mesh.setMatrixAt(i, this.M.compose(p, c.q, this.S.set(k, k, k))); }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Spray {
  constructor(n = 900) {
    this.n = n; this.i = 0; this.p = new Float32Array(n * 3).fill(-999); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.s = new Float32Array(n); this.a = new Float32Array(n);
    const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('s', new THREE.BufferAttribute(this.s, 1)); g.setAttribute('a', new THREE.BufferAttribute(this.a, 1));
    this.U = { px: { value: 1 }, col: { value: new THREE.Color(0.5, 0.55, 0.62) } };
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.U, transparent: true, depthWrite: false,
      vertexShader: 'attribute float s,a; uniform float px; varying float A; void main(){ A=a; vec4 m=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=clamp(px*s*620./-m.z,0.,190.); }',
      fragmentShader: 'uniform vec3 col; varying float A; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(col,A*smoothstep(.5,.0,d)); }' })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
  }
  emit(x, y, z, vx, vy, vz, size, life) { const i = this.i = (this.i + 1) % this.n; this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.life[i] = this.max[i] = life; this.s[i] = size; }
  update(dt, wx = 0, wz = 0) { for (let i = 0; i < this.n; i++) { if (this.life[i] <= 0) { this.a[i] = 0; continue; } this.life[i] -= dt; const k = i * 3; this.v[k + 1] -= 3.2 * dt; this.v[k] += wx * dt; this.v[k + 2] += wz * dt; for (let q = 0; q < 3; q++) { this.v[k + q] *= 1 - 1.3 * dt; this.p[k + q] += this.v[k + q] * dt; } this.s[i] += dt * 0.35; this.a[i] = Math.max(0, this.life[i] / this.max[i]) * 0.26; } for (const n of ['position', 's', 'a']) this.g.attributes[n].needsUpdate = true; }
}
export const lightCone = () => {
  const L = 26, g = new THREE.CylinderGeometry(0.12, 8.5, L, 40, 1, true); g.translate(0, -L / 2, 0); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0.05 } },
    vertexShader: 'varying float z; varying vec3 n,v; void main(){ z=position.z; vec4 p=modelViewMatrix*vec4(position,1.); n=normalMatrix*normal; v=-p.xyz; gl_Position=projectionMatrix*p; }',
    fragmentShader: `uniform float k; varying float z; varying vec3 n,v; void main(){ float f=pow(abs(dot(normalize(n),normalize(v))),2.2); gl_FragColor=vec4(vec3(1.,.93,.8)*f*k*exp(-z*.13)*smoothstep(0.,1.2,z),1.); }` })); m.frustumCulled = false; m.renderOrder = 6; return m;
};

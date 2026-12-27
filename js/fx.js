// Particles: snowfall that lights up in the work lights, and spray off the blade, tiller and board.
import * as THREE from 'three';
export class Snowfall {
  constructor(n = 9000) {
    const P = new Float32Array(n * 3), R = new Float32Array(n); for (let i = 0; i < n * 3; i++) P[i] = Math.random(); for (let i = 0; i < n; i++) R[i] = Math.random();
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('r', new THREE.BufferAttribute(R, 1));
    this.U = { t: { value: 0 }, c: { value: new THREE.Vector3() }, amt: { value: 0 }, lp: { value: new THREE.Vector3() }, ld: { value: new THREE.Vector3(0, 0, 1) }, on: { value: 1 }, day: { value: 0 }, wind: { value: new THREE.Vector2(2.4, 0.8) }, px: { value: 1 } };
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float r; uniform float t,amt,on,day,px; uniform vec3 c,lp,ld; uniform vec2 wind; varying float a; const vec3 B=vec3(44.,24.,44.);
        void main(){ vec3 p=position*B; p.y-=t*(1.5+r*1.3); p.xz+=wind*t*(.7+.6*r)+vec2(sin(t*1.3+r*40.),cos(t*1.1+r*30.))*.35; p=mod(p-c+B*.5,B)-B*.5+c;
        vec3 q=p-lp; float d=length(q); float cone=smoothstep(.62,.95,dot(q/d,ld))*on; float glow=on*.5/(1.+d*d*.12); vec4 m=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*m;
        float vis=step(r,amt); a=vis*(cone*min(1.,46./(10.+d*d*.12))*.55+glow*.4+.035+day*.35)*smoothstep(.4,2.,-m.z); gl_PointSize=vis*px*clamp((14.+r*16.)/-m.z*1.6,1.,14.); }`,
      fragmentShader: `varying float a; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(vec3(1.,.98,.94)*a*smoothstep(.5,.05,d),1.); }` })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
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
  update(dt) { for (let i = 0; i < this.n; i++) { if (this.life[i] <= 0) { this.a[i] = 0; continue; } this.life[i] -= dt; const k = i * 3; this.v[k + 1] -= 3.2 * dt; for (let q = 0; q < 3; q++) { this.v[k + q] *= 1 - 1.3 * dt; this.p[k + q] += this.v[k + q] * dt; } this.s[i] += dt * 0.35; this.a[i] = Math.max(0, this.life[i] / this.max[i]) * 0.26; } for (const n of ['position', 's', 'a']) this.g.attributes[n].needsUpdate = true; }
}
export const lightCone = () => {
  const L = 26, g = new THREE.CylinderGeometry(0.12, 8.5, L, 40, 1, true); g.translate(0, -L / 2, 0); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0.05 } },
    vertexShader: 'varying float z; varying vec3 n,v; void main(){ z=position.z; vec4 p=modelViewMatrix*vec4(position,1.); n=normalMatrix*normal; v=-p.xyz; gl_Position=projectionMatrix*p; }',
    fragmentShader: `uniform float k; varying float z; varying vec3 n,v; void main(){ float f=pow(abs(dot(normalize(n),normalize(v))),2.2); gl_FragColor=vec4(vec3(1.,.93,.8)*f*k*exp(-z*.13)*smoothstep(0.,1.2,z),1.); }` })); m.frustumCulled = false; m.renderOrder = 6; return m;
};

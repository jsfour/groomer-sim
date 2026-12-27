// All sound is synthesised, so there are no audio files to load.
export class Sound {
  start() {
    if (this.c) { this.c.resume?.(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = this.c = new C(), out = this.out = c.createGain(); out.gain.value = this.muted ? 0 : 0.5; const cmp = c.createDynamicsCompressor(); out.connect(cmp); cmp.connect(c.destination);
    const len = c.sampleRate * 2, nb = c.createBuffer(1, len, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; this.nb = nb;
    const noise = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(out); s.start(); return { g: g.gain, f: b.frequency }; };
    const osc = (type, f, lp) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; const b = c.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = lp; const g = c.createGain(); g.gain.value = 0; o.connect(b).connect(g).connect(out); o.start(); return { g: g.gain, f: o.frequency, lp: b.frequency }; };
    this.e1 = osc('sawtooth', 38, 190); this.e2 = osc('square', 19, 130); this.e3 = osc('sawtooth', 76.6, 420); this.till = osc('sawtooth', 170, 800); this.rum = noise('lowpass', 160, 0.7); this.crunch = noise('bandpass', 900, 0.6); this.wind = noise('bandpass', 420, 0.8); this.carve = noise('bandpass', 1900, 0.7); this.howl = noise('bandpass', 620, 9); this.moan = noise('bandpass', 310, 12);
  }
  mute(m) { this.muted = m; if (this.c) this.out.gain.setTargetAtTime(m ? 0 : 0.5, this.c.currentTime, 0.05); }
  set(p, v, t = 0.12) { p.setTargetAtTime(v, this.c.currentTime, t); }
  frame(s) {
    if (!this.c) return; const e = s.engine || 0, r = 0.55 + 0.45 * (s.rpm || 0) + (s.load || 0) * 0.12;
    this.set(this.e1.f, 52 * r); this.set(this.e2.f, 26 * r); this.set(this.e3.f, 104.8 * r); this.set(this.e1.lp, 140 + 260 * r); this.set(this.e1.g, 0.17 * e); this.set(this.e2.g, 0.14 * e); this.set(this.e3.g, 0.035 * e); this.set(this.rum.g, 0.22 * e * r);
    this.set(this.till.g, 0.022 * (s.till || 0)); this.set(this.till.f, 150 + 60 * (s.till || 0)); this.set(this.crunch.g, 0.16 * (s.crunch || 0)); this.set(this.wind.g, 0.05 + 0.16 * (s.wind || 0)); this.set(this.wind.f, 340 + 500 * (s.wind || 0)); this.set(this.howl.g, 0.55 * (s.gale || 0) ** 2, 0.4); this.set(this.howl.f, 430 + 520 * (s.gale || 0), 0.5); this.set(this.moan.g, 0.4 * (s.gale || 0), 0.5); this.set(this.moan.f, 240 + 160 * (s.gale || 0), 0.7); this.set(this.carve.g, 0.13 * (s.carve || 0));
  }
  tone(f, t, d, v = 0.06, type = 'sine') { if (!this.c) return; const n = this.c.currentTime + t, o = this.c.createOscillator(), g = this.c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(v, n + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, n + d); o.connect(g).connect(this.out); o.start(n); o.stop(n + d + 0.02); }
  radio() { if (!this.c) return; const n = this.c.currentTime, s = this.c.createBufferSource(), b = this.c.createBiquadFilter(), g = this.c.createGain(); s.buffer = this.nb; b.type = 'bandpass'; b.frequency.value = 2200; g.gain.setValueAtTime(0.09, n); g.gain.exponentialRampToValueAtTime(0.001, n + 0.22); s.connect(b).connect(g).connect(this.out); s.start(n, Math.random(), 0.25); this.tone(1180, 0.2, 0.09, 0.03); }
  ping() { this.tone(2650, 0, 0.09, 0.05, 'square'); }
  good() { [523, 659, 784].forEach((f, i) => this.tone(f, i * 0.09, 0.4)); }
  cash() { [880, 1175].forEach((f, i) => this.tone(f, i * 0.08, 0.35, 0.05, 'triangle')); }
  thump(v) { this.tone(70, 0, 0.25, Math.min(0.5, 0.12 + v * 0.2)); }
}

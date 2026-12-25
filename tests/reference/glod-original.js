/* Glöd sound engine. One class, no Web Audio dependencies, so it can run in an
   AudioWorklet, in a ScriptProcessor fallback, or offline in Node for tests.
   Signal path: 3 VCOs + noise -> mixer saturation -> 4-stage transistor ladder -> VCA -> output stage.
   Oscillators, mixer and filter run at twice the sample rate. */
class GlodEngine {
  static hz(v) { return 16 * Math.pow(2, 10 * v); }
  static attack(v) { return 0.001 * Math.pow(10000, v); }
  static decay(v) { return 0.004 * Math.pow(3500, v); }
  static lfoHz(v) { return 0.08 * Math.pow(2, 8.3 * v); }
  static tune(v) { return 0.3 * v + 6.7 * v * v * v; } // semitones, fine around the centre

  constructor(sr) {
    this.sr = sr; this.fs = sr * 2; this.CR = 16;
    this.p = {
      o1on: 1, o1oct: 2, o1wav: 2, o1tun: 0, o1lvl: .8, o2on: 1, o2oct: 2, o2wav: 2, o2tun: .1, o2lvl: .8,
      o3on: 1, o3oct: 1, o3wav: 3, o3tun: -.1, o3lvl: .7, noise: 0, pink: 0, cut: .55, emp: .3, cont: .4, trk: .4, drv: .3,
      atk: .05, dec: .5, sus: .5, rel: 1, glide: 0, rate: .5, depth: 0, lwav: 0, lpit: 0, lflt: 0, mode: 1, age: .4, vol: .7
    };
    this.sm = Object.assign({}, this.p);
    this.smooth = ['o1tun', 'o2tun', 'o3tun', 'o1lvl', 'o2lvl', 'o3lvl', 'noise', 'cut', 'emp', 'cont', 'trk', 'drv', 'sus', 'depth', 'vol'];
    // Three oscillators that are never quite the same: fixed part tolerances per VCO.
    this.osc = [
      { off: 1.4, scale: .035, warm: -24, rc: 1 }, { off: -2.6, scale: -.05, warm: -36, rc: 1.09 }, { off: 3.1, scale: .02, warm: -15, rc: .93 }
    ].map((o, i) => Object.assign(o, {
      ph: i * .31, inc: 0, jit: 1, slow: 0, mid: 0, pit: 48, note: 48, held: 0, kill: 1, gain: 0, amp: 0, stamp: 0, src: 0
    }));
    this.common = 0; this.fdrift = 0; this.pwd = 0;
    this.held = []; this.clock = 0; this.bend = 0; this.bendS = 0;
    this.env = 0; this.stage = 3; this.ca = this.cd = this.cr = .01; this.tol = 1;
    this.lph = 0; this.lrnd = 0; this.lfo = 0;
    this.s1 = this.s2 = this.s3 = this.s4 = 0; this.ul = 0; this.g = .01; this.dg = 0;
    this.hpx = this.hpy = 0; this.dcx = this.dcy = 0; this.tone = 0;
    this.pk = [0, 0, 0]; this.seed = 22222; this.hum = 0; this.click = 0; this.clph = 0; this.clf = 0;
    this.tick = 0; this.t = 0; this.rep = 0; this.onreport = null;
    // Half-band filter for the 2x -> 1x step
    const N = 47, c = (N - 1) / 2; this.N = N; this.h = new Float64Array(N); let sum = 0;
    for (let i = 0; i < N; i++) {
      const x = i - c, w = .42 - .5 * Math.cos(2 * Math.PI * (i + .5) / N) + .08 * Math.cos(4 * Math.PI * (i + .5) / N);
      this.h[i] = (x === 0 ? .5 : Math.sin(Math.PI * x / 2) / (Math.PI * x)) * w; sum += this.h[i];
    }
    for (let i = 0; i < N; i++) this.h[i] /= sum;
    this.buf = new Float64Array(N * 2); this.bi = 0;
    // Sequencer
    this.seq = { bpm: 104, gate: .55, swing: 0, speed: 0, motion: 1, smooth: 1, click: 0 };
    this.pat = { steps: Array.from({ length: 16 }, () => ({ n: [], t: 0 })), lanes: {} };
    this.playing = false; this.step = 0; this.pos = 0; this.sn = []; this.skip = -1; this.grab = {};
  }
  rnd() { // xorshift, -1..1
    let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648;
  }
  msg(m) {
    switch (m.t) {
      case 'p': Object.assign(this.p, m.v); break;
      case 'on': this.noteOn(m.n, 0); break;
      case 'off': this.noteOff(m.n, 0); break;
      case 'bend': this.bend = m.v; break;
      case 'seq': Object.assign(this.seq, m.v); break;
      case 'pat': this.pat = m.v; break;
      case 'skip': this.skip = m.i; break;
      case 'grab': this.grab[m.k] = m.on; break;
      case 'play': this.play(m.on); break;
      case 'panic': this.held = []; this.sn = []; this.osc.forEach(o => { o.held = 0; }); this.stage = 3; break;
    }
  }
  poly() { return this.p.mode === 0 || this.p.mode === 5; }
  noteOn(n, src) {
    const fresh = this.held.length === 0;
    this.held = this.held.filter(h => h.n !== n || h.src !== src); this.held.push({ n, src });
    this.clock++;
    if (this.poly()) {
      if (fresh) this.osc.forEach(o => { o.held = 0; o.kill = 1; });
      const on = this.osc.filter((o, i) => this.p['o' + (i + 1) + 'on']); // muted oscillators take no notes
      const set = on.length ? on : this.osc;
      const free = set.filter(o => !o.held);
      const v = set.find(o => o.held && o.note === n) || (free.length ? free : set).reduce((a, b) => a.stamp <= b.stamp ? a : b);
      v.note = n; v.held = 1; v.kill = 0; v.stamp = this.clock; v.src = src;
      if (this.p.mode === 5) this.osc.forEach(o => { if (!o.held) o.note = n; }); // ring needs a partner
    } else this.osc.forEach(o => { o.note = n; o.held = 1; o.kill = 0; });
    this.last = n; this.stage = 0; this.tol = 1 + this.rnd() * .035 * this.p.age; // the envelope capacitor never charges twice alike
  }
  noteOff(n, src) {
    this.held = this.held.filter(h => h.n !== n || h.src !== src);
    if (this.poly()) this.osc.forEach(o => { if (o.held && o.note === n && !this.held.some(h => h.n === n)) o.held = 0; });
    else if (this.held.length) { const k = this.held[this.held.length - 1].n; this.osc.forEach(o => { o.note = k; }); this.last = k; }
    else this.osc.forEach(o => { o.held = 0; });
    if (!this.held.length) this.stage = 2;
  }
  play(on) {
    this.playing = on; this.pos = 0; this.step = 15; this.sn.forEach(n => this.noteOff(n, 1)); this.sn = [];
    if (on) this.pos = 1; // the next control tick starts step 0
  }
  startStep() {
    const s = this.pat.steps[this.step], tie = s.t && this.sn.length && s.n.length === this.sn.length && s.n.every(n => this.sn.includes(n));
    if (!tie) {
      this.sn.forEach(n => this.noteOff(n, 1)); this.sn = [];
      if (this.skip !== this.step) s.n.forEach(n => { this.noteOn(n, 1); this.sn.push(n); });
    }
    if (this.skip === this.step) this.skip = -1;
    if (this.seq.click && this.step % 4 === 0) { this.click = 1; this.clf = this.step ? 1300 : 1900; }
  }
  sequencer(dt) {
    const q = this.seq, len = 15 / q.bpm * [1, 2, 4][q.speed], sw = q.swing * .34;
    const dur = len * (this.step % 2 ? 1 - sw : 1 + sw);
    this.pos += dt / dur;
    if (this.pos >= 1) { this.pos -= Math.floor(this.pos); this.step = (this.step + 1) % 16; this.startStep(); this.report(); }
    else if (this.sn.length && this.pos > q.gate) {
      const nx = this.pat.steps[(this.step + 1) % 16];
      if (!(nx.t && nx.n.length)) { this.sn.forEach(n => this.noteOff(n, 1)); this.sn = []; }
    }
  }
  report() {
    if (this.onreport) this.onreport({ step: this.step, pos: this.pos, on: this.playing, env: this.env, lfo: this.lfo, warm: Math.exp(-this.t / 28) });
  }
  control() {
    const dt = this.CR / this.sr, m = this.sm, p = this.p, R = Math.sqrt(dt); this.t += dt;
    if (this.playing) this.sequencer(dt);
    let src = p;
    if (this.playing && this.seq.motion) {
      const L = this.pat.lanes; src = this.eff || (this.eff = {}); Object.assign(src, p);
      for (const k in L) if (!this.grab[k]) { const a = L[k][this.step], b = L[k][(this.step + 1) % 16]; src[k] = this.seq.smooth ? a + (b - a) * this.pos : a; }
    }
    for (const k of this.smooth) m[k] += (src[k] - m[k]) * .07;
    for (const k of ['atk', 'dec', 'glide', 'rate']) m[k] = src[k];
    const age = p.age, A = .06 + age * age * 1.4;
    // LFO
    this.lph += GlodEngine.lfoHz(m.rate) * dt;
    if (this.lph >= 1) { this.lph -= 1; this.lrnd = this.rnd(); }
    const x = this.lph, w = [1 - 4 * Math.abs(x - .5), 1 - 2 * x, x < .5 ? 1 : -1, this.lrnd][p.lwav];
    this.lfo += (w - this.lfo) * .35; // the edges are never vertical
    const mod = this.lfo * m.depth;
    // Envelope timing
    const sr = this.sr, k = this.tol;
    this.ca = 1 - Math.exp(-1.6 / (sr * GlodEngine.attack(m.atk) * k));
    this.cd = 1 - Math.exp(-3 / (sr * GlodEngine.decay(m.dec) * k));
    this.cr = p.rel ? this.cd : 1 - Math.exp(-1 / (sr * .006));
    // Shared supply drift, then each oscillator's own
    this.common += -this.common * dt / 11 + this.rnd() * R * .5;
    this.fdrift += -this.fdrift * dt / 3 + this.rnd() * R * .03;
    this.pwd += -this.pwd * dt / 5 + this.rnd() * R * .02;
    this.bendS += (this.bend - this.bendS) * .05;
    const warm = Math.exp(-this.t / 28), md = p.mode, any = this.held.length > 0;
    const tr = [0, 0, md === 2 ? 12 : md === 3 ? 7 : 0];
    const gl = m.glide < .01 ? 0 : .004 + m.glide * m.glide * .5;
    for (let i = 0; i < 3; i++) {
      const o = this.osc[i], id = 'o' + (i + 1);
      o.slow += -o.slow * dt / 7 + this.rnd() * R * 1.5;
      o.mid += -o.mid * dt / .4 + this.rnd() * R * 2.4;
      o.pit += (o.note - o.pit) * (gl ? 1 - Math.exp(-dt / (gl * o.rc)) : 1);
      const cents = A * (o.off + o.slow + o.mid + this.common + (o.note - 57) * o.scale * 2 + o.warm * warm * .8);
      const semi = o.pit + (p[id + 'oct'] - 2) * 12 + GlodEngine.tune(m[id + 'tun']) + tr[i] + this.bendS * 2
        + (p.lpit ? mod * Math.abs(m.depth) * 12 : 0) + cents / 100;
      let hz = 440 * Math.pow(2, (semi - 69) / 12);
      // Neighbouring oscillators tug at each other through the supply and nearly lock when close in pitch
      const nb = this.osc[(i + 1) % 3]; hz += .16 * age * Math.sin(6.2832 * (nb.ph - o.ph));
      o.inc = Math.min(.45, hz / this.fs);
      // Per-oscillator gate, only heard in the polyphonic modes
      let tg = 1, c = .15;
      if (md === 0 || md === 5) {
        if (o.held) tg = 1; else if (o.kill && md === 0) tg = 0;
        else if (any && md === 0) { tg = 0; c = p.rel ? 1 - Math.exp(-3 * dt / GlodEngine.decay(m.dec)) : .06; } else tg = o.gain;
      }
      o.gain += (tg - o.gain) * c;
      o.amp = o.gain * m[id + 'lvl'] * (p[id + 'on'] ? 1 : 0);
    }
    // Filter cutoff in octaves above 16 Hz
    const oct = 10 * m.cut + m.cont * this.env * 8 + m.trk * ((this.osc[0].held || !any ? this.osc[0].pit : this.last || 60) - 60) / 12
      + (p.lflt ? mod * 3.5 : 0) + this.fdrift * (.2 + age * 2) - .12 * age * warm;
    const fc = Math.max(12, Math.min(20500, 16 * Math.pow(2, oct)));
    this.dg = (Math.tan(Math.PI * fc / this.fs) - this.g) / this.CR;
    this.res = 4.4 * Math.pow(m.emp, .85);
    this.pre = .32 * Math.pow(16, m.drv); this.post = 1.5 / Math.pow(this.pre / .32, .37);
    this.vol = m.vol * m.vol * 2.1;
    if ((this.rep += dt) > .016) { this.rep = 0; this.report(); }
  }
  static blep(t, d) {
    if (t < d) { t /= d; return t + t - t * t - 1; }
    if (t > 1 - d) { t = (t - 1) / d; return t * t + t + t + 1; }
    return 0;
  }
  wave(o, w, bend) {
    const t = o.ph, d = o.inc, B = GlodEngine.blep;
    if (w < 3) {
      const u = 2 * t - 1, tri = 1 - 2 * Math.abs(u), saw = u - B(t, d) + bend * (1 - u * u); // capacitor charge is slightly curved
      return w === 0 ? tri * 1.05 + (t < 2 * d ? .05 * bend * 8 : 0) : w === 1 ? .55 * tri + .5 * saw : saw * .92;
    }
    const pw = (w === 3 ? .485 : w === 4 ? .3 : .13) + this.pwd * bend; let t2 = t - pw; if (t2 < 0) t2 += 1;
    return ((t < pw ? 1 : -1) + B(t, d) - B(t2, d) - (2 * pw - 1)) * .72;
  }
  static sat(x) { return x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x); }
  static gain(x) { const a = x < 0 ? -x : x; return a > 3 ? 1 / a : (27 + x * x) / (27 + 9 * x * x); } // tanh(x)/x
  render(out, n) {
    const E = GlodEngine, p = this.p, N = this.N, h = this.h, buf = this.buf, O = this.osc;
    for (let i = 0; i < n; i++) {
      if (--this.tick <= 0) { this.tick = this.CR; this.control(); }
      const age = p.age, bend = .015 + .1 * age, ring = p.mode >= 4;
      // Envelope
      if (this.stage === 0) { this.env += (1.25 - this.env) * this.ca; if (this.env >= 1) { this.env = 1; this.stage = 1; } }
      else if (this.stage === 1) this.env += (this.sm.sus - this.env) * this.cd;
      else this.env -= this.env * this.cr;
      const nz = this.rnd(); let ns = nz;
      if (p.pink) { const k = this.pk; k[0] += (nz - k[0]) * .004; k[1] += (nz - k[1]) * .04; k[2] += (nz - k[2]) * .35; ns = k[0] * 9 + k[1] * 2.6 + k[2] * .7; }
      for (let s = 0; s < 2; s++) {
        let a = [0, 0, 0];
        for (let j = 0; j < 3; j++) {
          const o = O[j]; o.ph += o.inc * o.jit;
          if (o.ph >= 1) { o.ph -= 1; o.jit = 1 + this.rnd() * .0011 * age; } // each cycle is a hair longer or shorter
          if (o.amp > .0002) a[j] = this.wave(o, p['o' + (j + 1) + 'wav'], bend) * o.amp;
        }
        let x = ring ? (a[0] * a[1] + a[1] * a[2] + a[2] * a[0]) * 1.5 : a[0] + a[1] + a[2];
        x += ns * this.sm.noise * this.sm.noise * 1.4;
        this.hpy = this.hpy * .9993 + x - this.hpx; this.hpx = x; // coupling capacitor: square waves droop
        // Mixer overdrive, a little lopsided so even harmonics appear
        const v = E.sat(this.hpy * this.pre + .14 * this.pre * .4) * 1.5 - E.sat(.14 * this.pre * .4) * 1.5 + nz * .00004;
        // Transistor ladder: four one-pole stages with tanh pairs and a feedback loop solved without a unit delay
        this.g += this.dg * .5; const g = this.g, r = this.res;
        const a0 = E.gain(this.ul), a1 = E.gain(this.s1), a2 = E.gain(this.s2), a3 = E.gain(this.s3), a4 = E.gain(this.s4);
        const d1 = 1 / (1 + g * a1), d2 = 1 / (1 + g * a2), d3 = 1 / (1 + g * a3), d4 = 1 / (1 + g * a4);
        const b1 = g * a0 * d1, c1 = this.s1 * d1, b2 = g * a1 * d2, c2 = this.s2 * d2, b3 = g * a2 * d3, c3 = this.s3 * d3, b4 = g * a3 * d4, c4 = this.s4 * d4;
        const G = b1 * b2 * b3 * b4, S = ((c1 * b2 + c2) * b3 + c3) * b4 + c4;
        const u = (v - r * S) / (1 + r * G);
        const y1 = b1 * u + c1, y2 = b2 * y1 + c2, y3 = b3 * y2 + c3, y4 = b4 * y3 + c4;
        this.s1 = 2 * y1 - this.s1; this.s2 = 2 * y2 - this.s2; this.s3 = 2 * y3 - this.s3; this.s4 = 2 * y4 - this.s4; this.ul = u;
        const e = this.env, vca = E.sat((y4 * (1 + r * .22) + .05 * age) * e * this.post * .8) - .04 * age * e * this.post * .8;
        this.bi = (this.bi + N - 1) % N; buf[this.bi] = buf[this.bi + N] = vca;
      }
      let y = 0; for (let j = 0, b = this.bi; j < N; j++) y += buf[b + j] * h[j];
      this.tone += (y - this.tone) * .86; y = this.tone;
      this.hum += 6.28318 * 50 / this.sr; if (this.hum > 6.28318) this.hum -= 6.28318;
      y += age * (nz * .00022 + Math.sin(2 * this.hum) * .00012 + Math.sin(this.hum) * .00008); // hiss and mains
      this.dcy = this.dcy * .9985 + y - this.dcx; this.dcx = y;
      y = E.sat(this.dcy * this.vol * 1.1) * .92;
      if (this.click > .001) { this.clph += this.clf / this.sr; y += Math.sin(6.28318 * this.clph) * this.click * .22; this.click *= .9975; }
      out[i] = y;
    }
  }
}
globalThis.GlodEngine = GlodEngine;
if (typeof registerProcessor === 'function') registerProcessor('glod', class extends AudioWorkletProcessor {
  constructor() {
    super(); this.e = new GlodEngine(sampleRate);
    this.e.onreport = r => this.port.postMessage(r); this.port.onmessage = m => this.e.msg(m.data);
  }
  process(i, o) { const c = o[0]; this.e.render(c[0], c[0].length); for (let k = 1; k < c.length; k++) c[k].set(c[0]); return true; }
});

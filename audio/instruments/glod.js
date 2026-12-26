/* Glöd: three oscillators and noise, mixer saturation, four-stage ladder filter, VCA, output stage.
   Oscillators, mixer and filter run at twice the sample rate.

   Instrument contract, shared by every instrument in the box:
     noteOn(note, accent), noteOff(note), set(name, value), allNotesOff(), render(out, n)
   Nothing here allocates memory after the constructor, and nothing here knows about Web Audio,
   so the same file runs in the AudioWorklet and in Node. */

import { FIRST, read } from '../waves.js';

const CR = 16;          // samples between control updates
const TAPS = 47;        // length of the half-band filter for the 2x to 1x step
const MAX_HELD = 32;
const SILENT = 1e-12;   // below this the envelope is zero; tiny leftovers are slow to compute

const POLY = 0, UNISON = 1, OCTAVE = 2, FIFTH = 3, RING = 4, POLY_RING = 5;
const ATTACK = 0, DECAY = 1, RELEASE = 2, OFF = 3;

export const DEFAULTS = {
  o1on: 1, o1oct: 2, o1wav: 2, o1tun: 0, o1lvl: .8,
  o2on: 1, o2oct: 2, o2wav: 2, o2tun: .1, o2lvl: .8,
  o3on: 1, o3oct: 1, o3wav: 3, o3tun: -.1, o3lvl: .7,
  noise: 0, pink: 0, cut: .55, emp: .3, cont: .4, trk: .4, drv: .3,
  atk: .05, dec: .5, sus: .5, rel: 1, glide: 0,
  rate: .5, depth: 0, lwav: 0, lpit: 0, lflt: 0, mode: UNISON, age: .4, vol: .7
};
const SMOOTHED = ['o1tun', 'o2tun', 'o3tun', 'o1lvl', 'o2lvl', 'o3lvl', 'noise', 'cut', 'emp', 'cont', 'trk', 'drv', 'sus', 'depth', 'vol'];

// Part tolerances: three oscillators that are never quite the same.
const PARTS = [
  { off: 1.4, scale: .035, warm: -24, rc: 1 },
  { off: -2.6, scale: -.05, warm: -36, rc: 1.09 },
  { off: 3.1, scale: .02, warm: -15, rc: .93 }
];

export const attackTime = v => 0.001 * Math.pow(10000, v);
export const decayTime = v => 0.004 * Math.pow(3500, v);
export const lfoHz = v => 0.08 * Math.pow(2, 8.3 * v);
export const tuneSemis = v => 0.3 * v + 6.7 * v * v * v; // fine around the centre

const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);
const satGain = x => { const a = x < 0 ? -x : x; return a > 3 ? 1 / a : (27 + x * x) / (27 + 9 * x * x); }; // tanh(x)/x

function blep(t, d) {
  if (t < d) { t /= d; return t + t - t * t - 1; }
  if (t > 1 - d) { t = (t - 1) / d; return t * t + t + t + 1; }
  return 0;
}

export class Glod {
  constructor(sampleRate, seed = 22222) {
    this.sr = sampleRate; this.fs = sampleRate * 2; this.seed = seed;
    this.p = { ...DEFAULTS };
    this.sm = { ...DEFAULTS };
    this.osc = PARTS.map((part, i) => ({
      ...part, ph: i * .31, inc: 0, jit: 1, slow: 0, mid: 0, pit: 48, note: 48, held: 0, kill: 1, gain: 0, amp: 0, stamp: 0, table: null,
      on: `o${i + 1}on`, oct: `o${i + 1}oct`, wav: `o${i + 1}wav`, tun: `o${i + 1}tun`, lvl: `o${i + 1}lvl`
    }));
    this.held = new Int16Array(MAX_HELD); this.heldCount = 0; this.last = 0; this.clock = 0;
    this.common = 0; this.fdrift = 0; this.pwd = 0;
    this.bend = 0; this.bendS = 0; this.accent = 0; this.accentS = 0;
    this.env = 0; this.stage = OFF; this.ca = this.cd = this.cr = .01; this.tol = 1;
    this.lph = 0; this.lrnd = 0; this.lfo = 0;
    this.s1 = this.s2 = this.s3 = this.s4 = 0; this.ul = 0; this.g = .01; this.dg = 0;
    this.res = 0; this.pre = 0; this.post = 0; this.vol = 0;
    this.hpx = this.hpy = 0; this.dcx = this.dcy = 0; this.tone = 0;
    this.pk0 = this.pk1 = this.pk2 = 0; this.hum = 0;
    this.waves = null; // designed waves, set by the engine
    this.tick = 0; this.t = 0; this.quick = { pitch: null, cut: null }; this.bent = 1;

    const c = (TAPS - 1) / 2; let sum = 0;
    this.h = new Float64Array(TAPS);
    for (let i = 0; i < TAPS; i++) {
      const x = i - c, w = .42 - .5 * Math.cos(2 * Math.PI * (i + .5) / TAPS) + .08 * Math.cos(4 * Math.PI * (i + .5) / TAPS);
      this.h[i] = (x === 0 ? .5 : Math.sin(Math.PI * x / 2) / (Math.PI * x)) * w; sum += this.h[i];
    }
    for (let i = 0; i < TAPS; i++) this.h[i] /= sum;
    this.buf = new Float64Array(TAPS * 2); this.bi = 0;
  }

  rnd() { // xorshift, -1..1
    let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648;
  }

  set(name, value) {
    if (name === 'bend') this.bend = value;
    else if (name in DEFAULTS && Number.isFinite(value)) this.p[name] = value;
  }

  quickFor(name) { return name === 'pitch' ? { at: this.quick, key: 'pitch', as: 'pitch' } : name === 'cut' ? { at: this.quick, key: 'cut', as: 10 } : null; } // knobs that can follow a wave at every sample

  /* The pitch that sounds, glide and bend included: the last note, or the lowest one of a chord */
  sounding() {
    let low = this.osc[0]; if (this.isPoly()) for (const o of this.osc) if (o.held && (!low.held || o.note < low.note)) low = o;
    return low.pit + this.bendS * 2;
  }

  // Held notes, oldest first
  dropHeld(note) {
    let k = 0;
    for (let i = 0; i < this.heldCount; i++) if (this.held[i] !== note) this.held[k++] = this.held[i];
    this.heldCount = k;
  }
  pushHeld(note) {
    if (this.heldCount === MAX_HELD) this.dropHeld(this.held[0]);
    this.held[this.heldCount++] = note;
  }

  isPoly() { return this.p.mode === POLY || this.p.mode === POLY_RING; }

  // Which oscillator takes a new note: one already on it, else the longest unused, else the oldest.
  pickOscillator(note) {
    const O = this.osc, p = this.p, noneOn = !(p.o1on || p.o2on || p.o3on);
    let free = null, oldest = null;
    for (let i = 0; i < 3; i++) {
      const o = O[i];
      if (!noneOn && !p[o.on]) continue; // muted oscillators take no notes
      if (o.held && o.note === note) return o;
      if (!o.held && (!free || o.stamp < free.stamp)) free = o;
      if (!oldest || o.stamp < oldest.stamp) oldest = o;
    }
    return free || oldest;
  }

  noteOn(note, accent = 0) {
    this.accent = accent;
    const O = this.osc, fresh = this.heldCount === 0;
    this.dropHeld(note); this.pushHeld(note); this.clock++;
    if (this.isPoly()) {
      if (fresh) for (let i = 0; i < 3; i++) { O[i].held = 0; O[i].kill = 1; }
      const o = this.pickOscillator(note);
      o.note = note; o.held = 1; o.kill = 0; o.stamp = this.clock;
      if (this.p.mode === POLY_RING) for (let i = 0; i < 3; i++) if (!O[i].held) O[i].note = note; // ring needs a partner
    } else for (let i = 0; i < 3; i++) { O[i].note = note; O[i].held = 1; O[i].kill = 0; }
    this.last = note; this.stage = ATTACK;
    this.tol = 1 + this.rnd() * .035 * this.p.age; // the envelope capacitor never charges twice alike
  }

  noteOff(note) {
    const O = this.osc;
    this.dropHeld(note);
    if (this.isPoly()) { for (let i = 0; i < 3; i++) if (O[i].held && O[i].note === note) O[i].held = 0; }
    else if (this.heldCount) { const k = this.held[this.heldCount - 1]; for (let i = 0; i < 3; i++) O[i].note = k; this.last = k; }
    else for (let i = 0; i < 3; i++) O[i].held = 0;
    if (!this.heldCount) this.stage = RELEASE;
  }

  allNotesOff() {
    this.heldCount = 0; this.stage = RELEASE;
    for (let i = 0; i < 3; i++) this.osc[i].held = 0;
  }

  control() {
    const dt = CR / this.sr, m = this.sm, p = this.p, O = this.osc, R = Math.sqrt(dt); this.t += dt;
    for (let i = 0; i < SMOOTHED.length; i++) { const k = SMOOTHED[i]; m[k] += (p[k] - m[k]) * .07; }
    const age = p.age, A = .06 + age * age * 1.4, mode = p.mode;

    // LFO
    this.lph += lfoHz(p.rate) * dt;
    if (this.lph >= 1) { this.lph -= 1; this.lrnd = this.rnd(); }
    const x = this.lph;
    const own = p.lwav >= FIRST ? this.waves?.slow(p.lwav) : null, w = own ? read(own, x) : p.lwav === 0 || p.lwav >= FIRST ? 1 - 4 * Math.abs(x - .5) : p.lwav === 1 ? 1 - 2 * x : p.lwav === 2 ? (x < .5 ? 1 : -1) : this.lrnd;
    this.lfo += (w - this.lfo) * .35; // the edges are never vertical
    const mod = this.lfo * m.depth;

    // Envelope timing
    this.ca = 1 - Math.exp(-1.6 / (this.sr * attackTime(p.atk) * this.tol));
    this.cd = 1 - Math.exp(-3 / (this.sr * decayTime(p.dec) * this.tol));
    this.cr = p.rel ? this.cd : 1 - Math.exp(-1 / (this.sr * .006));

    // Shared supply drift, then each oscillator's own
    this.common += -this.common * dt / 11 + this.rnd() * R * .5;
    this.fdrift += -this.fdrift * dt / 3 + this.rnd() * R * .03;
    this.pwd += -this.pwd * dt / 5 + this.rnd() * R * .02;
    this.bendS += (this.bend - this.bendS) * .05;
    this.accentS += (this.accent - this.accentS) * .3; // an accent opens the filter and lifts the level
    const warm = Math.exp(-this.t / 28), any = this.heldCount > 0;
    const gl = p.glide < .01 ? 0 : .004 + p.glide * p.glide * .5;
    for (let i = 0; i < 3; i++) {
      const o = O[i];
      o.slow += -o.slow * dt / 7 + this.rnd() * R * 1.5;
      o.mid += -o.mid * dt / .4 + this.rnd() * R * 2.4;
      o.pit += (o.note - o.pit) * (gl ? 1 - Math.exp(-dt / (gl * o.rc)) : 1);
      const cents = A * (o.off + o.slow + o.mid + this.common + (o.note - 57) * o.scale * 2 + o.warm * warm * .8);
      const interval = i < 2 ? 0 : mode === OCTAVE ? 12 : mode === FIFTH ? 7 : 0;
      const semi = o.pit + (p[o.oct] - 2) * 12 + tuneSemis(m[o.tun]) + interval + this.bendS * 2
        + (p.lpit ? mod * Math.abs(m.depth) * 12 : 0) + cents / 100;
      let hz = 440 * Math.pow(2, (semi - 69) / 12);
      // Neighbours tug at each other through the supply and nearly lock when close in pitch
      const nb = O[(i + 1) % 3]; hz += .16 * age * Math.sin(6.2832 * (nb.ph - o.ph));
      o.inc = Math.min(.45, hz / this.fs); o.table = p[o.wav] >= FIRST ? this.waves?.pick(p[o.wav], o.inc) || null : null;
      // Per-oscillator gate, only heard in the polyphonic modes
      let tg = 1, c = .15;
      if (mode === POLY || mode === POLY_RING) {
        if (o.held) tg = 1;
        else if (o.kill && mode === POLY) tg = 0;
        else if (any && mode === POLY) { tg = 0; c = p.rel ? 1 - Math.exp(-3 * dt / decayTime(p.dec)) : .06; }
        else tg = o.gain;
      }
      o.gain += (tg - o.gain) * c;
      o.amp = o.gain * m[o.lvl] * (p[o.on] ? 1 : 0);
    }

    // Filter cutoff in octaves above 16 Hz
    const oct = 10 * m.cut + m.cont * this.env * 8 + m.trk * ((O[0].held || !any ? O[0].pit : this.last || 60) - 60) / 12
      + (p.lflt ? mod * 3.5 : 0) + this.fdrift * (.2 + age * 2) - .12 * age * warm + 1.1 * this.accentS;
    const fc = Math.max(12, Math.min(20500, 16 * Math.pow(2, oct)));
    this.dg = (Math.tan(Math.PI * fc / this.fs) - this.g) / CR;
    this.res = 4.4 * Math.pow(m.emp, .85);
    this.pre = .32 * Math.pow(16, m.drv); this.post = 1.5 / Math.pow(this.pre / .32, .37);
    this.vol = m.vol * m.vol * 2.1 * (1 + .4 * this.accentS);
  }

  wave(o, w, bend, d) {
    const t = o.ph; if (w >= FIRST) { if (o.table) return read(o.table, t); w = 0; }
    if (w < 3) {
      const u = 2 * t - 1, tri = 1 - 2 * Math.abs(u), saw = u - blep(t, d) + bend * (1 - u * u); // capacitor charge is slightly curved
      return w === 0 ? tri * 1.05 + (t < 2 * d ? .05 * bend * 8 : 0) : w === 1 ? .55 * tri + .5 * saw : saw * .92;
    }
    const pw = (w === 3 ? .485 : w === 4 ? .3 : .13) + this.pwd * bend; let t2 = t - pw; if (t2 < 0) t2 += 1;
    return ((t < pw ? 1 : -1) + blep(t, d) - blep(t2, d) - (2 * pw - 1)) * .72;
  }

  // One oscillator, one oversampled step
  voice(o, bend, age) {
    const inc = this.bent === 1 ? o.inc : Math.max(-.45, Math.min(.45, o.inc * this.bent)); o.ph += inc * o.jit;
    if (o.ph >= 1) { o.ph -= 1; o.jit = 1 + this.rnd() * .0011 * age; } // each cycle is a hair longer or shorter
    else if (o.ph < 0) o.ph += 1; // bent so far that it runs backwards
    return o.amp > .0002 ? this.wave(o, this.p[o.wav], bend, Math.abs(inc)) * o.amp : 0;
  }

  render(out, n) {
    const { pitch, cut } = this.quick, p = this.p, h = this.h, buf = this.buf, o1 = this.osc[0], o2 = this.osc[1], o3 = this.osc[2];
    for (let i = 0; i < n; i++) {
      if (--this.tick <= 0) { this.tick = CR; this.control(); }
      const age = p.age, bend = .015 + .1 * age, ring = p.mode >= RING, open = cut ? cut[i] : 1; this.bent = pitch ? pitch[i] : 1;

      if (this.stage === ATTACK) { this.env += (1.25 - this.env) * this.ca; if (this.env >= 1) { this.env = 1; this.stage = DECAY; } }
      else if (this.stage === DECAY) this.env += (this.sm.sus - this.env) * this.cd;
      else this.env -= this.env * this.cr;
      if (this.env < SILENT) this.env = 0;

      const nz = this.rnd(); let ns = nz;
      if (p.pink) {
        this.pk0 += (nz - this.pk0) * .004; this.pk1 += (nz - this.pk1) * .04; this.pk2 += (nz - this.pk2) * .35;
        ns = this.pk0 * 9 + this.pk1 * 2.6 + this.pk2 * .7;
      }

      for (let s = 0; s < 2; s++) {
        const a = this.voice(o1, bend, age), b = this.voice(o2, bend, age), c = this.voice(o3, bend, age);
        let x = ring ? (a * b + b * c + c * a) * 1.5 : a + b + c;
        x += ns * this.sm.noise * this.sm.noise * 1.4;
        this.hpy = this.hpy * .9993 + x - this.hpx; this.hpx = x; // coupling capacitor: square waves droop
        // Mixer overdrive, a little lopsided so even harmonics appear
        const v = sat(this.hpy * this.pre + .14 * this.pre * .4) * 1.5 - sat(.14 * this.pre * .4) * 1.5 + nz * .00004;
        // Ladder: four one-pole stages with tanh pairs and a feedback loop solved without a unit delay
        this.g += this.dg * .5; const g = cut ? Math.min(.8, this.g * open) : this.g, r = this.res;
        const a0 = satGain(this.ul), a1 = satGain(this.s1), a2 = satGain(this.s2), a3 = satGain(this.s3), a4 = satGain(this.s4);
        const d1 = 1 / (1 + g * a1), d2 = 1 / (1 + g * a2), d3 = 1 / (1 + g * a3), d4 = 1 / (1 + g * a4);
        const b1 = g * a0 * d1, c1 = this.s1 * d1, b2 = g * a1 * d2, c2 = this.s2 * d2, b3 = g * a2 * d3, c3 = this.s3 * d3, b4 = g * a3 * d4, c4 = this.s4 * d4;
        const G = b1 * b2 * b3 * b4, S = ((c1 * b2 + c2) * b3 + c3) * b4 + c4;
        const u = (v - r * S) / (1 + r * G);
        const y1 = b1 * u + c1, y2 = b2 * y1 + c2, y3 = b3 * y2 + c3, y4 = b4 * y3 + c4;
        this.s1 = 2 * y1 - this.s1; this.s2 = 2 * y2 - this.s2; this.s3 = 2 * y3 - this.s3; this.s4 = 2 * y4 - this.s4; this.ul = u;
        const e = this.env, vca = sat((y4 * (1 + r * .22) + .05 * age) * e * this.post * .8) - .04 * age * e * this.post * .8;
        this.bi = (this.bi + TAPS - 1) % TAPS; buf[this.bi] = buf[this.bi + TAPS] = vca;
      }

      let y = 0; for (let j = 0, b = this.bi; j < TAPS; j++) y += buf[b + j] * h[j];
      this.tone += (y - this.tone) * .86; y = this.tone;
      this.hum += 6.28318 * 50 / this.sr; if (this.hum > 6.28318) this.hum -= 6.28318;
      y += age * (nz * .00022 + Math.sin(2 * this.hum) * .00012 + Math.sin(this.hum) * .00008); // hiss and mains
      this.dcy = this.dcy * .9985 + y - this.dcx; this.dcx = y;
      out[i] = sat(this.dcy * this.vol * 1.1) * .92;
    }
  }
}

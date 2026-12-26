/* Plåt: one voice, bright and metallic. Two oscillators bend each other, a folder adds harmonics where other
   synths take them away, and a gate closes level and brightness together, the way a struck sheet of metal dies out.
   Runs at twice the sample rate. Same contract as every instrument; nothing here allocates after the constructor. */
import { FIRST, read } from '../waves.js';

const CR = 16, TAPS = 47, MAX_HELD = 16, SILENT = 1e-7;
const ATTACK = 0, DECAY = 1, RELEASE = 2;

export const DEFAULTS = {
  wav: 0, shape: 0, ratio: 3, tune2: .05, bend2: .2, mix: 0, ring: 0, fold: .35, lean: .1, cont: .4, fdec: .45,
  tone: .75, body: .5, atk: 0, dec: .55, sus: .2, rel: .4, glide: 0,
  rate: .45, lfold: 0, lbend: 0, lpit: 0, noise: 0, vol: .7, age: .4
};
const SMOOTHED = ['shape', 'tune2', 'bend2', 'mix', 'ring', 'fold', 'lean', 'cont', 'tone', 'body', 'sus', 'lfold', 'lbend', 'lpit', 'noise', 'vol'];
export const RATIOS = [.5, 1, 1.5, 2, 3, 3.51, 5.19, 7.07];
export const attackTime = v => .0012 * Math.pow(2200, v);
export const decayTime = v => .015 * Math.pow(600, v);
export const lfoHz = v => .07 * Math.pow(2, 7.6 * v);
export const detune = v => .25 * v + 1.75 * v * v * v; // semitones

const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);

export class Fold {
  constructor(sampleRate, seed = 40961) {
    this.sr = sampleRate; this.fs = sampleRate * 2; this.seed = seed; this.p = { ...DEFAULTS }; this.sm = { ...DEFAULTS };
    this.held = new Int16Array(MAX_HELD); this.count = 0; this.note = 48; this.pitch = 48; this.bend = this.bendS = 0; this.accent = this.accentS = 0;
    this.stage = RELEASE; this.env = 0; this.fenv = 0; this.rise = false; this.a = this.d = this.r = this.f = .01; this.tol = 1;
    this.ph1 = 0; this.ph2 = .3; this.inc1 = this.inc2 = .001; this.lph = 0; this.lfo = 0; this.drift1 = this.drift2 = 0;
    this.k = 1; this.dk = 0; this.fm = 0; this.dfm = 0; this.trim = 1; this.lean = 0; this.g = .1; this.dg = 0; this.s1 = this.s2 = 0; this.hx = this.hy = 0; this.dcx = this.dcy = 0; this.tick = 0; this.level = 0; this.waves = null; this.table = null; // designed waves, set by the engine, and the one that is folded
    const c = (TAPS - 1) / 2; let sum = 0; this.h = new Float64Array(TAPS); // half-band filter for the step down to the normal rate
    for (let i = 0; i < TAPS; i++) { const x = i - c, w = .42 - .5 * Math.cos(2 * Math.PI * (i + .5) / TAPS) + .08 * Math.cos(4 * Math.PI * (i + .5) / TAPS); this.h[i] = (x === 0 ? .5 : Math.sin(Math.PI * x / 2) / (Math.PI * x)) * w; sum += this.h[i]; }
    for (let i = 0; i < TAPS; i++) this.h[i] /= sum;
    this.buf = new Float64Array(TAPS * 2); this.bi = 0; this.quick = { pitch: null, tone: null };
  }
  rnd() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648; }
  set(name, value) { if (!Number.isFinite(value)) return; if (name === 'bend') this.bend = value; else if (name in DEFAULTS) this.p[name] = value; }

  quickFor(name) { return name === 'pitch' ? { at: this.quick, key: 'pitch', as: 'pitch' } : name === 'tone' ? { at: this.quick, key: 'tone', as: 10 } : null; } // knobs that can follow a wave at every sample

  sounding() { return this.pitch + this.bendS * 2; } // glide and bend included
  drop(note) { let k = 0; for (let i = 0; i < this.count; i++) if (this.held[i] !== note) this.held[k++] = this.held[i]; this.count = k; }
  noteOn(note, accent = 0) {
    this.drop(note); if (this.count === MAX_HELD) this.drop(this.held[0]); this.held[this.count++] = note;
    if (this.env === 0) { this.pitch = this.p.glide > .01 ? this.pitch : note; }
    this.note = note; this.accent = accent; this.stage = ATTACK; this.rise = true; this.tol = 1 + this.rnd() * .05 * this.p.age;
  }
  noteOff(note) { this.drop(note); if (this.count) this.note = this.held[this.count - 1]; else this.stage = RELEASE; }
  allNotesOff() { this.count = 0; this.stage = RELEASE; }

  control() {
    const p = this.p, m = this.sm, dt = CR / this.sr, R = Math.sqrt(dt), age = p.age;
    for (let i = 0; i < SMOOTHED.length; i++) { const k = SMOOTHED[i]; m[k] += (p[k] - m[k]) * .07; }
    this.lph += lfoHz(p.rate) * dt; if (this.lph >= 1) this.lph -= 1; this.lfo = 1 - 4 * Math.abs(this.lph - .5);
    this.drift1 += -this.drift1 * dt / 6 + this.rnd() * R * 1.6; this.drift2 += -this.drift2 * dt / 6 + this.rnd() * R * 1.6;
    this.bendS += (this.bend - this.bendS) * .05; this.accentS += (this.accent - this.accentS) * .3;
    const gl = p.glide < .01 ? 1 : 1 - Math.exp(-dt / (.004 + p.glide * p.glide * .4)); this.pitch += (this.note - this.pitch) * gl;
    const A = (.1 + age * 1.5) / 100, semi = this.pitch + this.bendS * 2 + m.lpit * m.lpit * this.lfo * 6, hz = 440 * Math.pow(2, (semi + this.drift1 * A - 69) / 12), ratio = RATIOS[Math.round(p.ratio)] || 1;
    this.inc1 = Math.min(.4, hz / this.fs); this.inc2 = Math.min(.4, hz * ratio * Math.pow(2, (detune(m.tune2) + this.drift2 * A) / 12) / this.fs);
    // How far things may be bent before the harmonics would pass the top of the range and come back as noise
    const room = .3 / this.inc1, e = this.fenv, bend = Math.max(0, m.bend2 + m.lbend * this.lfo * .4) * (1 - .6 * m.cont + 1.1 * m.cont * e);
    const fm = Math.min(5 * bend * bend, room / (2 * ratio + 2)), fold = Math.max(0, m.fold + m.cont * e * .75 + m.lfold * this.lfo * .4 + .1 * this.accentS), k = Math.min(.8 + 9 * fold * fold + 1.6 * fold, Math.max(.8, room / (1 + fm)));
    this.table = p.wav >= FIRST ? this.waves?.pick(p.wav, this.inc1 * (1 + fm) * Math.max(1, k * .6)) || null : null; // the more it is bent and folded, the fewer harmonics it brings along
    this.dk = (k - this.k) / (CR * 2); this.dfm = (fm - this.fm) / (CR * 2); this.lean += (m.lean * 1.2 - this.lean) * .2;
    const open = 10 * m.tone + 1.2 * this.accentS + (this.note - 60) / 24, shut = m.body * 6.5 * (1 - Math.pow(Math.max(this.env, 1e-4), .35));
    const g = Math.tan(Math.PI * Math.max(25, Math.min(20000, 16 * Math.pow(2, open - shut))) / this.fs); this.dg = (g - this.g) / (CR * 2);
    this.a = 1 - Math.exp(-1.6 / (this.sr * attackTime(p.atk) * this.tol)); this.d = 1 - Math.exp(-3 / (this.sr * decayTime(p.dec) * this.tol)); this.r = 1 - Math.exp(-3 / (this.sr * decayTime(p.rel) * .8 * this.tol)); this.f = 1 - Math.exp(-3 / (this.sr * decayTime(p.fdec) * this.tol));
    this.level = m.vol * m.vol * 1.25 * (1 + .35 * this.accentS);
  }

  render(out, n) {
    const m = this.sm, { h, buf } = this, { pitch, tone } = this.quick, TAU = 2 * Math.PI;
    for (let i = 0; i < n; i++) {
      const bent = pitch ? pitch[i] : 1;
      if (--this.tick <= 0) { this.tick = CR; this.control(); }
      if (this.stage === ATTACK) { this.env += (1.25 - this.env) * this.a; if (this.env >= 1) { this.env = 1; this.stage = DECAY; } } else if (this.stage === DECAY) this.env += (m.sus - this.env) * this.d; else { this.env -= this.env * this.r; if (this.env < SILENT) this.env = 0; }
      if (this.rise) { this.fenv += (1.25 - this.fenv) * this.a; if (this.fenv >= 1) { this.fenv = 1; this.rise = false; } } else this.fenv -= this.fenv * this.f;
      if (this.env === 0 && this.stage === RELEASE) { buf[this.bi = (this.bi + TAPS - 1) % TAPS] = 0; buf[this.bi + TAPS] = 0; buf[this.bi = (this.bi + TAPS - 1) % TAPS] = 0; buf[this.bi + TAPS] = 0; }
      else for (let s = 0; s < 2; s++) {
        this.k += this.dk; this.fm += this.dfm; this.g += this.dg;
        this.ph2 += pitch ? Math.max(-.45, Math.min(.45, this.inc2 * bent)) : this.inc2; if (this.ph2 >= 1) this.ph2 -= 1; else if (this.ph2 < 0) this.ph2 += 1; this.ph1 += pitch ? Math.max(-.45, Math.min(.45, this.inc1 * bent)) : this.inc1; if (this.ph1 >= 1) this.ph1 -= 1; else if (this.ph1 < 0) this.ph1 += 1;
        const two = Math.sin(TAU * this.ph2); let t = this.ph1 + this.fm * two / TAU; t -= Math.floor(t);
        let one; const { table } = this;
        if (table) { const half = .5 - .42 * m.shape; one = read(table, t < half ? .5 * t / half : .5 + .5 * (t - half) / (1 - half)); } // on a designed wave Shape squeezes its first half together
        else { const sine = Math.sin(TAU * t); one = sine + ((1 - 4 * Math.abs(((t + .25) % 1) - .5)) * -1 - sine) * m.shape; }
        let x = one * (1 - .5 * m.mix) + two * m.mix * .8; x += (one * two * 1.4 - x) * m.ring;
        const k = this.k, y = Math.sin(k * (x + this.lean)) / (k < 1.5708 ? Math.sin(k) : 1) + m.noise * m.noise * this.rnd() * .7;
        this.hy = this.hy * .9985 + y - this.hx; this.hx = y; // leaning to one side leaves an offset, which is taken away here
        const g = tone ? Math.min(.8, this.g * tone[i]) : this.g, D = 1 / (1 + g * (g + 1.25)), hp = (this.hy - (g + 1.25) * this.s1 - this.s2) * D, bp = g * hp + this.s1; this.s1 = g * hp + bp; const lp = g * bp + this.s2; this.s2 = g * bp + lp;
        this.bi = (this.bi + TAPS - 1) % TAPS; buf[this.bi] = buf[this.bi + TAPS] = lp * this.env;
      }
      let y = 0; for (let j = 0, b = this.bi; j < TAPS; j++) y += buf[b + j] * h[j];
      this.dcy = this.dcy * .998 + y - this.dcx; this.dcx = y; out[i] = sat(this.dcy * this.level);
    }
  }
}

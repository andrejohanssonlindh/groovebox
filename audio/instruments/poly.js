/* Kör: four voices for chords. Two oscillators, a square an octave down, noise, a four-stage filter and two
   envelopes in every voice, then a chorus made of two short delay lines.
   No two voices are built quite alike: tuning, filter, envelope times and vibrato all differ a little, more so with age.
   Same contract as every instrument, in stereo: render(left, n, right). Nothing here allocates after the constructor. */
import { FIRST, read } from '../waves.js';

const CR = 16, VOICES = 4, SILENT = 1e-5, LINE = 1024;
const IDLE = 0, ATTACK = 1, DECAY = 2, RELEASE = 3;

export const DEFAULTS = {
  w1: 0, w2: 0, oct2: 1, tune2: .12, mix: .5, width: .5, sub: 0, noise: 0,
  cut: .55, res: .15, cont: .3, fdec: .5, trk: .5, thin: .1,
  atk: .1, dec: .6, sus: .7, rel: .45,
  rate: .45, pwm: .2, lflt: 0, lpit: 0, chorus: 1, spread: .5, strum: 0, vol: .7, age: .4
};
const SMOOTHED = ['tune2', 'mix', 'width', 'sub', 'noise', 'cut', 'res', 'cont', 'trk', 'thin', 'sus', 'pwm', 'lflt', 'lpit', 'spread', 'vol'];
export const attackTime = v => .002 * Math.pow(2500, v);
export const decayTime = v => .02 * Math.pow(600, v);
export const lfoHz = v => .06 * Math.pow(2, 7.4 * v);
export const detune = v => .25 * v + 6.75 * v * v * v; // semitones, fine around the centre

const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);
function blep(t, d) { // rounds the corner of a jump, so it does not alias
  if (t < d) { t /= d; return t + t - t * t - 1; }
  if (t > 1 - d) { t = (t - 1) / d; return t * t + t + t + 1; }
  return 0;
}
// cents, filter octaves, envelope time, vibrato speed
const PARTS = [[-1.8, .05, 1.04, 1], [2.3, -.07, .95, 1.07], [.9, .09, 1.07, .94], [-2.9, -.03, .97, 1.12]];

export class Poly {
  constructor(sampleRate, seed = 91193) {
    this.sr = sampleRate; this.seed = seed; this.stereo = true; this.p = { ...DEFAULTS }; this.sm = { ...DEFAULTS };
    this.voices = PARTS.map(([cents, filter, time, lfo], i) => ({
      cents, filter, time, lfo, side: i % 2 ? 1 : -1, reach: i < 2 ? 1 : .45, note: 60, held: false, wait: 0, off: -1, stamp: 0, accent: 0,
      stage: IDLE, env: 0, fenv: 0, ph1: i * .23, ph2: i * .41, phs: i * .1, inc1: .01, inc2: .01, incs: .005, lph: i * .27, lval: 0, drift: 0, fdrift: 0,
      g: .1, dg: 0, pw: .5, s1: 0, s2: 0, s3: 0, s4: 0, hp: 0, a: 0, d: 0, r: 0, f: 0, gl: .5, gr: .5, idle: true
    }));
    this.waves = null; // designed waves, set by the engine
    this.clock = 0; this.bend = this.bendS = 0; this.tick = 0; this.since = 1e9; this.order = 0;
    this.line = [new Float32Array(LINE), new Float32Array(LINE)]; this.at = 0; this.cph1 = 0; this.cph2 = .3; this.wet = 0; this.deep1 = this.deep2 = 0; this.wl = this.wr = 0; this.lowest = 60; this.quick = { pitch: null, cut: null };
  }
  rnd() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648; }
  set(name, value) { if (!Number.isFinite(value)) return; if (name === 'bend') this.bend = value; else if (name in DEFAULTS) this.p[name] = value; }

  quickFor(name) { return name === 'pitch' ? { at: this.quick, key: 'pitch', as: 'pitch' } : name === 'cut' ? { at: this.quick, key: 'cut', as: 10 } : null; } // knobs that can follow a wave at every sample

  /* The lowest note held, or the last one that was, with its bend */
  sounding() { let low = 0; for (const v of this.voices) if (v.held && (!low || v.note < low)) low = v.note; if (low) this.lowest = low; return this.lowest + this.bendS * 2; }
  noteOn(note, accent = 0) {
    let v = null, best = Infinity;
    for (let i = 0; i < VOICES; i++) { // the voice already on this note, else a silent one, else one fading, else the oldest
      const x = this.voices[i]; if (x.stage !== IDLE && x.note === note) { v = x; break; }
      const rank = (x.stage === IDLE ? 0 : x.held ? 2e9 : 1e9) + x.stamp; if (rank < best) { best = rank; v = x; }
    }
    if (this.since > this.sr * .012) this.order = 0; else this.order++; // notes this close together are one chord
    this.since = 0;
    v.note = note; v.held = true; v.accent = accent; v.stamp = ++this.clock; v.off = -1; v.wait = Math.round(this.order * this.p.strum * this.p.strum * .12 * this.sr);
    if (v.idle) { v.s1 = v.s2 = v.s3 = v.s4 = v.hp = 0; v.idle = false; v.fresh = true; }
    if (v.stage === IDLE || v.stage === RELEASE || !v.wait) v.stage = v.wait ? (v.env > 0 ? RELEASE : IDLE) : ATTACK;
    if (!v.wait) v.fenvUp = true;
  }
  noteOff(note) { for (let i = 0; i < VOICES; i++) { const v = this.voices[i]; if (v.held && v.note === note) { v.held = false; if (v.wait > 0) v.off = v.wait + Math.round(this.sr * .03); else v.stage = RELEASE; } } }
  allNotesOff() { for (let i = 0; i < VOICES; i++) { const v = this.voices[i]; v.held = false; v.wait = 0; v.off = -1; if (v.stage !== IDLE) v.stage = RELEASE; else v.idle = true; } }

  control() {
    const p = this.p, m = this.sm, sr = this.sr, dt = CR / sr, R = Math.sqrt(dt), age = p.age;
    for (let i = 0; i < SMOOTHED.length; i++) { const k = SMOOTHED[i]; m[k] += (p[k] - m[k]) * .07; }
    this.bendS += (this.bend - this.bendS) * .05;
    const hz = lfoHz(p.rate), k = 3.7 * m.res; this.k = k; this.lift = 1 + .35 * k;
    this.hpc = 1 - Math.exp(-2 * Math.PI * 18 * Math.pow(45, m.thin) / sr);
    this.o1 = Math.cos(m.mix * Math.PI / 2) * .8; this.o2 = Math.sin(m.mix * Math.PI / 2) * .8; this.level = m.vol * m.vol * .95;
    for (let i = 0; i < VOICES; i++) {
      const v = this.voices[i]; if (v.idle) continue;
      v.drift += -v.drift * dt / 5 + this.rnd() * R * 1.4; v.fdrift += -v.fdrift * dt / 3 + this.rnd() * R * .03;
      v.lph += hz * (1 + (v.lfo - 1) * (.2 + age)) * dt; if (v.lph >= 1) v.lph -= 1; v.lval = 1 - 4 * Math.abs(v.lph - .5);
      const semi = v.note + this.bendS * 2 + m.lpit * m.lpit * v.lval * 1.5 + (v.cents + v.drift) * (.15 + age * 1.6) / 100, f = 440 * Math.pow(2, (semi - 69) / 12) / sr;
      v.inc1 = Math.min(.45, f); v.inc2 = Math.min(.45, f * Math.pow(2, detune(m.tune2) / 12 + p.oct2 - 1)); v.incs = v.inc1 * .5;
      v.pw = Math.max(.06, Math.min(.94, .5 - .42 * Math.abs(m.width - .5) * 2 + m.pwm * v.lval * .36));
      const oct = 10 * m.cut + m.cont * v.fenv * 6 + m.trk * (v.note - 60) / 12 + m.lflt * v.lval * 2 + (v.filter + v.fdrift) * (.3 + age * 1.5) + .8 * v.accent;
      const g = Math.tan(Math.PI * Math.max(20, Math.min(sr * .42, 16 * Math.pow(2, oct))) / sr); if (v.fresh) { v.g = g; v.fresh = false; } v.dg = (g - v.g) / CR;
      const t = 1 + (v.time - 1) * (.3 + age);
      v.a = 1 - Math.exp(-1.6 / (sr * attackTime(p.atk) * t)); v.d = 1 - Math.exp(-3 / (sr * decayTime(p.dec) * t)); v.r = 1 - Math.exp(-3 / (sr * decayTime(p.rel) * .8 * t)); v.f = 1 - Math.exp(-3 / (sr * decayTime(p.fdec) * t));
      const pan = Math.PI / 4 * (1 + v.side * v.reach * m.spread * .85); v.gl += (Math.cos(pan) - v.gl) * .1; v.gr += (Math.sin(pan) - v.gr) * .1;
    }
    const c = Math.round(p.chorus), slow = c === 1 || c === 3 ? 1 : 0, fast = c >= 2 ? 1 : 0;
    this.wet += ((c ? .62 : 0) - this.wet) * .01; this.deep1 += (slow * .0017 * sr - this.deep1) * .01; this.deep2 += (fast * (slow ? .0005 : .0009) * sr - this.deep2) * .01;
    this.c1 = .47 / sr; this.c2 = (slow ? 4.9 : .93) / sr;
  }

  render(left, n, right) {
    left.fill(0); right.fill(0);
    const p = this.p, m = this.sm, { pitch, cut } = this.quick, within = x => Math.max(-.45, Math.min(.45, x));
    for (let from = 0; from < n;) {
      if (this.tick <= 0) { this.tick = CR; this.control(); }
      const to = Math.min(n, from + this.tick), w1 = p.w1 >= FIRST ? 0 : p.w1, w2 = p.w2 >= FIRST ? 0 : p.w2, { k, lift, hpc, o1, o2, level } = this, sub = m.sub * .7, noise = m.noise * m.noise * .8;
      for (let i = 0; i < VOICES; i++) {
        const v = this.voices[i]; if (v.idle) continue;
        const loud = level * (1 + .3 * v.accent), sus = m.sus, t1 = p.w1 >= FIRST ? this.waves?.pick(p.w1, v.inc1) : null, t2 = p.w2 >= FIRST ? this.waves?.pick(p.w2, v.inc2) : null; let { ph1, ph2, phs, s1, s2, s3, s4, g, env, fenv, hp } = v;
        for (let j = from; j < to; j++) {
          if (v.wait > 0 && --v.wait === 0) { v.stage = ATTACK; v.fenvUp = true; }
          if (v.off > 0 && --v.off === 0) { v.off = -1; v.stage = RELEASE; }
          if (v.stage === ATTACK) { env += (1.25 - env) * v.a; if (env >= 1) { env = 1; v.stage = DECAY; } } else if (v.stage === DECAY) env += (sus - env) * v.d; else if (v.stage === RELEASE) env -= env * v.r;
          if (v.fenvUp) { fenv += (1.25 - fenv) * v.a; if (fenv >= 1) { fenv = 1; v.fenvUp = false; } } else fenv -= fenv * v.f;
          let d1 = v.inc1, d2 = v.inc2, ds = v.incs; if (pitch) { d1 = within(d1 * pitch[j]); d2 = within(d2 * pitch[j]); ds = within(ds * pitch[j]); }
          ph1 += d1; if (ph1 >= 1) ph1 -= 1; ph2 += d2; if (ph2 >= 1) ph2 -= 1; phs += ds; if (phs >= 1) phs -= 1;
          if (pitch) { if (ph1 < 0) ph1 += 1; if (ph2 < 0) ph2 += 1; if (phs < 0) phs += 1; d1 = Math.abs(d1); d2 = Math.abs(d2); ds = Math.abs(ds); }
          let x = o1 * (t1 ? read(t1, ph1) : this.wave(w1, ph1, d1, v.pw)) + o2 * (t2 ? read(t2, ph2) : this.wave(w2, ph2, d2, v.pw));
          if (sub > .001) { let q = phs + .5; if (q >= 1) q -= 1; x += sub * ((phs < .5 ? 1 : -1) + blep(phs, ds) - blep(q, ds)) * .6; }
          if (noise > .0005) x += noise * this.rnd();
          hp += (x - hp) * hpc; x = (x - hp) * .55;
          g += v.dg; const gq = cut ? Math.min(3.9, g * cut[j]) : g, G = gq / (1 + gq), D = 1 / (1 + gq), G2 = G * G, S = (G2 * G * s1 + G2 * s2 + G * s3 + s4) * D, u = sat((x * lift - k * S) / (1 + k * G2 * G2)); // the whole loop solved at once, so resonance stays in tune
          let a = (u - s1) * G, y = a + s1; s1 = y + a; a = (y - s2) * G; y = a + s2; s2 = y + a; a = (y - s3) * G; y = a + s3; s3 = y + a; a = (y - s4) * G; y = a + s4; s4 = y + a;
          const z = y * env * loud; left[j] += z * v.gl; right[j] += z * v.gr;
        }
        v.ph1 = ph1; v.ph2 = ph2; v.phs = phs; v.s1 = s1; v.s2 = s2; v.s3 = s3; v.s4 = s4; v.g = g; v.env = env; v.fenv = fenv; v.hp = hp;
        if (v.stage === RELEASE && env < SILENT && v.wait <= 0 && !v.held) { v.stage = IDLE; v.env = v.fenv = 0; v.idle = true; }
      }
      this.tick -= to - from; this.since += to - from; from = to;
    }
    this.thicken(left, right, n);
  }

  wave(w, t, d, pw) {
    if (w < .5) return (2 * t - 1 - blep(t, d)) * .9;
    if (w < 1.5) { let q = t - pw; if (q < 0) q += 1; return ((t < pw ? 1 : -1) + blep(t, d) - blep(q, d) - (2 * pw - 1)) * .7; }
    return (1 - 4 * Math.abs(t - .5)) * 1.05;
  }

  /* Two delay lines whose lengths swing against each other */
  thicken(left, right, n) {
    const [A, B] = this.line, base = .0042 * this.sr;
    for (let i = 0; i < n; i++) {
      const l = left[i], r = right[i], both = (l + r) * .5; A[this.at] = both * .7 + l * .3; B[this.at] = both * .7 + r * .3;
      if ((this.cph1 += this.c1) >= 1) this.cph1 -= 1; if ((this.cph2 += this.c2) >= 1) this.cph2 -= 1;
      const swing = this.deep1 * (1 - 4 * Math.abs(this.cph1 - .5)) + this.deep2 * (1 - 4 * Math.abs(this.cph2 - .5)), dry = 1 - .3 * this.wet;
      this.wl += (this.tap(A, base + swing) - this.wl) * .75; this.wr += (this.tap(B, base * 1.11 - swing) - this.wr) * .75;
      left[i] = l * dry + this.wl * this.wet; right[i] = r * dry + this.wr * this.wet; this.at = (this.at + 1) & (LINE - 1);
    }
  }
  tap(line, back) { const x = this.at - back, i = Math.floor(x), f = x - i; return line[i & (LINE - 1)] * (1 - f) + line[(i + 1) & (LINE - 1)] * f; }
}

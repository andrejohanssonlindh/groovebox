/* Eight synthesised drum sounds. Each sound is a note number, 0 to 7, in the order of SOUNDS.
   Same contract as every instrument: noteOn(note, accent), noteOff, set, allNotesOff, render.
   Controls are named by sound: `kick.tune`, `snare.decay` and so on. All are read when a drum is hit, so a hit keeps its sound while it rings. */
import { CHARACTERS, prepare, sat, tick } from './drum-characters.js';

export const SOUNDS = ['kick', 'snare', 'clap', 'closed', 'open', 'low', 'high', 'metal'];
export const OWN = { kick: 'punch', snare: 'wires', clap: 'spread', closed: 'grit', open: 'grit', low: 'bend', high: 'bend', metal: 'clang' };
/* Which character a drum has, and the knobs that shape it whatever its character. At these values they do nothing at all. */
export const SHAPE = { kind: 0, snap: 0, hold: 0, slide: 0, filter: 0, crush: 0 };
export const holdTime = v => .35 * v * v, softTime = v => .06 * v * v, slideSemis = v => 24 * v;
/* Up to the middle it takes away the top, above it the bottom */
export const filterHz = v => v < 0 ? 18000 * Math.pow(2, 7 * v) : 25 * Math.pow(2, 8 * v);
const KICK = 0, SNARE = 1, CLAP = 2, CLOSED = 3, OPEN = 4, LOW = 5, HIGH = 6, METAL = 7;
const QUIET = 1e-5;
const TAU = 2 * Math.PI;

// Partials of the hats and the metal, as ratios. Chosen by hand, none a simple fraction of another.
const RATIOS = new Float64Array([1, 1.347, 1.523, 1.791, 2.218, 2.707]);

function blep(t, d) {
  if (t < d) { t /= d; return t + t - t * t - 1; }
  if (t > 1 - d) { t = (t - 1) / d; return t * t + t + t + 1; }
  return 0;
}

// State variable filter; read low, band or high after run()
class Filter {
  constructor(sr) { this.sr = sr; this.a = this.b = 0; this.low = this.band = this.high = 0; this.tune(1000, .7); }
  tune(hz, q) { this.hz = hz; this.q = q; this.move(1); }
  /* Shifts it for a while, away from where it was tuned to */
  move(by) {
    const hz = this.hz * by, q = this.q, g = Math.tan(Math.PI * Math.min(hz, this.sr * .45) / this.sr);
    this.g = g; this.k = 1 / q; this.d = 1 / (1 + g * (g + this.k));
  }
  run(x) {
    this.high = (x - (this.g + this.k) * this.a - this.b) * this.d;
    this.band = this.g * this.high + this.a; this.a = this.g * this.high + this.band;
    this.low = this.g * this.band + this.b; this.b = this.g * this.band + this.low;
  }
}

class Voice {
  constructor(sr) {
    this.on = false; this.t = 0; this.gain = 0; this.amp = 0; this.fall = 0; this.amp2 = 0; this.fall2 = 0;
    this.sweep = 0; this.sweepFall = 0; this.hz = 100; this.shape = 0; this.own = 0;
    this.ph = 0; this.ph2 = 0; this.phases = new Float64Array(6);
    this.f1 = new Filter(sr); this.f2 = new Filter(sr);
    this.last = 0; this.residue = 0; this.choke = 1; this.dcx = this.dcy = 0;
    this.code = 0; this.hz0 = 100; this.wait = 0; this.count = 0; this.bits = 1; // code: which sound and which character
    this.soft = 0; this.click = 0; this.before = 0; this.slide = 0; this.slideFall = 0;
    this.f3 = new Filter(sr); this.pass = 0; this.every = 0; this.levels = 0; this.since = 0; this.kept = 0;
  }
}

export class Drums {
  constructor(sampleRate, seed = 91827) {
    this.sr = sampleRate; this.seed = seed; this.age = .4;
    this.p = {}; this.voices = SOUNDS.map(() => new Voice(sampleRate));
    for (const s of SOUNDS) this.p[s] = { tune: .5, decay: .5, tone: .5, level: .8, own: .5, ...SHAPE };
    this.quick = SOUNDS.map(() => null); this.pipes = SOUNDS.map(() => ({ pan: .5, drive: 0, duck: 0, delay: 0, reverb: 0 })); // each sound's own way through the mix, which the engine follows
    this.where = {}; // control name to [sound, field], made once so set() never builds strings
    for (const s of SOUNDS) for (const f in this.p[s]) this.where[`${s}.${f}`] = [this.p[s], f];
    SOUNDS.forEach((s, k) => { for (const f in this.pipes[k]) this.where[`${s}.${f}`] = [this.pipes[k], f]; });
    this.residueFall = Math.exp(-1 / (sampleRate * .0015));
    this.clickFall = Math.exp(-1 / (sampleRate * .0016));
    this.chokeFall = Math.exp(-1 / (sampleRate * .004));
  }

  rnd() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648; }
  fallFor(seconds) { return Math.exp(-1 / (this.sr * seconds)); }

  set(name, value) {
    if (!Number.isFinite(value)) return;
    if (name === 'age') this.age = value;
    else { const w = this.where[name]; if (w) w[0][w[1]] = value; }
  }

  noteOff() { /* drums ring out by themselves */ }
  allNotesOff() { for (let i = 0; i < 8; i++) this.voices[i].choke = this.chokeFall; }

  noteOn(note, accent = 0) {
    const v = this.voices[note]; if (!v) return;
    const p = this.p[SOUNDS[note]], loose = .02 + this.age * .1;
    // No two hits are the same: level, tone, tuning and length all move a little
    const tune = p.tune + this.rnd() * loose * .06, tone = Math.max(0, Math.min(1, p.tone + this.rnd() * loose * .6 + accent * .12));
    const len = 1 + this.rnd() * loose, own = p.own;
    v.residue += v.last; v.last = 0; // the cut-off tail of the previous hit fades instead of clicking
    v.on = true; v.t = 0; v.choke = 1; v.shape = tone; v.own = own;
    v.gain = p.level * p.level * (accent ? 1.45 : 1) * (1 + this.rnd() * loose * .8);
    v.amp = 1; v.amp2 = 1; v.sweep = 1; v.ph = 0; v.ph2 = 0;
    if (note === CLOSED) this.voices[OPEN].choke = this.chokeFall;
    v.wait = 0; const kind = Math.max(0, Math.min(CHARACTERS - 1, Math.round(p.kind))); v.code = note * CHARACTERS + kind;
    if (kind) prepare(this, v, note, kind, tune, tone, p.decay, own, len); else switch (note) {
      case KICK:
        v.hz = 34 * Math.pow(2, tune * 1.3);
        v.fall = this.fallFor((.05 + .55 * p.decay * p.decay) * len); v.fall2 = this.fallFor(.0035);
        v.sweepFall = this.fallFor(.012 + .03 * (1 - own)); v.f1.tune(900 + 6000 * tone, .7); break;
      case SNARE:
        v.hz = 130 * Math.pow(2, tune * 1.2);
        v.fall = this.fallFor((.03 + .1 * p.decay) * len); v.fall2 = this.fallFor((.025 + .24 * p.decay * p.decay) * len);
        v.sweepFall = this.fallFor(.012); v.f1.tune(1500 + 5000 * tone, .8); v.f2.tune(500 + 700 * tone, .7); break;
      case CLAP:
        v.fall2 = this.fallFor((.03 + .26 * p.decay * p.decay) * len); v.fall = this.fallFor(.004);
        v.hz = (.005 + .013 * own) * (1 + this.rnd() * loose); // seconds between the hands
        v.f1.tune(700 * Math.pow(2, tune * 1.6), 1.6); v.f2.tune(1800 + 7000 * tone, .7); break;
      case CLOSED: case OPEN:
        v.hz = 310 * Math.pow(2, tune * 1.1);
        v.fall = this.fallFor(note === CLOSED ? (.008 + .07 * p.decay * p.decay) * len : (.05 + .5 * p.decay * p.decay) * len);
        v.f1.tune(5200 + 4600 * tone, .9); v.f2.tune(3400 + 3000 * tone, .7); break;
      case LOW: case HIGH:
        v.hz = (note === LOW ? 62 : 104) * Math.pow(2, tune * 1.2);
        v.fall = this.fallFor((.06 + .4 * p.decay * p.decay) * len); v.fall2 = this.fallFor(.03);
        v.sweepFall = this.fallFor(.02 + .05 * own); v.f1.tune(500 + 3500 * tone, .8); break;
      case METAL:
        v.hz = 390 * Math.pow(2, tune * 1.4);
        v.fall = this.fallFor((.03 + .6 * p.decay * p.decay) * len); v.fall2 = this.fallFor(.02);
        v.f1.tune(900 + 3800 * tone, 1.1); break;
    }
    this.shapeHit(v, note, kind, p);
  }

  shapeHit(v, note, kind, p) {
    const { snap, hold, slide, filter, crush } = p, sr = this.sr;
    if (hold > 0) v.wait += holdTime(hold) * sr + (note === CLAP && !kind ? 3 * v.hz * sr : 0); // the hands come first
    v.soft = snap < 0 ? softTime(snap) * sr : 0; v.wait += v.soft; v.click = snap > 0 ? snap : 0; v.before = 0;
    // Slide starts away from the tuning and ends on it, in step with the length of the sound
    v.hz0 = v.hz; v.slide = slide; const length = -1 / (sr * Math.log(Math.max(v.fall, v.fall2)));
    v.slideFall = Math.exp(-32 / sr / Math.max(.008, Math.min(.25, length * .35)));
    v.pass = filter === 0 ? 0 : filter < 0 ? -1 : 1; if (v.pass) { v.f3.a = v.f3.b = 0; v.f3.tune(filterHz(filter), .9); }
    v.every = crush > 0 ? 1 + 47 * crush * crush : 0; v.levels = Math.pow(2, 11 - 9 * crush); v.since = v.every; v.kept = 0;
  }

  /* The pitch can follow a wave at every sample. A clap has none. */
  quickFor(name) { const at = name.indexOf('.'), k = SOUNDS.indexOf(name.slice(0, at)); return name.slice(at + 1) === 'pitch' && k !== CLAP ? { at: this.quick, key: k, as: 'pitch' } : null; }

  /* 32 samples further along the slide */
  slideOn(v, k) {
    if (Math.abs(v.slide) < .001) v.slide = 0;
    const by = Math.pow(2, 2 * v.slide); v.slide *= v.slideFall;
    if (k !== CLAP) v.hz = v.hz0 * by; // on a clap that is time, not pitch
    v.f1.move(by);
  }

  /* What the shaping knobs add to one sample */
  shape(v, x) {
    if (v.soft && v.t < v.soft) x *= v.t / v.soft;
    if (v.click) { const n = this.rnd(); x += v.click * (.8 * (n - v.before) + .6); v.before = n; v.click *= this.clickFall; if (v.click < QUIET) v.click = 0; }
    if (v.every) { v.since += 1; if (v.since >= v.every) { v.since -= v.every; v.kept = Math.round(x * v.levels) / v.levels; } x = v.kept; }
    if (v.pass) { v.f3.run(x); x = v.pass < 0 ? v.f3.low : v.f3.high; }
    return x;
  }

  square(v, i, inc) {
    let t = v.phases[i] + inc; if (t >= 1) t -= 1; v.phases[i] = t;
    let u = t - .5; if (u < 0) u += 1;
    return (t < .5 ? 1 : -1) + blep(t, inc) - blep(u, inc);
  }

  bank(v) {
    const base = v.hz / this.sr; let x = 0;
    for (let i = 0; i < 6; i++) x += this.square(v, i, base * RATIOS[i]);
    return x / 6;
  }

  kick(v) {
    v.ph += v.hz * (1 + (1.2 + 7 * v.own) * v.sweep) / this.sr; if (v.ph >= 1) v.ph -= 1;
    v.f1.run(this.rnd() * v.amp2);
    const body = Math.sin(TAU * v.ph) * v.amp * (1 + v.shape * 1.2);
    return sat(body * 1.1) * .95 + v.f1.low * (.15 + .5 * v.shape);
  }
  snare(v) {
    const hz = v.hz * (1 + .5 * v.sweep) / this.sr;
    v.ph += hz; if (v.ph >= 1) v.ph -= 1; v.ph2 += hz * 1.71; if (v.ph2 >= 1) v.ph2 -= 1;
    const skin = (Math.sin(TAU * v.ph) + .55 * Math.sin(TAU * v.ph2)) * v.amp;
    v.f2.run(this.rnd()); v.f1.run(v.f2.high);
    return sat(skin * (.75 - .35 * v.own) + (v.f1.band * .9 + v.f1.high * .35) * v.amp2 * (.25 + 1.1 * v.own));
  }
  clap(v) {
    // Three quick hands, then the room
    const hand = v.t / this.sr / v.hz, k = Math.floor(hand);
    const env = k < 3 ? Math.exp(-(hand - k) * v.hz * 260) : v.amp2;
    if (k < 3) v.amp2 = 1;
    v.f1.run(this.rnd()); v.f2.run(v.f1.band);
    return sat(v.f2.low * env * 2.4);
  }
  hat(v) {
    const n = this.rnd();
    v.f2.run(this.bank(v) * (1.5 - v.own * .8) + n * v.own * .8); v.f1.run(v.f2.high);
    return v.f1.high * v.amp * 1.5;
  }
  tom(v) {
    v.ph += v.hz * (1 + (.15 + 1.4 * v.own) * v.sweep) / this.sr; if (v.ph >= 1) v.ph -= 1;
    v.f1.run(this.rnd() * v.amp2);
    const s = Math.sin(TAU * v.ph);
    return sat((s + .12 * s * s * s) * v.amp * (1 + .5 * v.shape)) + v.f1.low * (.1 + .4 * v.shape);
  }
  metal(v) {
    const a = this.square(v, 0, v.hz / this.sr), b = this.square(v, 1, v.hz * (1.38 + .42 * v.own) / this.sr);
    v.f1.run((a + b) * .5 + a * b * v.own * .4);
    return sat((v.f1.band * 1.1 + v.f1.high * .2) * (v.amp * .7 + v.amp2 * .5));
  }

  /* Adds one sound to `out`. Each sound comes out on its own, so that each can go its own way through the mix.
     Returns false when there was nothing left of it to hear. */
  renderPart(k, out, n) {
    const v = this.voices[k];
    if (!v.on && v.residue === 0 && Math.abs(v.dcy) < QUIET) { v.dcx = v.dcy = 0; return false; }
    const shaped = v.soft || v.click || v.every || v.pass, bent = this.quick[k];
    for (let i = 0; i < n; i++) {
      let x = 0;
      if (v.on) {
        if (v.slide && (v.t & 31) === 0) this.slideOn(v, k);
        const { hz } = v; if (bent) v.hz = hz * Math.max(0, Math.min(4, bent[i]));
        x = v.code % CHARACTERS ? tick(this, v) : k === KICK ? this.kick(v) : k === SNARE ? this.snare(v) : k === CLAP ? this.clap(v)
          : k === CLOSED || k === OPEN ? this.hat(v) : k === METAL ? this.metal(v) : this.tom(v);
        v.hz = hz;
        if (shaped) x = this.shape(v, x);
        // Held sounds keep their body; the short knock at the start goes its own way
        if (v.wait > 0) { v.wait--; if (k === CLAP) v.amp *= v.fall; else if (k !== SNARE) v.amp2 *= v.fall2; } else { v.amp *= v.fall; v.amp2 *= v.fall2; }
        v.t++; v.sweep *= v.sweepFall; v.gain *= v.choke;
        x *= v.gain * LEVEL[k]; v.last = x;
        if ((v.amp < QUIET && v.amp2 < QUIET && (k !== CLAP || v.t > this.sr * .1)) || v.gain < QUIET) { v.on = false; v.last = 0; }
      }
      if (v.residue !== 0) { x += v.residue; v.residue *= this.residueFall; if (Math.abs(v.residue) < QUIET) v.residue = 0; }
      v.dcy = v.dcy * .9985 + x - v.dcx; v.dcx = x;
      out[i] += sat(v.dcy * .9);
    }
    return true;
  }
  render(out, n) { out.fill(0); for (let k = 0; k < 8; k++) this.renderPart(k, out, n); }
}

// Balance between the sounds at equal level settings, set by measurement
const LEVEL = new Float64Array([1, .8, .9, .75, .7, .85, .8, .6]);

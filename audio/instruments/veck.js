/* Veck: four voices that fold a wave the way paper is folded, softly or with sharp creases, once or twice over.
   Where Plåt strikes metal, Veck breathes: two copies of one wave beat slowly against each other before they reach the fold,
   so the folds open and close by themselves, at the same pace on every key. The left and right side lean opposite ways.
   Any wave can be folded, designed ones included. Runs at twice the sample rate. Same contract as every instrument, in stereo:
   render(left, n, right). Nothing here allocates after the constructor. */
const CR = 16, VOICES = 4, SILENT = 1e-5, TAPS = 47, MAX_HELD = 16, TAU = 2 * Math.PI;
const IDLE = 0, ATTACK = 1, DECAY = 2, RELEASE = 3;

export const DEFAULTS = {
  wav: 0, fold: .3, crease: .2, lean: 0, again: 0, cont: .25, fdec: .55, tone: .8,
  pair: .6, beat: .35, core: 0, low: 0, air: 0, apart: .4,
  atk: .15, dec: .6, sus: .7, rel: .45, glide: 0, one: 0,
  rate: .3, lfold: .1, llean: 0, lpit: 0, vol: .7, age: .4
};
const SMOOTHED = ['fold', 'crease', 'lean', 'again', 'cont', 'tone', 'pair', 'beat', 'core', 'low', 'air', 'apart', 'sus', 'lfold', 'llean', 'lpit', 'vol'];
export const attackTime = v => .0015 * Math.pow(3000, v);
export const decayTime = v => .02 * Math.pow(600, v);
export const lfoHz = v => .05 * Math.pow(2, 7.4 * v);
export const beatHz = v => v < .01 ? 0 : 12 * v * v * v;

/* The waves of its own: one cycle each, with the first point again at the end, once for every number of harmonics up to 256 */
const SIZE = 2048, LEVELS = 9;
const FORMS = [
  n => n === 1 ? [1, 0] : [0, 0],                                                     // sine
  n => n % 2 ? [(n % 4 === 1 ? 1 : -1) * 8 / (Math.PI * Math.PI * n * n), 0] : [0, 0], // triangle
  n => [(n % 2 ? 1 : -1) * 2 / (Math.PI * n) * .85, 0],                               // slope: up and then a drop
  n => [0, -8 / (Math.PI * (4 * n * n - 1))]                                          // hump: a round hill and a sharp valley
];
const TABLES = FORMS.map(form => {
  const sine = Float64Array.from({ length: SIZE }, (_, i) => Math.sin(TAU * i / SIZE)), sum = new Float64Array(SIZE), out = [];
  for (let level = 0, n = 1; level < LEVELS; level++) {
    for (; n <= 1 << level; n++) { const [s, c] = form(n); if (s || c) for (let i = 0; i < SIZE; i++) sum[i] += s * sine[n * i % SIZE] + c * sine[(n * i + SIZE / 4) % SIZE]; }
    const t = new Float32Array(SIZE + 1); t.set(sum); t[SIZE] = t[0]; out.push(t);
  }
  return out;
});
const own = (wave, inc) => { const all = TABLES[wave] || TABLES[0]; let level = LEVELS - 1; while (level > 0 && (1 << level) * inc > .2) level--; return all[level]; };

/* The sum under a sharp-edged fold, which goes up and down in straight lines between -1 and 1 */
function under(u) { let q = u / TAU + .25; q -= Math.floor(q) + .5; return TAU * (q - 2 * q * Math.abs(q)); }
const crisp = u => { let q = u / TAU + .25; q -= Math.floor(q) + .5; return 1 - 4 * Math.abs(q); };

// cents, envelope time, speed of the wobble
const PARTS = [[-1.4, 1.03, 1], [1.9, .96, 1.09], [.7, 1.06, .93], [-2.3, .98, 1.15]];
/* One side of a voice: what the two folds, the offset filter and the tone filter remember */
const side = () => ({ u: 0, cos: 1, sum: under(0), v: 0, cos2: 1, sum2: under(0), hx: 0, hy: 0, s1: 0, s2: 0, lean: 0, dlean: 0 });

export class Veck {
  constructor(sampleRate, seed = 60493) {
    this.sr = sampleRate; this.fs = sampleRate * 2; this.seed = seed; this.stereo = true; this.p = { ...DEFAULTS }; this.sm = { ...DEFAULTS };
    this.voices = PARTS.map(([cents, time, lfo], i) => ({
      cents, time, lfo, pan: i % 2 ? 1 : -1, reach: i < 2 ? .5 : 1, note: 60, pitch: 60, held: false, stamp: 0, accent: 0, stage: IDLE, idle: true, fresh: false, env: 0, fenv: 0, up: false,
      ph1: i * .23, ph2: i * .23, phs: 0, inc1: .001, inc2: .001, lph: i * .27, drift: 0, k: 1, dk: 0, k2: 1, dk2: 0, g: .1, dg: 0, a: 0, d: 0, r: 0, f: 0, gl: .7, gr: .7, soft: 0,
      table: TABLES[0][0], before: null, turn: 0, L: side(), R: side()
    }));
    this.held = new Int16Array(MAX_HELD); this.count = 0; this.clock = 0; this.bend = this.bendS = 0; this.tick = 0; this.last = 60; this.alone = 1; this.lowest = 60;
    const c = (TAPS - 1) / 2; let sum = 0; this.h = new Float64Array(TAPS); // half-band filter for the step down to the normal rate: every other tap is nothing, but for the middle
    for (let i = 0; i < TAPS; i++) { const x = i - c, w = .42 - .5 * Math.cos(TAU * (i + .5) / TAPS) + .08 * Math.cos(2 * TAU * (i + .5) / TAPS); this.h[i] = x === 0 ? .5 : x % 2 ? Math.sin(Math.PI * x / 2) / (Math.PI * x) * w : 0; sum += this.h[i]; }
    for (let i = 0; i < TAPS; i++) this.h[i] /= sum;
    this.bufL = new Float64Array(TAPS * 2); this.bufR = new Float64Array(TAPS * 2); this.at = 0; this.rest = 0; this.twice = [new Float64Array(CR * 2), new Float64Array(CR * 2)];
    this.quick = { pitch: null, tone: null }; this.waves = undefined; // the engine puts the designed waves here
  }
  rnd() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648; }
  set(name, value) { if (!Number.isFinite(value)) return; if (name === 'bend') this.bend = value; else if (name in DEFAULTS) this.p[name] = value; }

  quickFor(name) { return name === 'pitch' ? { at: this.quick, key: 'pitch', as: 'pitch' } : name === 'tone' ? { at: this.quick, key: 'tone', as: 10 } : null; } // knobs that can follow a wave at every sample

  /* The lowest note held, or the last one that was, glide and bend included */
  sounding() { let low = null; for (const v of this.voices) if (v.held && (!low || v.note < low.note)) low = v; if (low) this.lowest = low.pitch; return this.lowest + this.bendS * 2; }

  drop(note) { let k = 0; for (let i = 0; i < this.count; i++) if (this.held[i] !== note) this.held[k++] = this.held[i]; this.count = k; }
  noteOn(note, accent = 0) {
    this.drop(note); if (this.count === MAX_HELD) this.drop(this.held[0]); this.held[this.count++] = note;
    let v = this.voices[0];
    if (this.p.one > .5) { for (let i = 1; i < VOICES; i++) this.release(this.voices[i]); }
    else { let best = Infinity; for (let i = 0; i < VOICES; i++) { // the voice already on this note, else a silent one, else one fading, else the oldest
      const x = this.voices[i]; if (!x.idle && x.note === note) { v = x; break; }
      const rank = (x.idle ? 0 : x.held ? 2e9 : 1e9) + x.stamp; if (rank < best) { best = rank; v = x; }
    } }
    if (v.idle) { v.idle = false; v.fresh = true; v.pitch = this.p.glide > .01 ? this.last : note; v.ph2 = v.ph1; v.phs = v.ph1; } // both copies start together, so a note always begins alike
    else if (this.p.glide <= .01 && this.p.one <= .5) v.pitch = note;
    v.note = this.last = note; v.held = true; v.accent = accent; v.stamp = ++this.clock; v.stage = ATTACK; v.up = true;
  }
  release(v) { v.held = false; if (v.stage !== IDLE) v.stage = RELEASE; }
  noteOff(note) {
    this.drop(note);
    for (let i = 0; i < VOICES; i++) { const v = this.voices[i]; if (!v.held || v.note !== note) continue; if (i === 0 && this.count && this.p.one > .5) v.note = this.last = this.held[this.count - 1]; else this.release(v); }
  }
  allNotesOff() { this.count = 0; for (let i = 0; i < VOICES; i++) this.release(this.voices[i]); }

  /* Another wave comes in over a few milliseconds, so that changing it does not click */
  take(v) {
    const n = Math.round(this.p.wav), next = n >= TABLES.length ? this.waves?.pick(n, v.inc1) || TABLES[0][0] : own(n, v.inc1);
    if (next === v.table) return; if (v.fresh) { v.table = next; v.turn = 0; return; } if (v.turn > 0) return; v.before = v.table; v.table = next; v.turn = 1;
  }

  control() {
    const p = this.p, m = this.sm, dt = CR / this.sr, R = Math.sqrt(dt), age = p.age;
    for (let i = 0; i < SMOOTHED.length; i++) { const k = SMOOTHED[i]; m[k] += (p[k] - m[k]) * .07; }
    this.bendS += (this.bend - this.bendS) * .05; this.alone += ((p.one > .5 ? 1.5 : 1) - this.alone) * .07; this.level = m.vol * m.vol * .5 * this.alone;
    const wobble = lfoHz(p.rate), beat = beatHz(m.beat) / this.fs, glide = p.glide < .01 ? 1 : 1 - Math.exp(-dt / (.004 + p.glide * p.glide * .4)), steps = CR * 2;
    for (let i = 0; i < VOICES; i++) {
      const v = this.voices[i]; if (v.idle) continue; const { L, R: r } = v;
      v.drift += -v.drift * dt / 5 + this.rnd() * R * 1.4; v.lph += wobble * (1 + (v.lfo - 1) * (.2 + age)) * dt; if (v.lph >= 1) v.lph -= 1; const lfo = Math.sin(TAU * v.lph);
      v.pitch += (v.note - v.pitch) * glide; v.soft += (v.accent - v.soft) * .3;
      const hz = 440 * Math.pow(2, (v.pitch + this.bendS * 2 + m.lpit * m.lpit * lfo * 3 + (v.cents + v.drift) * (.1 + age * 1.4) / 100 - 69) / 12), inc = Math.min(.4, hz / this.fs); v.inc1 = Math.max(1e-6, inc - beat / 2); v.inc2 = inc + beat / 2; this.take(v);
      // How far things may be folded before the harmonics would pass the top of the range
      const room = Math.max(1, .3 / inc), much = Math.max(0, Math.min(1.25, m.fold + m.cont * v.fenv * .8 + m.lfold * lfo * .4 + .08 * v.soft)), k = Math.min(.9 + 1.6 * much + 10 * much * much, room), k2 = Math.min(1 + 4.5 * m.again, Math.max(1, room / k * 1.5));
      const lean = m.lean * 1.4 + m.llean * lfo, apart = m.apart * .9, cut = Math.tan(Math.PI * Math.max(25, Math.min(20000, 16 * Math.pow(2, 10 * m.tone + (v.pitch - 60) / 24 + .5 * v.soft))) / this.fs);
      if (v.fresh) { v.k = k; v.k2 = k2; v.g = cut; L.lean = lean + apart; r.lean = lean - apart; v.soft = v.accent; L.hx = L.hy = L.s1 = L.s2 = r.hx = r.hy = r.s1 = r.s2 = 0; v.fresh = false; }
      v.dk = (k - v.k) / steps; v.dk2 = (k2 - v.k2) / steps; v.dg = (cut - v.g) / steps; L.dlean = (lean + apart - L.lean) / steps; r.dlean = (lean - apart - r.lean) / steps;
      const t = 1 + (v.time - 1) * (.3 + age);
      v.a = 1 - Math.exp(-1.6 / (this.sr * attackTime(p.atk) * t)); v.d = 1 - Math.exp(-3 / (this.sr * decayTime(p.dec) * t)); v.r = 1 - Math.exp(-3 / (this.sr * decayTime(p.rel) * .8 * t)); v.f = 1 - Math.exp(-3 / (this.sr * decayTime(p.fdec) * t));
      const pan = Math.PI / 4 * (1 + (p.one > .5 ? 0 : v.pan * v.reach * m.apart * .5)); v.gl += (Math.cos(pan) - v.gl) * .1; v.gr += (Math.sin(pan) - v.gr) * .1;
    }
  }

  /* One side of a voice, from the wave to the tone filter. Each fold is worked out as the mean between two samples, which keeps its sharp edges from aliasing. */
  crumple(s, x, k, k2, crease, again, g, plain) {
    s.lean += s.dlean; const u = k * x + s.lean, du = u - s.u, cos = Math.cos(u), sum = under(u); let y;
    if (du > 1e-5 || du < -1e-5) y = ((1 - crease) * (s.cos - cos) + crease * (sum - s.sum)) / du; else y = (1 - crease) * Math.sin(u) + crease * crisp(u);
    s.u = u; s.cos = cos; s.sum = sum;
    if (again > .001) {
      const v = k2 * 1.5708 * y + s.lean * .5, dv = v - s.v, cos2 = Math.cos(v), sum2 = under(v); let z;
      if (dv > 1e-5 || dv < -1e-5) z = ((1 - crease) * (s.cos2 - cos2) + crease * (sum2 - s.sum2)) / dv; else z = (1 - crease) * Math.sin(v) + crease * crisp(v);
      s.v = v; s.cos2 = cos2; s.sum2 = sum2; y += (z - y) * Math.min(1, again * 4);
    }
    s.hy = s.hy * .9985 + y - s.hx; s.hx = y; // leaning to one side leaves an offset, which is taken away here
    const hp = (s.hy + plain - (g + 1.35) * s.s1 - s.s2) / (1 + g * (g + 1.35)), bp = g * hp + s.s1; s.s1 = g * hp + bp; const lp = g * bp + s.s2; s.s2 = g * bp + lp; return lp;
  }

  render(left, n, right) {
    const m = this.sm, { pitch, tone } = this.quick, [twoL, twoR] = this.twice, { h, bufL, bufR } = this, middle = (TAPS - 1) / 2, within = x => Math.max(-.45, Math.min(.45, x));
    for (let from = 0; from < n;) {
      if (this.tick <= 0) { this.tick = CR; this.control(); }
      const to = Math.min(n, from + this.tick), crease = m.crease, again = m.again, sus = m.sus, wide = m.apart > .002, pair = m.pair, even = 1 / (1 + pair * .75), air = m.air * m.air * .9, low = m.low * .8, core = m.core * .8; let any = false;
      twoL.fill(0); twoR.fill(0);
      for (let i = 0; i < VOICES; i++) {
        const v = this.voices[i]; if (v.idle) continue; any = true; const { table, before, L, R } = v, loud = this.level * (1 + .3 * v.soft); let { ph1, ph2, phs, env, fenv, k, k2, g, turn } = v;
        for (let j = from, o = 0; j < to; j++) {
          if (v.stage === ATTACK) { env += (1.25 - env) * v.a; if (env >= 1) { env = 1; v.stage = DECAY; } } else if (v.stage === DECAY) env += (sus - env) * v.d; else env -= env * v.r;
          if (v.up) { fenv += (1.25 - fenv) * v.a; if (fenv >= 1) { fenv = 1; v.up = false; } } else fenv -= fenv * v.f;
          const bent = pitch ? pitch[j] : 1, d1 = pitch ? within(v.inc1 * bent) : v.inc1, d2 = pitch ? within(v.inc2 * bent) : v.inc2, amp = env * loud;
          for (let s = 0; s < 2; s++, o++) {
            ph1 += d1; ph1 -= Math.floor(ph1); ph2 += d2; ph2 -= Math.floor(ph2); phs += d1 * .5; phs -= Math.floor(phs); k += v.dk; k2 += v.dk2; g += v.dg;
            let at = ph1 * SIZE, a = at | 0, f = at - a, x = table[a] + (table[a + 1] - table[a]) * f; at = ph2 * SIZE; const b = at | 0, e = at - b; let z = table[b] + (table[b + 1] - table[b]) * e;
            if (turn > 0) { x += (before[a] + (before[a + 1] - before[a]) * f - x) * turn; z += (before[b] + (before[b + 1] - before[b]) * e - z) * turn; turn -= .002; }
            x = (x + z * pair) * even; const plain = core * x + (low > .001 ? low * Math.sin(TAU * phs) : 0); if (air > .0001) x += air * this.rnd();
            const cut = tone ? Math.min(.8, g * tone[j]) : g, y = this.crumple(L, x, k, k2, crease, again, cut, plain) * amp; twoL[o] += y * v.gl;
            twoR[o] += (wide ? this.crumple(R, x, k, k2, crease, again, cut, plain) * amp : y) * v.gr;
          }
        }
        if (!wide) Object.assign(R, L);
        v.ph1 = ph1; v.ph2 = ph2; v.phs = phs; v.env = env; v.fenv = fenv; v.k = k; v.k2 = k2; v.g = g; v.turn = Math.max(0, turn);
        if (v.stage === RELEASE && env < SILENT) { v.stage = IDLE; v.env = v.fenv = 0; v.idle = true; }
      }
      if (any) this.rest = TAPS; else if (this.rest > 0) this.rest -= to - from;
      if (this.rest > 0) for (let j = from, o = 0; j < to; j++) {
        for (let s = 0; s < 2; s++, o++) { this.at = (this.at + TAPS - 1) % TAPS; bufL[this.at] = bufL[this.at + TAPS] = twoL[o]; bufR[this.at] = bufR[this.at + TAPS] = twoR[o]; }
        const b = this.at; let l = bufL[b + middle] * h[middle], r = bufR[b + middle] * h[middle]; for (let t = 0; t < TAPS; t += 2) { l += bufL[b + t] * h[t]; r += bufR[b + t] * h[t]; } left[j] = l; right[j] = r;
      } else for (let j = from; j < to; j++) left[j] = right[j] = 0;
      this.tick -= to - from; from = to;
    }
  }
}

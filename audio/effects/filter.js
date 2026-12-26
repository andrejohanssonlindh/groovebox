/* A filter that any track can be sent through, with several kinds to choose from. It sits after the drive and before everything
   the track is sent on to, so its echo and reverb are filtered too. The first kind is the ladder of Glöd.
   What is set belongs to Mix or to a track; how it moves is worked out for each track, and what sounds for each sound of it. */
import { CHUNK } from '../sequencer.js';

export const FILTERS = ['Low 24', 'Low 12', 'High 24', 'High 12', 'Band', 'Notch', 'Comb', 'Hollow', 'Vowel'];
const LOW24 = 0, LOW12 = 1, HIGH24 = 2, HIGH12 = 3, BAND = 4, NOTCH = 5, COMB = 6, HOLLOW = 7, VOWEL = 8;
export const contourTime = v => .02 * Math.pow(150, v);
/* Oo, oh, ah, eh, ee: where the mouth is loud, and how loud */
const MOUTHS = [[310, 750, 2500], [430, 860, 2550], [720, 1180, 2650], [480, 1780, 2600], [290, 2150, 2950]], LOUD = [1, .75, .4];
const LONGEST = 4096, TINY = 1e-15;

const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);
const satGain = x => { const a = x < 0 ? -x : x; return a > 3 ? 1 / a : (27 + x * x) / (27 + 9 * x * x); }; // tanh(x)/x
const NAMES = ['cut', 'res', 'cont', 'trk'];

/* Where a track's filter stands now. Another kind comes in from the plain sound. */
export class FilterHand {
  constructor() { this.type = -1; this.on = 1; this.cut = this.res = this.cont = this.trk = 0; this.time = .4; }
  run(to) {
    if (this.type < 0) { this.type = to.type; for (const k of NAMES) this[k] = to[k]; }
    if (to.type !== this.type) { this.on -= .08; if (this.on <= 0) { this.on = 0; this.type = to.type; } } else if (this.on < 1) this.on = Math.min(1, this.on + .08);
    for (let k = 0; k < 4; k++) this[NAMES[k]] += (to[NAMES[k]] - this[NAMES[k]]) * .1;
    this.time = to.time;
  }
}
export const filterDefaults = () => ({ type: LOW24, cut: .65, res: .3, cont: 0, time: .4, trk: 0 });

const steps = new Float64Array(CHUNK); // how open it is at each sample, shared by both sides
export class Filter {
  constructor(sampleRate) {
    this.sr = sampleRate; this.type = -1; this.wet = 0; this.g = -1; this.env = 0; this.rising = false;
    this.left = { s: new Float64Array(8), line: new Float32Array(LONGEST), still: 0 }; this.right = { s: new Float64Array(8), line: new Float32Array(LONGEST), still: 0 }; this.at = 0;
    this.mouth = new Float64Array(3);
  }
  hit() { this.rising = true; }
  clear() { this.left.s.fill(0); this.right.s.fill(0); this.left.line.fill(0); this.right.line.fill(0); this.left.still = this.right.still = 0; this.g = -1; }

  /* l and r are filtered in place; r is left alone when both sides are the same. wet: how much goes through. quick: a factor on the cutoff at every sample, or null */
  run(l, r, wet, hand, note, quick) {
    const { type, res } = hand, was = this.wet, to = wet * hand.on; this.wet = to;
    if (type !== this.type || was === 0) { this.type = type; this.clear(); }
    if (this.rising) { this.env += (1 - this.env) * .35; if (this.env > .97) this.rising = false; } else this.env *= Math.exp(-CHUNK / (this.sr * contourTime(hand.time)));
    let oct = 10 * hand.cut + 6 * hand.cont * this.env + hand.trk * (note - 60) / 12;
    this.steady(this.left, l, was, to); if (r !== l) this.steady(this.right, r, was, to);
    if (type === VOWEL) { if (quick) oct += Math.log2(quick[CHUNK - 1]); return this.vowel(l, r, oct, res, was, to); }
    const comb = type === COMB || type === HOLLOW, hz = Math.max(comb ? 24 : 16, Math.min(comb ? 6000 : .45 * this.sr, 16 * Math.pow(2, oct)));
    const goal = comb ? this.sr / hz : Math.tan(Math.PI * hz / this.sr); if (this.g < 0) this.g = goal;
    const by = (goal - this.g) / CHUNK, most = comb ? this.sr / 24 : 6.4, least = comb ? 4 : 1e-4;
    for (let j = 0; j < CHUNK; j++) { this.g += by; const v = quick ? comb ? this.g / quick[j] : this.g * quick[j] : this.g; steps[j] = v < least ? least : v > most ? most : v; }
    this.g = goal; const side = type === LOW24 ? ladder : comb ? this.comb : state;
    side.call(this, this.left, l, type, res, was, to); if (r !== l) side.call(this, this.right, r, type, res, was, to);
    if (comb) this.at = (this.at + CHUNK) % LONGEST;
  }

  /* Some drive pushes the whole sound to one side. That is taken out first: it would pile up in a comb, and tick when a drum is over. */
  steady(side, x, was, to) { let { still } = side; for (let j = 0; j < CHUNK; j++) { still += (x[j] - still) * .001; x[j] -= still * (was + (to - was) * j / CHUNK); } side.still = settle(still); }

  /* A very short echo of itself, so short that it is heard as a tone. Hollow turns each one upside down, which leaves out every other overtone. */
  comb({ s, line }, x, type, res, was, to) {
    const back = .4 + .585 * Math.pow(res, .6), level = Math.pow(1 - back, .35), sign = type === HOLLOW ? -1 : 1, half = type === HOLLOW ? .5 : 1; let low = s[0];
    for (let j = 0, at = this.at; j < CHUNK; j++, at = (at + 1) % LONGEST) {
      let from = at - Math.max(2, steps[j] * half - .25); if (from < 0) from += LONGEST; const n = Math.floor(from), f = from - n, a = line[n], tap = a + (line[(n + 1) % LONGEST] - a) * f;
      low += (tap - low) * .8; let y = x[j] + sign * back * 3 * sat(low / 3); if (y < TINY && y > -TINY) y = 0;
      line[at] = y; x[j] += (y * level - x[j]) * (was + (to - was) * j / CHUNK);
    }
    s[0] = settle(low);
  }

  /* Three narrow bands that move together from one vowel to the next */
  vowel(l, r, oct, res, was, to) {
    const { mouth } = this, place = Math.max(0, Math.min(3.999, (oct - 2) / 1.75)), n = Math.floor(place), f = place - n, k = .28 - .2 * res;
    for (let b = 0; b < 3; b++) mouth[b] = Math.tan(Math.PI * MOUTHS[n][b] * Math.pow(MOUTHS[n + 1][b] / MOUTHS[n][b], f) / this.sr);
    for (let side = 0; side < (r === l ? 1 : 2); side++) {
      const x = side ? r : l, { s } = side ? this.right : this.left;
      for (let b = 0; b < 3; b++) { // each band's old and new place are close, so it can go there at once
        const g = mouth[b], a1 = 1 / (1 + g * (g + k)), a2 = g * a1; let c1 = s[b * 2], c2 = s[b * 2 + 1];
        for (let j = 0; j < CHUNK; j++) { const v3 = x[j] - c2, v1 = a1 * c1 + a2 * v3, v2 = c2 + g * v1; c1 = 2 * v1 - c1; c2 = 2 * v2 - c2; steps[j] = (b ? steps[j] : 0) + v1 * LOUD[b]; }
        s[b * 2] = settle(c1); s[b * 2 + 1] = settle(c2);
      }
      const level = .55 - .12 * res; for (let j = 0; j < CHUNK; j++) x[j] += (steps[j] * level - x[j]) * (was + (to - was) * j / CHUNK);
    }
  }
}
const settle = x => x < TINY && x > -TINY ? 0 : x; // numbers that small are slow to work with

/* Glöd's ladder: four stages that each give in a little, in a loop solved without a delay. It stops just short of singing on its own, as nothing after it would end the note. */
function ladder({ s }, x, type, res, was, to) {
  let s1 = s[0], s2 = s[1], s3 = s[2], s4 = s[3], ul = s[4]; const r = 3.9 * Math.pow(res, .85), level = (1 + r * .28) / .7;
  for (let j = 0; j < CHUNK; j++) {
    const g = steps[j], a0 = satGain(ul), a1 = satGain(s1), a2 = satGain(s2), a3 = satGain(s3), a4 = satGain(s4);
    const d1 = 1 / (1 + g * a1), d2 = 1 / (1 + g * a2), d3 = 1 / (1 + g * a3), d4 = 1 / (1 + g * a4);
    const b1 = g * a0 * d1, c1 = s1 * d1, b2 = g * a1 * d2, c2 = s2 * d2, b3 = g * a2 * d3, c3 = s3 * d3, b4 = g * a3 * d4, c4 = s4 * d4;
    const G = b1 * b2 * b3 * b4, S = ((c1 * b2 + c2) * b3 + c3) * b4 + c4, u = (x[j] * .7 - r * S) / (1 + r * G);
    const y1 = b1 * u + c1, y2 = b2 * y1 + c2, y3 = b3 * y2 + c3, y4 = b4 * y3 + c4;
    s1 = 2 * y1 - s1; s2 = 2 * y2 - s2; s3 = 2 * y3 - s3; s4 = 2 * y4 - s4; ul = u;
    x[j] += (y4 * level - x[j]) * (was + (to - was) * j / CHUNK);
  }
  s[0] = settle(s1); s[1] = settle(s2); s[2] = settle(s3); s[3] = settle(s4); s[4] = settle(ul);
}

/* The clean kinds: one filter with low, high and band at once, and a second one after it for the steep high kind. The louder it rings, the more it is held back. */
function state({ s }, x, type, res, was, to) {
  let c1 = s[0], c2 = s[1], e1 = s[2], e2 = s[3], v1 = s[4]; const sharp = Math.pow(1 - res, 1.6), steep = type === HIGH24, k0 = steep ? .08 + .685 * sharp : type === NOTCH ? .15 + 1.6 * sharp : .08 + 1.334 * sharp, level = type === BAND ? Math.pow(k0, .45) : 1 / (1 + .35 * res);
  for (let j = 0; j < CHUNK; j++) {
    const g = steps[j], k = type === NOTCH ? k0 : k0 + .4 * Math.min(4, v1 * v1); let v0 = x[j];
    if (steep) { const a1 = 1 / (1 + g * (g + 1.848)), v3 = v0 - e2, b1 = a1 * e1 + g * a1 * v3, b2 = e2 + g * b1; e1 = 2 * b1 - e1; e2 = 2 * b2 - e2; v0 = v0 - 1.848 * b1 - b2; }
    const a1 = 1 / (1 + g * (g + k)), v3 = v0 - c2; v1 = a1 * c1 + g * a1 * v3; const v2 = c2 + g * v1; c1 = 2 * v1 - c1; c2 = 2 * v2 - c2;
    const y = type === LOW12 ? v2 : type === BAND ? v1 : type === NOTCH ? v0 - k * v1 : v0 - k * v1 - v2;
    x[j] += (y * level - x[j]) * (was + (to - was) * j / CHUNK);
  }
  s[0] = settle(c1); s[1] = settle(c2); s[2] = settle(e1); s[3] = settle(e2); s[4] = settle(v1);
}

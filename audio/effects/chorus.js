/* A chorus that any track can be sent through, after the filter. The sound is played again a moment later, by a copy whose
   distance sways, so that it is never quite in tune with itself. The two sides sway apart, which makes it wide. */
import { CHUNK } from '../sequencer.js';

export const CHORUSES = ['Soft', 'Ensemble', 'Flanger', 'Vibrato'];
const ENSEMBLE = 1, FLANGER = 2, VIBRATO = 3;
export const swayHertz = v => .05 * Math.pow(160, v);
export const keepBelow = v => v < .01 ? 0 : 40 * Math.pow(25, v);
const LONG = 4096, TINY = 1e-15, NAMES = ['depth', 'back', 'width', 'bass'], sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);
const settle = x => x < TINY && x > -TINY ? 0 : x, sway = p => Math.sin(2 * Math.PI * p);
export const chorusDefaults = () => ({ kind: 0, rate: .45, depth: .5, back: 0, width: 1, bass: 0 });

/* Where a track's chorus stands now, and where it is in its sway. Another kind comes in from the plain sound. */
export class ChorusHand {
  constructor(sampleRate) { this.sr = sampleRate; this.kind = -1; this.on = 1; this.phase = 0; this.quick = 0; this.depth = this.back = this.width = this.bass = 0; }
  run(to) {
    if (this.kind < 0) { this.kind = to.kind; for (const k of NAMES) this[k] = to[k]; }
    if (to.kind !== this.kind) { this.on -= .05; if (this.on <= 0) { this.on = 0; this.kind = to.kind; } } else if (this.on < 1) this.on = Math.min(1, this.on + .05);
    for (let k = 0; k < 4; k++) this[NAMES[k]] += (to[NAMES[k]] - this[NAMES[k]]) * .03;
    const by = swayHertz(to.rate) * CHUNK / this.sr; this.phase = (this.phase + by) % 1; this.quick = (this.quick + Math.min(.02, by * 6.3)) % 1;
  }
  /* How long ago a copy was played, in seconds */
  ago(copy, side) {
    const { kind, depth } = this, p = this.phase + side * this.width * (kind === ENSEMBLE ? .5 : .4) + copy / 3;
    if (kind === FLANGER) return .0004 * Math.pow(18, .5 + .5 * depth * sway(p));
    if (kind === ENSEMBLE) return .011 + .0045 * depth * sway(p) + .0006 * depth * sway(this.quick + copy / 3 + side * this.width * .5);
    const rate = kind === VIBRATO ? .0022 : .004; return .0015 + rate + rate * depth * sway(p);
  }
}

export class Chorus {
  constructor(sampleRate) {
    this.sr = sampleRate; this.kind = -1; this.wet = 0; this.at = 0;
    this.sides = [0, 1].map(() => ({ line: new Float32Array(LONG), ago: new Float64Array(3), by: new Float64Array(3), low: 0, dry: 0, back: 0 }));
  }
  /* l and r are changed in place, and are told apart even when they were the same */
  run(l, r, wet, hand) {
    const { kind } = hand, was = this.wet, to = wet * hand.on, fresh = kind !== this.kind || was === 0, copies = kind === ENSEMBLE ? 3 : 1, c = 1 - Math.exp(-2 * Math.PI * keepBelow(hand.bass) / this.sr); this.wet = to;
    if (fresh) { this.kind = kind; for (const s of this.sides) { s.line.fill(0); s.low = s.dry = s.back = 0; } }
    const feed = hand.back * (kind === FLANGER ? .92 : kind === ENSEMBLE ? .43 : .8), loud = kind === ENSEMBLE ? .62 : kind === FLANGER ? 1 - .35 * hand.back : 1 - .25 * hand.back, keep = kind === VIBRATO ? 1 : .3, more = kind === VIBRATO ? 1 : .75;
    for (let n = 0; n < 2; n++) {
      const x = n ? r : l, s = this.sides[n], { line, ago, by } = s; let { low, dry, back } = s;
      for (let i = 0; i < copies; i++) { const goal = hand.ago(i, n) * this.sr; if (fresh) ago[i] = goal; by[i] = (goal - ago[i]) / CHUNK; }
      for (let j = 0, at = this.at; j < CHUNK; j++, at = (at + 1) % LONG) {
        line[at] = settle(x[j] + feed * 1.5 * sat(back / 1.5)); let y = 0;
        for (let i = 0; i < copies; i++) {
          ago[i] += by[i]; let from = at - ago[i]; if (from < 0) from += LONG;
          const k = Math.floor(from), f = from - k, a = line[(k + LONG - 1) % LONG], b = line[k % LONG], d = line[(k + 1) % LONG], e = line[(k + 2) % LONG]; // a curve through four points keeps the top end
          y += b + .5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
        }
        y *= loud; back = y; low += (y - low) * c; dry += (x[j] - dry) * c; if (c > 0) y -= low; const w = was + (to - was) * j / CHUNK;
        x[j] = x[j] * (1 - keep * w) + y * more * w + (c > 0 ? dry * keep * w : 0);
      }
      s.low = settle(low); s.dry = settle(dry); s.back = settle(back);
    }
    this.at = (this.at + CHUNK) % LONG;
  }
}

/* The rougher kinds of drive. The first kind, Warm, lives in the engine itself, as it always has.
   Sharp corners would ring at wrong pitches. So instead of the curve at each sample, this takes the average of the curve
   on the way from the sample before, which is exact and costs little. */
export const DRIVES = ['Warm', 'Hard', 'Fold', 'Buzz'];
const LOUD = [1, .93, .99, 2.1]; // so that changing the kind changes the sound and not the loudness

const flat = x => { const a = x < 0 ? -x : x; return a < 1 ? x * x * .5 : a - .5; }, clip = x => x > 1 ? 1 : x < -1 ? -1 : x;
const curve = (kind, x) => kind === 1 ? clip(x) : kind === 2 ? Math.sin(x) : x > 0 ? clip(x) : clip(-.5 * x);
const area = (kind, x) => kind === 1 ? flat(x) : kind === 2 ? -Math.cos(x) : x > 0 ? flat(x) : -2 * flat(.5 * x);

export class Shaper {
  constructor() { this.x = 0; this.a = 0; this.kind = 0; this.dc = 0; this.low = 0; }
  run(kind, x) {
    if (kind !== this.kind) { this.kind = kind; this.a = area(kind, this.x); this.dc = 0; }
    const a = area(kind, x), d = x - this.x, y = d > 1e-4 || d < -1e-4 ? (a - this.a) / d : curve(kind, (x + this.x) * .5); this.x = x; this.a = a;
    if (kind !== 3) return y * LOUD[kind];
    this.dc += (y - this.dc) * .002; return (y - this.dc) * LOUD[3]; // only one side is bent up, so the middle moves
  }
  /* Darker below zero, brighter above */
  tone(x, amount, c) { this.low += (x - this.low) * c; return amount < 0 ? x + (this.low - x) * -amount : x + (x - this.low) * amount * 1.5; }
}

/* Which kind of drive a track has now. Another kind comes in from the clean sound. */
export class Driver {
  constructor() { this.kind = -1; this.on = 1; this.tone = 0; }
  run({ kind, tone }) {
    if (this.kind < 0) { this.kind = kind; this.tone = tone; }
    if (kind !== this.kind) { this.on -= .05; if (this.on <= 0) { this.on = 0; this.kind = kind; } } else if (this.on < 1) this.on = Math.min(1, this.on + .05);
    this.tone += (tone - this.tone) * .03; if (tone === 0 && Math.abs(this.tone) < .001) this.tone = 0;
  }
}

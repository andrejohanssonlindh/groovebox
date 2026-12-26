/* How long a ducked track takes to come back after a kick, in seconds, for a knob from 0 to 1. */
export const duckTime = v => .06 * Math.pow(16, v);
/* How long it stays down first */
export const stayTime = v => v * v * .4;
export const DUCK_FROM = ['Kick drum', 'Each beat', 'Half beats'];

/* Echoes and reverb that make way: they are turned down while something plays, and come up in the gaps. */
export class MakeWay {
  constructor(sampleRate) { this.amount = 0; this.env = 0; this.gain = 1; this.down = 1 - Math.exp(-1 / (sampleRate * .004)); this.up = 1 - Math.exp(-1 / (sampleRate * .16)); }
  /* Follows what goes in, and returns how loud the effect should be */
  follow(l, r, n) {
    if (this.amount === 0) { this.env = 0; return this.gain = 1; }
    for (let i = 0; i < n; i++) { const x = Math.abs(l[i]) + Math.abs(r[i]); this.env += (x - this.env) * (x > this.env ? this.down : this.up); }
    return this.gain = 1 - this.amount * Math.min(1, this.env * 7);
  }
}

/* What makes ducked sounds dip: hit by each kick drum, or by the beat */
export class Ducker {
  constructor(sampleRate) { this.rate = sampleRate / 16; this.kick = 0; this.dip = 0; this.fall = .9982; this.from = 0; this.stay = 0; this.left = 0; this.wet = 0; } // it is worked out every 16 samples
  set(what, value) { if (what === 'length') this.fall = Math.exp(-1 / this.rate / duckTime(value)); else if (what === 'stay') this.stay = Math.round(stayTime(value) * this.rate); else this[what] = value; }
  dive() { this.kick = 1; this.left = this.stay; }
  drum() { if (!this.from) this.dive(); }
  beat(step) { if (this.from && step % (this.from === 1 ? 4 : 2) === 0) this.dive(); }
  run() { if (this.left > 0) this.left--; else this.kick *= this.fall; const goal = this.kick * this.kick; this.dip += (goal - this.dip) * (goal > this.dip ? .12 : .06); } // about 3 ms down, a fifth of a second back
}

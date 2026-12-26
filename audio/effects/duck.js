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

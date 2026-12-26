/* Follows the clock of another box: 24 ticks to a beat, 6 to a step, each with the time it was heard.
   A line is fitted through the ticks, so that jitter in their arrival is not heard. Times are in seconds on the audio clock. */
const SETTLED = 6, MEMORY = 24, LOST = .5; // ticks before the tempo is believed, ticks it is averaged over, and seconds of silence before the clock counts as gone

export class Follower {
  constructor() { this.on = false; this.forget(); }
  forget() { this.count = -1; this.fits = 0; this.at = 0; this.last = -Infinity; this.period = 0; this.base = 0; this.armed = -1; this.rolling = false; this.gone = true; }
  get settled() { return this.on && !this.gone && this.fits >= SETTLED; }
  get bpm() { return Math.max(30, Math.min(300, 2.5 / this.period)); }

  /* One tick. Says from which step the music begins with it, or -1. bpm: a first guess */
  tick(at, bpm) {
    this.count++; this.last = at; this.gone = false;
    const off = at - this.at - this.period;
    if (!this.fits || Math.abs(off) > this.period * (this.fits < SETTLED ? .9 : .4)) { if (!this.fits || this.fits >= SETTLED) this.period = 2.5 / bpm; else this.period = Math.max(.008, Math.min(.085, at - this.at)); this.at = at; this.fits = 1; } // the tempo jumped: start the line afresh. The count goes on
    else { const n = Math.min(++this.fits, MEMORY); this.at += this.period + off * 2 * (2 * n - 1) / (n * (n + 1)); this.period += off * 6 / (n * (n + 1)); }
    if (this.armed < 0) return -1;
    const from = this.armed; this.armed = -1; this.base = this.count - from * 6; this.rolling = true; return from;
  }
  /* Where the other box is at a given time, in steps */
  place(now) { return (this.count + (now - this.at) / this.period - this.base) / 6; }
  /* Has it fallen silent? True once. */
  lost(now) { if (this.gone || now - this.last < LOST) return false; this.gone = true; this.fits = 0; this.rolling = false; return true; }
}

/* Tape delay, shared by all tracks. Echoes swap sides, and each one is darker and softer than the last.
   Changing the time or the tempo moves the tape speed, so the pitch slides as it would on a machine. */
import { MakeWay } from './duck.js';
export const DELAY_STEPS = [1, 2, 3, 4, 6, 8, .5, 4 / 3, 8 / 3, 5, 7, 16]; // in sixteenths. Jams store the place in this list, so new ones go last
export const freeTime = v => .001 * Math.pow(1500, v); // off the beat, in seconds
export const thinHertz = v => 27.5 * Math.pow(64, v);
const TINY = 1e-20; // keeps silent buffers away from very small numbers, which are slow to compute

const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);

export class TapeDelay {
  static memory(sampleRate) { return Math.ceil(sampleRate * 6.2); }
  /* memory: [left, right], or none to make it here */
  constructor(sampleRate, memory = null) {
    this.sr = sampleRate; this.size = TapeDelay.memory(sampleRate); [this.l, this.r] = memory || [new Float32Array(this.size), new Float32Array(this.size)]; this.at = 0;
    this.time = sampleRate * .4; this.target = this.time; this.bpm = 104;
    this.steps = 3; this.repeats = .45; this.tone = .5; this.wobble = .3; this.boost = 0; // boost: extra repeats during a throw
    this.way = 0; this.free = .5; this.thin = 1 / 3; this.width = 1; this.dirt = 0; this.room = 0; this.w = 1; this.d = 0; this.wet = 1; this.space = 0;
    this.duck = new MakeWay(sampleRate);
    this.lowL = this.lowR = this.cutL = this.cutR = 0; this.slow = 0; this.fast = 0;
    this.outL = 0; this.outR = 0; this.fb = this.repeats;
    this.update();
  }
  set(name, value) { if (name === 'time') this.steps = DELAY_STEPS[value] || 3; else if (name === 'duck') this.duck.amount = value; else this[name] = value; this.update(); }
  setTempo(bpm) { this.bpm = bpm; this.update(); }
  update() {
    this.target = Math.min(this.size - 400, this.way ? this.sr * freeTime(this.free) : this.sr * 15 / this.bpm * this.steps); this.slide = this.way ? .0006 : .00012; // off the beat it follows faster, for sweeps
    this.low = 1 - Math.exp(-2 * Math.PI * (900 * Math.pow(2, this.tone * 3.2)) / this.sr);
    this.high = 1 - Math.exp(-2 * Math.PI * thinHertz(this.thin) / this.sr);
  }
  read(buf, back) { // four-point curve between samples
    let p = this.at - back; if (p < 0) p += this.size;
    const i = Math.floor(p), f = p - i, n = this.size;
    const a = buf[(i + n - 1) % n], b = buf[i % n], c = buf[(i + 1) % n], d = buf[(i + 2) % n];
    const k1 = .5 * (c - a), k2 = a - 2.5 * b + 2 * c - .5 * d, k3 = .5 * (d - a) + 1.5 * (b - c);
    return ((k3 * f + k2) * f + k1) * f + b;
  }
  /* Adds the echoes of inL and inR to outL and outR, and some of them to the reverb. pump: how loud ducking lets them be */
  process(inL, inR, outL, outR, n, roomL = null, roomR = null, pump = 1) {
    const wet = this.duck.follow(inL, inR, n) * pump, rise = (wet - this.wet) / n, w = Math.abs(this.width - this.w) < .001 ? this.width : this.w + (this.width - this.w) * .03; this.w = w;
    this.d += (this.dirt - this.d) * .03; if (this.d < .001) this.d = 0; this.space += (this.room - this.space) * .03;
    const pre = 1 + 7 * this.d * this.d, post = 1 / pre, loud = Math.pow(pre, .6), send = this.space * this.space * 1.5;
    for (let i = 0; i < n; i++) {
      this.time += (this.target - this.time) * this.slide;
      this.slow += .7 / this.sr; if (this.slow >= 1) this.slow -= 1;
      this.fast += 5.3 / this.sr; if (this.fast >= 1) this.fast -= 1;
      const sway = this.wobble * this.wobble * (Math.sin(6.28318 * this.slow) * 70 + Math.sin(6.28318 * this.fast) * 7);
      const l = this.read(this.l, this.time + sway + 80), r = this.read(this.r, this.time + sway * .93 + 80);
      this.fb += (Math.max(this.repeats * .92, this.boost) - this.fb) * .001;
      // Darker, thinner, a little squashed: what one pass over the tape does
      this.lowL += (l - this.lowL) * this.low; this.lowR += (r - this.lowR) * this.low;
      this.cutL += (this.lowL - this.cutL) * this.high; this.cutR += (this.lowR - this.cutR) * this.high;
      let el = this.lowL - this.cutL, er = this.lowR - this.cutR; const mono = (inL[i] + inR[i]) * .5;
      this.l[this.at] = sat((mono * .75 + inL[i] * .25 + er * this.fb) * pre) * post + TINY;
      this.r[this.at] = sat((inR[i] * .25 + el * this.fb) * pre) * post + TINY;
      if (++this.at >= this.size) this.at = 0;
      if (w !== 1) { const m = (el + er) * .5; el = m + (el - m) * w; er = m + (er - m) * w; }
      this.wet += rise; const g = this.wet * loud; el *= g; er *= g;
      outL[i] += el; outR[i] += er; if (send > 1e-5 && roomL) { roomL[i] += el * send; roomR[i] += er * send; }
    }
    this.wet = wet;
  }
}

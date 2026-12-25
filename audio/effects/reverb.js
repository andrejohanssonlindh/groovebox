/* One shared reverb with two characters, plate and spring, until one of them wins by ear. */
const TINY = 1e-20;

class Line {
  constructor(length) { this.buf = new Float32Array(length); this.n = length; this.at = 0; }
  push(x) { this.buf[this.at] = x + TINY; if (++this.at >= this.n) this.at = 0; }
  get end() { return this.buf[this.at]; }
  allpass(x, g) { const d = this.buf[this.at], v = x - g * d; this.push(v); return d + g * v; }
}

/* Plate: smeared input, then eight delays feeding each other */
class Plate {
  constructor(sr) {
    const ms = t => Math.max(8, Math.round(sr * t / 1000));
    this.smearL = [4.7, 3.6, 12.7, 9.3].map(t => new Line(ms(t))); this.smearR = [4.9, 3.4, 12.3, 9.7].map(t => new Line(ms(t)));
    this.times = [29.7, 33.1, 37.9, 41.3, 45.7, 50.3, 56.9, 61.1]; this.lines = this.times.map(t => new Line(ms(t)));
    this.damp = new Float64Array(8); this.gain = new Float64Array(8); this.d = new Float64Array(8); this.shade = .4;
  }
  tune(sr, seconds, tone) {
    for (let i = 0; i < 8; i++) this.gain[i] = Math.pow(10, -3 * this.times[i] / 1000 / seconds);
    this.shade = 1 - Math.exp(-2 * Math.PI * (1400 * Math.pow(2, tone * 3)) / sr);
  }
  run(l, r, out) {
    for (let k = 0; k < 4; k++) { l = this.smearL[k].allpass(l, k < 2 ? .72 : .6); r = this.smearR[k].allpass(r, k < 2 ? .72 : .6); }
    let sum = 0;
    for (let i = 0; i < 8; i++) { this.damp[i] += (this.lines[i].end - this.damp[i]) * this.shade; this.d[i] = this.damp[i] * this.gain[i]; sum += this.d[i]; }
    sum *= .25;
    for (let i = 0; i < 8; i++) this.lines[i].push((i & 1 ? r : l) * .5 + this.d[i] - sum);
    out[0] = (this.d[0] - this.d[2] + this.d[4] - this.d[6] + this.d[1] * .4) * .85; out[1] = (this.d[1] - this.d[3] + this.d[5] - this.d[7] + this.d[0] * .4) * .85;
  }
}

/* Spring: high notes travel slower than low ones, which gives the drip. A long chain of allpasses does the slowing. */
const STAGES = 34;
class Coil {
  constructor(sr, ms, stretch) {
    this.loop = new Line(Math.round(sr * ms / 1000)); this.k = stretch;
    this.x = new Float32Array(STAGES * stretch); this.y = new Float32Array(STAGES * stretch); this.at = 0; this.low = 0; this.low2 = 0; this.cut = 0; this.gain = .5; this.shade = .5; this.ms = ms;
  }
  tune(sr, seconds, tone) { this.gain = -Math.min(.95, Math.pow(10, -3 * (this.ms + 6) / 1000 / seconds)); this.shade = 1 - Math.exp(-2 * Math.PI * (1800 + 3200 * tone) / sr); this.thin = 1 - Math.exp(-2 * Math.PI * 160 / sr); }
  run(input) {
    let x = input + this.loop.end * this.gain;
    const at = this.at;
    for (let s = 0; s < STAGES; s++) { const i = s * this.k + at, y = .58 * x + this.x[i] - .58 * this.y[i]; this.x[i] = x + TINY; this.y[i] = y + TINY; x = y; }
    if (++this.at >= this.k) this.at = 0;
    this.low += (x - this.low) * this.shade; this.low2 += (this.low - this.low2) * this.shade; this.cut += (this.low2 - this.cut) * this.thin;
    const out = this.low2 - this.cut; this.loop.push(out); return out;
  }
}
class Spring {
  constructor(sr) { const k = sr > 60000 ? 8 : 4; this.a = new Coil(sr, 37, k); this.b = new Coil(sr, 47, k); this.c = new Coil(sr, 59, k); }
  tune(sr, seconds, tone) { this.a.tune(sr, seconds, tone); this.b.tune(sr, seconds, tone); this.c.tune(sr, seconds, tone); }
  run(l, r, out) { const x = (l + r) * .5, a = this.a.run(x), b = this.b.run(x), c = this.c.run(x); out[0] = (a + c * .3) * .85; out[1] = (b + c * .3) * .85; }
}

export class Reverb {
  constructor(sampleRate) {
    this.sr = sampleRate; this.kinds = [new Plate(sampleRate), new Spring(sampleRate)]; this.out = new Float64Array(2);
    this.type = 0; this.decay = .45; this.tone = .5; this.mix = 0; this.update();
  }
  set(name, value) { this[name] = value; this.update(); }
  update() { const seconds = .35 * Math.pow(16, this.decay); this.kinds[0].tune(this.sr, seconds, this.tone); this.kinds[1].tune(this.sr, seconds * 1.5, this.tone); }
  process(inL, inR, outL, outR, n) {
    const o = this.out;
    for (let i = 0; i < n; i++) {
      this.mix += (this.type - this.mix) * .0006; // changing character fades instead of jumping
      if (this.mix < .999) { this.kinds[0].run(inL[i] * (1 - this.mix), inR[i] * (1 - this.mix), o); outL[i] += o[0]; outR[i] += o[1]; }
      if (this.mix > .001) { this.kinds[1].run(inL[i] * this.mix, inR[i] * this.mix, o); outL[i] += o[0]; outR[i] += o[1]; }
    }
  }
}

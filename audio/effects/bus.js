/* The glue on the whole mix: a slow compressor that listens to everything at once, then tape. */
export const biteTime = v => .0005 * Math.pow(256, v), restTime = v => .04 * Math.pow(16, v); // how fast the glue takes hold and lets go, in seconds
const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);

export class Bus {
  constructor(sampleRate) {
    this.sr = sampleRate; this.glue = .4; this.tape = .3; this.g = 0; this.t = 0;
    this.bite = .5; this.rest = .5; this.bass = .25; this.soft = .5; this.body = 0; this.wow = 0; this.s = .5; this.b = 0; this.w = 0;
    this.bL = this.bR = 0; this.deep = 1 - Math.exp(-2 * Math.PI * 110 / sampleRate);
    this.size = 4096; this.l = new Float32Array(this.size); this.r = new Float32Array(this.size); this.at = 0; this.slow = 0; this.fast = 0; // a short stretch of tape, for the wow
    this.env = 0; this.gain = 1; this.side = 0; this.reduction = 0;
    this.eL = this.eR = this.dL = this.dR = 0; this.em = 1 - Math.exp(-2 * Math.PI * 2600 / sampleRate);
  }
  /* n is one short chunk: the compressor makes one decision per chunk and glides to it */
  process(l, r, n) {
    this.g += (this.glue - this.g) * .01; this.t += (this.tape - this.t) * .01;
    let loud = 0;
    for (let i = 0; i < n; i++) { const m = (l[i] + r[i]) * .5; this.side += (m - this.side) * .012; const a = Math.abs(m - this.side * (1 - this.bass)); if (a > loud) loud = a; } // bass counts for less, so the kick does not pump everything
    const dt = n / this.sr; this.env += (loud - this.env) * (1 - Math.exp(-dt / (loud > this.env ? biteTime(this.bite) : restTime(this.rest))));
    const over = 20 * Math.log10(Math.max(this.env, 1e-6)) - (-7 - 7 * this.g), ratio = 1 + 2.2 * this.g;
    const knee = over <= -4 ? 0 : over >= 4 ? over : (over + 4) * (over + 4) / 16;
    this.reduction = knee * (1 - 1 / ratio);
    const target = Math.pow(10, (-this.reduction + 1.2 * this.g * this.g + 1.7 * this.g) / 20), step = (target - this.gain) / n;
    const drive = .8 + 2.6 * this.t, back = (1 + .42 * this.t) / drive, blend = Math.min(1, this.t * 5);
    this.s += (this.soft - this.s) * .01; this.b += (this.body - this.b) * .01; if (this.body === 0 && this.b < .001) this.b = 0;
    const hot = this.s === .5 ? .7 : 1.4 * this.s, cool = this.s === .5 ? .41 : hot / (1 + hot);
    for (let i = 0; i < n; i++) {
      this.gain += step; let a = l[i] * this.gain, b = r[i] * this.gain;
      if (blend > .001) { // highs go in hotter and come out turned down again, so they soften first
        this.eL += (a - this.eL) * this.em; this.eR += (b - this.eR) * this.em;
        const x = sat((a + hot * (a - this.eL)) * drive) * back, y = sat((b + hot * (b - this.eR)) * drive) * back;
        this.dL += (x - this.dL) * this.em; this.dR += (y - this.dR) * this.em;
        a += (x - cool * (x - this.dL) - a) * blend; b += (y - cool * (y - this.dR) - b) * blend;
      }
      if (this.b > 0) { this.bL += (a - this.bL) * this.deep; this.bR += (b - this.bR) * this.deep; const less = 1 - .18 * this.b; a = (a + this.bL * this.b * 1.1) * less; b = (b + this.bR * this.b * 1.1) * less; }
      l[i] = a; r[i] = b;
    }
    this.sway(l, r, n);
  }
  /* Uneven tape speed: the pitch of everything drifts up and down. At zero nothing is delayed. */
  sway(l, r, n) {
    const mask = this.size - 1;
    for (let i = 0; i < n; i++) {
      this.w += (this.wow - this.w) * .0002; if (this.wow === 0 && this.w < .0005) this.w = 0;
      this.l[this.at] = l[i]; this.r[this.at] = r[i];
      if (this.w > 0) {
        this.slow += .55 / this.sr; if (this.slow >= 1) this.slow -= 1; this.fast += 4.1 / this.sr; if (this.fast >= 1) this.fast -= 1;
        const back = this.w * this.w * this.sr * (.018 + .015 * Math.sin(6.28318 * this.slow) + .0012 * Math.sin(6.28318 * this.fast)), p = this.at - back + this.size, k = Math.floor(p), f = p - k;
        l[i] = this.curve(this.l, k & mask, f, back); r[i] = this.curve(this.r, k & mask, f, back);
      }
      this.at = this.at + 1 & mask;
    }
  }
  curve(buf, i, f, back) {
    const mask = this.size - 1, b = buf[i], c = buf[i + 1 & mask]; if (back < 2) return b + (c - b) * f;
    const a = buf[i - 1 & mask], d = buf[i + 2 & mask], k1 = .5 * (c - a), k2 = a - 2.5 * b + 2 * c - .5 * d, k3 = .5 * (d - a) + 1.5 * (b - c); return ((k3 * f + k2) * f + k1) * f + b;
  }
}

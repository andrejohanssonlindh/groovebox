/* The glue on the whole mix: a slow compressor that listens to everything at once, then tape. */
const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);

export class Bus {
  constructor(sampleRate) {
    this.sr = sampleRate; this.glue = .4; this.tape = .3; this.g = 0; this.t = 0;
    this.env = 0; this.gain = 1; this.side = 0; this.reduction = 0;
    this.eL = this.eR = this.dL = this.dR = 0; this.em = 1 - Math.exp(-2 * Math.PI * 2600 / sampleRate);
  }
  /* n is one short chunk: the compressor makes one decision per chunk and glides to it */
  process(l, r, n) {
    this.g += (this.glue - this.g) * .01; this.t += (this.tape - this.t) * .01;
    let loud = 0;
    for (let i = 0; i < n; i++) { const m = (l[i] + r[i]) * .5; this.side += (m - this.side) * .012; const a = Math.abs(m - this.side * .75); if (a > loud) loud = a; } // bass counts for less, so the kick does not pump everything
    const dt = n / this.sr; this.env += (loud - this.env) * (1 - Math.exp(-dt / (loud > this.env ? .008 : .16)));
    const over = 20 * Math.log10(Math.max(this.env, 1e-6)) - (-7 - 7 * this.g), ratio = 1 + 2.2 * this.g;
    const knee = over <= -4 ? 0 : over >= 4 ? over : (over + 4) * (over + 4) / 16;
    this.reduction = knee * (1 - 1 / ratio);
    const target = Math.pow(10, (-this.reduction + 1.2 * this.g * this.g + 1.7 * this.g) / 20), step = (target - this.gain) / n;
    const drive = .8 + 2.6 * this.t, back = (1 + .42 * this.t) / drive, blend = Math.min(1, this.t * 5);
    for (let i = 0; i < n; i++) {
      this.gain += step; let a = l[i] * this.gain, b = r[i] * this.gain;
      if (blend > .001) { // highs go in hotter and come out turned down again, so they soften first
        this.eL += (a - this.eL) * this.em; this.eR += (b - this.eR) * this.em;
        const x = sat((a + .7 * (a - this.eL)) * drive) * back, y = sat((b + .7 * (b - this.eR)) * drive) * back;
        this.dL += (x - this.dL) * this.em; this.dR += (y - this.dR) * this.em;
        a += (x - .41 * (x - this.dL) - a) * blend; b += (y - .41 * (y - this.dR) - b) * blend;
      }
      l[i] = a; r[i] = b;
    }
  }
}

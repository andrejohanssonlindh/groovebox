/* Effects on the whole mix that last only while a finger is down. Everything fades in and out, so nothing clicks.
   filter: -1 darkest .. 1 thinnest. crush: 0 .. 1. */
export class Performance {
  constructor(sampleRate) {
    this.sr = sampleRate; this.filter = 0; this.f = 0; this.crush = 0; this.c = 0;
    this.a1 = this.b1 = this.a2 = this.b2 = 0; this.holdL = this.holdR = 0; this.count = 0; this.on = 0;
  }
  process(l, r, n) {
    const ease = 1 - Math.exp(-n / this.sr / .018);
    const was = this.f; this.f += (this.filter - this.f) * ease; if (was * this.f < 0) this.f = 0; // darker and thinner meet at untouched
    this.c += (this.crush - this.c) * ease;
    if (this.filter === 0 && Math.abs(this.f) < .002) this.f = 0;
    if (this.crush === 0 && this.c < .002) this.c = 0;
    if (this.f !== 0 || this.on > 0) {
      const dark = (this.f || was) < 0, x = Math.abs(this.f), hz = dark ? 20000 * Math.pow(2, -7.4 * x) : 20 * Math.pow(2, 8.2 * x);
      const g = Math.tan(Math.PI * Math.min(hz, this.sr * .45) / this.sr), k = 1.4 - .7 * Math.min(1, x * 2), d = 1 / (1 + g * (g + k)), step = (Math.min(1, x * 12) - this.on) / n;
      for (let i = 0; i < n; i++) {
        this.on += step;
        let h = (l[i] - (g + k) * this.a1 - this.b1) * d, b = g * h + this.a1; this.a1 = g * h + b; let w = g * b + this.b1; this.b1 = g * b + w;
        l[i] += ((dark ? w : h) - l[i]) * this.on;
        h = (r[i] - (g + k) * this.a2 - this.b2) * d; b = g * h + this.a2; this.a2 = g * h + b; w = g * b + this.b2; this.b2 = g * b + w;
        r[i] += ((dark ? w : h) - r[i]) * this.on;
      }
      if (this.f === 0) this.on = this.a1 = this.b1 = this.a2 = this.b2 = 0;
    }
    if (this.c > 0) {
      const every = 1 + this.c * this.c * 26, bits = Math.pow(2, 9 - 5.5 * this.c), mix = Math.min(1, this.c * 8);
      for (let i = 0; i < n; i++) {
        if (++this.count >= every) { this.count -= every; this.holdL = Math.round(l[i] * bits) / bits; this.holdR = Math.round(r[i] * bits) / bits; }
        l[i] += (this.holdL - l[i]) * mix; r[i] += (this.holdR - r[i]) * mix;
      }
    }
  }
}

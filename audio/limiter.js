/* Safety limiter, always last. The gain drops at once when a peak would pass the ceiling
   and recovers slowly. Broken numbers become silence instead of a loud pop. */
const CEILING = .95;

export class Limiter {
  constructor(sampleRate) { this.gain = 1; this.release = 1 - Math.exp(-1 / (sampleRate * .15)); }

  process(left, right, n) {
    for (let i = 0; i < n; i++) {
      let l = left[i], r = right[i];
      if (!Number.isFinite(l)) l = 0;
      if (!Number.isFinite(r)) r = 0;
      const peak = Math.max(Math.abs(l), Math.abs(r));
      this.gain += (1 - this.gain) * this.release;
      if (peak * this.gain > CEILING) this.gain = CEILING / peak;
      left[i] = l * this.gain; right[i] = r * this.gain;
    }
  }
}

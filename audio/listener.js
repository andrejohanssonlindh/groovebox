/* Plays one piece of sound on its own, after everything else and past the recorder: to hear a cut before it is used, or to play it into other gear.
   A sample is { rate, channels, data }, 16-bit, at the rate of the engine. Another one can take over at any time; the first fades out under it. */
const FADE = .004; // seconds

class Reader {
  constructor() { this.data = null; this.channels = 1; this.at = 0; this.wait = 0; this.loop = false; this.level = 0; this.goal = 0; }
}
export class Listener {
  constructor(sampleRate) { this.sr = sampleRate; this.step = 1 / (sampleRate * FADE); this.now = new Reader(); this.old = new Reader(); }
  get playing() { return this.now.data !== null && this.now.goal > 0; }
  get busy() { return this.now.data !== null || this.old.data !== null; }
  play({ channels, data }, loop, wait = 0) {
    const was = this.now; this.now = this.old; this.old = was; was.goal = 0;
    Object.assign(this.now, { data: data.length >= channels ? data : null, channels, at: 0, wait: Math.round(wait * this.sr), loop: !!loop, level: 1, goal: 1 }); // the attack is not faded in
  }
  stop() { this.now.goal = 0; }
  /* Adds to what is there. True when a sound that plays once has just come to its end. */
  render(left, right, n) { this.run(this.old, left, right, n); return this.run(this.now, left, right, n); }
  run(r, left, right, n) {
    const { data, channels } = r; if (!data) return false; const frames = data.length / channels, two = channels === 2;
    for (let i = 0; i < n; i++) {
      if (r.level !== r.goal) { r.level = Math.max(0, r.level - this.step); if (r.level === 0) { r.data = null; return false; } }
      if (r.wait > 0) { r.wait--; continue; }
      if (r.at >= frames) { if (r.loop) r.at = 0; else { r.data = null; return r.goal > 0; } }
      const k = r.at++ * channels, g = r.level / 32768; left[i] += data[k] * g; right[i] += data[two ? k + 1 : k] * g;
    }
    return false;
  }
}

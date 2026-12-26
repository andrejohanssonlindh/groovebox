/* Glitch: takes hold of what just played and mangles it, in nine ways. It keeps the last seconds in a loop of memory and
   plays from there with a reading head that can stay, jump, turn round or slow down. When nothing is going on the head
   sits right at the end, so sound passes through untouched and without delay. Every jump is a short crossfade.
   It goes off by itself on steps of the beat, by chance, or for as long as a finger holds it. */
export const GLITCHES = ['Stutter', 'Cut up', 'Backwards', 'Brake', 'Skip', 'Crumbs', 'Chop', 'Broken', 'Surprise'];
const [STUTTER, CUT, BACK, BRAKE, SKIP, CRUMBS, CHOP, BROKEN, ANY] = GLITCHES.keys();
export const SIZES = [1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 2], LASTS = [1, 2, 3, 4, 6, 8, 16]; // in steps
const from = (list, v) => list[Math.max(0, Math.min(list.length - 1, Math.round(v * (list.length - 1))))];
export const sizeOf = v => from(SIZES, v), lastsOf = v => from(LASTS, v), chanceOf = v => v * v;
const FADE = 128, TINY = 1e-20;

export class Glitch {
  static memory(sampleRate) { return Math.ceil(sampleRate * 8); }
  constructor(sampleRate, memory = null) {
    this.sr = sampleRate; this.size = Glitch.memory(sampleRate); [this.l, this.r] = memory || [new Float32Array(this.size), new Float32Array(this.size)];
    this.mode = STUTTER; this.often = .5; this.lasts = 1 / 6; this.piece = .4; this.pitch = 0;
    this.held = false; this.heldMode = STUTTER; this.amount = .5; this.wasHeld = false; this.asked = STUTTER;
    this.on = false; this.kind = STUTTER; this.left = 0; this.last = -1; this.step = sampleRate * .144; this.seed = 7321;
    this.at = 0; this.now = 0; this.mark = 0;                          // where it writes, how much it has written, where a loop starts
    this.back = 0; this.speed = 1; this.oldBack = 0; this.oldSpeed = 1; // the head, and the one before it, which fades out
    this.fade = 0; this.fades = FADE; this.restL = this.restR = 0; this.t = 0; this.length = Infinity; this.turn = 0; this.turns = 0; this.slow = 0;
    this.gain = 1; this.open = 1; this.every = 1; this.bits = 0; this.count = 0; this.keepL = this.keepR = 0; this.dirt = 0;
  }
  luck() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return (x >>> 0) / 4294967296; }
  /* An amount of null lets go. More is finer. */
  hold(mode, amount) { this.held = amount !== null; if (this.held) { this.heldMode = mode; this.amount = Math.max(0, Math.min(1, amount)); } }

  get fine() { return this.held ? this.amount : 1 - this.piece; }
  get samples() { return Math.max(400, sizeOf(1 - this.fine) * this.step); }
  shift(always = false) { return this.held || this.pitch === 0 || !always && this.luck() < .5 ? 1 : Math.pow(2, this.pitch); }

  jump(back, speed = 1, fades = FADE) {
    if (this.fade > 0) { // in the middle of another jump: what was left of that one dies away by itself
      const f = this.fade / this.fades; this.restL += (this.read(this.l, this.oldBack) - this.read(this.l, this.back)) * f; this.restR += (this.read(this.r, this.oldBack) - this.read(this.r, this.back)) * f;
    }
    this.oldBack = this.back; this.oldSpeed = this.speed; this.fades = this.fade = fades;
    this.back = Math.max(0, Math.min(this.size - 8, back)); this.speed = speed;
  }
  begin(mode, steps) {
    this.kind = mode === ANY ? Math.floor(this.luck() * ANY) : mode; this.on = true; this.left = steps; this.mark = this.now; this.turn = 0; this.turns = 0;
    this.open = 1; this.every = 1; this.bits = 0; this.count = 0; this.t = 0; if (this.back !== 0 || this.speed !== 1) this.jump(0);
    const long = steps === Infinity ? this.step * (6 - 5 * this.amount) : this.step * steps;
    if (this.kind === BRAKE) { this.length = Infinity; this.slow = 1 / long; }
    else if (this.kind === STUTTER) this.length = this.samples;
    else if (this.kind === SKIP) this.length = this.scrap();
    else { this.turn = -1; this.next(); }
  }
  end() { this.on = false; this.open = 1; this.every = 1; this.bits = 0; this.length = Infinity; if (this.back !== 0 || this.speed !== 1) this.jump(0); }
  scrap() { return this.sr * (.012 + .07 * this.luck() * (1.2 - this.fine)); }

  /* One piece is over: what comes next? */
  next() {
    const { step } = this; this.turn++; this.t = 0;
    switch (this.kind) {
      case STUTTER: { // the same piece again, higher or lower each time if asked to
        if (this.now - this.mark > this.size * .8) this.mark = this.now - this.samples; // held for very long: a newer piece
        const speed = this.held ? 1 : Math.pow(2, Math.max(-2, Math.min(2, this.pitch * this.turn / 4))), size = this.samples;
        this.length = size / speed; this.jump(this.now - this.mark, speed); break;
      }
      case CUT: { // pieces from the last bar, always from the same place in a step, so that they stay in time
        const size = Math.max(step / 2, this.samples), most = Math.floor(Math.min(16, (this.size - size * 2) / step)), speed = this.shift();
        this.length = size; this.jump(Math.ceil(this.luck() * most) * step, speed); break;
      }
      case BACK: this.length = Math.min(step * 4, this.samples * 4); this.jump(0, -this.shift(true)); break;
      case SKIP: // a scratched record: a scrap a few times, then on
        if (this.turns-- > 0) this.jump(this.now - this.mark, 1, 10);
        else { this.turns = 2 + Math.floor(this.luck() * 7); this.length = this.scrap(); this.mark = this.now; this.jump(0, 1, 10); }
        break;
      case CRUMBS: { const size = this.sr * (.02 + .1 * (1 - this.fine) * (.4 + .6 * this.luck())), x = this.luck(), speed = (x < .2 ? .5 : x < .7 ? 1 : x < .85 ? 2 : -1) * this.shift(); this.length = size; this.jump(size * 2.5 + this.luck() * step * 4, speed); break; }
      case CHOP: this.length = this.samples; this.open = this.turn % 2 ? 0 : 1; break;
      case BROKEN: { const hard = .3 + .7 * this.fine; this.length = Math.max(this.samples, step / 4); this.every = 1 + this.luck() ** 2 * 40 * hard; this.bits = Math.pow(2, 7 - 5.5 * hard * this.luck()); this.open = this.luck() < .22 * hard ? 0 : 1; break; }
    }
  }

  read(buf, back) {
    let p = this.at - back; if (p < 0) p += this.size;
    const n = this.size, i = Math.floor(p), f = p - i, b = buf[i % n]; if (f === 0) return b;
    const c = buf[(i + 1) % n]; if (back < 2) return b + (c - b) * f;
    const a = buf[(i + n - 1) % n], d = buf[(i + 2) % n], k1 = .5 * (c - a), k2 = a - 2.5 * b + 2 * c - .5 * d, k3 = .5 * (d - a) + 1.5 * (b - c);
    return ((k3 * f + k2) * f + k1) * f + b;
  }

  /* Works on l and r in place. position: in steps; stepLength: one step in samples */
  process(l, r, n, position, stepLength) {
    this.step = stepLength; const step = Math.floor(position);
    if (this.held) { if (!this.wasHeld || this.asked !== this.heldMode) { this.asked = this.heldMode; this.begin(this.asked, Infinity); } else if (this.asked === ANY && step !== this.last && step % 4 === 0) this.begin(ANY, Infinity); }
    else if (this.wasHeld) this.end();
    else if (step !== this.last) {
      if (this.on && --this.left <= 0) this.end();
      if (!this.on && this.often > 0 && this.luck() < chanceOf(this.often)) this.begin(this.mode, lastsOf(this.lasts));
    }
    this.wasHeld = this.held; this.last = step;
    for (let i = 0; i < n; i++) {
      if (++this.at >= this.size) this.at = 0;
      this.l[this.at] = l[i] + TINY; this.r[this.at] = r[i] + TINY; this.now++;
      if (!this.on && this.fade === 0 && this.gain === 1 && this.dirt === 0 && this.restL === 0 && this.restR === 0) continue;
      if (this.on && ++this.t >= this.length) this.next();
      if (this.back !== 0 || this.fade > 0) {
        let x = this.read(this.l, this.back), y = this.read(this.r, this.back);
        if (this.fade > 0) { const f = this.fade / this.fades; x += (this.read(this.l, this.oldBack) - x) * f; y += (this.read(this.r, this.oldBack) - y) * f; this.oldBack = Math.max(0, Math.min(this.size - 8, this.oldBack + 1 - this.oldSpeed)); this.fade--; }
        l[i] = x; r[i] = y;
      }
      if (this.restL !== 0 || this.restR !== 0) { l[i] += this.restL; r[i] += this.restR; this.restL *= .97; this.restR *= .97; if (Math.abs(this.restL) + Math.abs(this.restR) < 1e-6) this.restL = this.restR = 0; }
      if (this.kind === BRAKE && this.on) { this.speed = Math.max(0, this.speed - this.slow); this.open = Math.min(1, this.speed * 6); }
      if (this.speed !== 1) this.back = Math.max(0, Math.min(this.size - 8, this.back + 1 - this.speed));
      const dirty = this.bits > 0 ? 1 : 0; this.dirt += (dirty - this.dirt) * .02; if (!dirty && this.dirt < .001) this.dirt = 0;
      if (this.dirt > 0) {
        if (++this.count >= this.every) { this.count = Math.max(0, this.count - this.every); const b = this.bits || 256; this.keepL = Math.round(l[i] * b) / b; this.keepR = Math.round(r[i] * b) / b; }
        l[i] += (this.keepL - l[i]) * this.dirt; r[i] += (this.keepR - r[i]) * this.dirt;
      }
      this.gain += (this.open - this.gain) * .015; if (this.open === 1 && this.gain > .9999) this.gain = 1;
      l[i] *= this.gain; r[i] *= this.gain;
    }
  }
}

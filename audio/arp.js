/* The arp: plays the notes that are held one after another, in time with the music. It sits between whoever holds notes, a hand or the
   sequencer, and the instrument, so a chord in a step is still a chord there and can be played whole again at any time.
   It always knows which notes are held, also while it is off, so that it can be switched on and off under a held chord.
   Nothing here allocates after the constructor. */
import { noteFor, padOf, pitchOf, REACH } from './instruments/sampler.js';
import { CHUNK } from './sequencer.js';

/* Ways through the notes. 'bass' returns to the lowest note before each of the others, 'chord' plays all of them together. */
export const ARPS = ['up', 'down', 'both', 'played', 'bass', 'outside', 'random', 'chord'];
export const ARP_SPEEDS = [.5, 2 / 3, 1, 4 / 3, 2, 3, 4, 8]; // steps from note to note
export const HAND = 1, STEPS = 2; // who holds a note
const MOST = 32, OCTAVES = 4, LINE = MOST * OCTAVES, TOGETHER = 8, BAR = 16, NONE = -1e9;
const GATHER = 12; // chunks to wait for the other notes of a chord played by hand, 4 ms, as they arrive one by one

export class Arp {
  constructor(type) {
    this.sampler = type === 'sampler'; this.on = false; this.way = 0; this.speed = 1; this.octaves = 1; this.pad = -1; this.seed = 9241;
    this.note = new Int16Array(MOST); this.accent = new Float32Array(MOST); this.who = new Uint8Array(MOST); this.held = 0; // in the order they came
    this.line = new Int16Array(LINE); this.lineAccent = new Float32Array(LINE); this.length = 0;
    this.sounding = new Int16Array(TOGETHER); this.count = 0; this.left = 0; // and for how many more samples
    this.running = false; this.wait = 0; this.byHand = false; this.idle = 99; this.turn = 0; this.low = -1; this.last = -1; this.skip = NONE; this.origin = 0; this.spot = NONE; this.clock = 0;
  }

  /* On a sampler it is about one pad, so that a beat on the others stays as it is */
  takes(note) { return this.on && (!this.sampler || padOf(note) === this.pad); }
  set(engine, i, { on, way, speed, octaves, pad = -1 }) {
    const was = this.on, before = this.pad, speed0 = this.speed; this.way = Math.max(0, ARPS.indexOf(way)); this.speed = ARP_SPEEDS[speed] || 1; this.octaves = Math.max(1, Math.min(OCTAVES, octaves | 0));
    if (this.running && this.speed !== speed0) { if (engine.seq.playing) this.origin = this.fits() ? 0 : Math.floor(engine.now() / BAR) * BAR; this.spot = this.spotAt(this.place(engine)); this.skip = NONE; }
    if (was === !!on && before === pad) return;
    this.quiet(engine, i); this.running = false; this.wait = 0; this.idle = 99;
    for (let k = 0; k < this.held; k++) { // held notes change hands
      const n = this.note[k]; this.on = was; this.pad = before; const had = this.takes(n); this.on = !!on; this.pad = pad; const has = this.takes(n);
      if (has && !had) engine.lift(i, n); else if (had && !has) engine.strike(i, n, this.accent[k]);
    }
    this.on = !!on; this.pad = pad;
  }

  find(note) { for (let k = 0; k < this.held; k++) if (this.note[k] === note) return k; return -1; }
  press(note, accent, who) {
    let k = this.find(note); if (this.takes(note) && !this.running && (!this.any() || who === STEPS)) { this.byHand = who === HAND; this.wait = this.byHand ? GATHER : 0; }
    if (k < 0) { if (this.held === MOST) return; k = this.held++; this.note[k] = note; this.who[k] = 0; }
    this.who[k] |= who; this.accent[k] = accent;
  }
  release(engine, i, note, who) {
    const k = this.find(note); if (k < 0) return;
    if (this.wait && !this.running && this.takes(note)) this.start(engine, i); // let go sooner than it could begin
    this.who[k] &= ~who; if (this.who[k]) return;
    this.held--; for (let j = k; j < this.held; j++) { this.note[j] = this.note[j + 1]; this.accent[j] = this.accent[j + 1]; this.who[j] = this.who[j + 1]; }
  }
  /* Everything is let go, and whoever calls this silences the instrument */
  clear() { this.held = this.count = 0; this.running = false; this.wait = 0; this.idle = 99; }
  any() { for (let k = 0; k < this.held; k++) if (this.takes(this.note[k])) return true; return false; }
  quiet(engine, i) { while (this.count) engine.lift(i, this.sounding[--this.count]); }

  lowest() { let low = 1e4; for (let k = 0; k < this.held; k++) if (this.takes(this.note[k])) low = Math.min(low, this.height(this.note[k])); return low; }

  // Time. A speed that fits in a bar follows the beat. One that does not counts from where the arp began, over the bar lines, so that every note gets its full time.
  fits() { return Math.abs(BAR / this.speed - Math.round(BAR / this.speed)) < 1e-6; }
  place(engine) {
    const q = engine.seq; if (!q.playing || q.step < 0) return engine.position - this.origin;
    return (Number.isInteger(this.speed * 2) ? engine.now() : q.straight()) - this.origin; // swing is for steps; thirds stay even
  }
  spotAt(at) { return Math.floor(at / this.speed + 1e-6); }
  clockOf(engine) { return engine.seq.playing ? engine.seq.runs : 0; }

  /* The first note sounds at once, except when the same chord comes again in the next step, which goes on at its speed. By hand, one that is
     played a little early stands for the note that would come next. */
  start(engine, i) {
    const q = engine.seq, clock = this.clockOf(engine); this.running = true; this.wait = 0;
    if (!this.byHand && this.idle <= 1 && this.clock === clock && this.lowest() === this.low) {
      const at = this.place(engine), spot = this.spotAt(at); // the first step of a variation is always heard: it only waits for a note that will come while it is held
      if (spot === this.spot && (q.place(q.tracks[i]) || q.reaches(i, (spot + 1) * this.speed - at))) return;
    }
    this.clock = clock; this.origin = !q.playing ? engine.position : this.fits() ? 0 : Math.round(engine.now()); this.skip = NONE; if (this.idle > 1) this.turn = 0;
    const at = this.place(engine), spot = this.spot = this.spotAt(at);
    if (this.byHand && (spot + 1) * this.speed - at < this.speed / 2) this.skip = spot + 1;
    this.step(engine, i);
  }
  /* Once for every chunk, after the sequencer. steps: how long a chunk lasts, in steps */
  run(engine, i, steps) {
    if (this.count && (this.left -= CHUNK) <= 0) this.quiet(engine, i);
    if (!this.on) return;
    if (!this.any()) { this.running = false; this.wait = 0; this.idle += steps; return; }
    if (!this.running) { if (this.wait && --this.wait) return; this.start(engine, i); this.idle = 0; return; }
    this.idle = 0; const clock = this.clockOf(engine); if (clock !== this.clock) { this.clock = clock; this.origin = clock ? 0 : engine.position; this.spot = this.skip = NONE; } // the music was started under it
    const spot = this.spotAt(this.place(engine)); if (spot === this.spot) return;
    this.spot = spot; const skipped = spot === this.skip; this.skip = NONE; if (!skipped) this.step(engine, i);
  }

  /* The same note so many octaves up, or -1 where there is none */
  up(note, octave) { if (!octave) return note; if (!this.sampler) return note + octave * 12 > 127 ? -1 : note + octave * 12; const s = pitchOf(note) + octave * 12; return s > REACH ? -1 : noteFor(padOf(note), s); }
  height(note) { return this.sampler ? pitchOf(note) + REACH : note; }
  /* Lays out the notes in the order they are gone through, or for a chord one octave of them */
  lay(from, to, sorted) {
    this.length = 0;
    for (let o = from; o < to; o++) for (let k = 0; k < this.held; k++) {
      if (!this.takes(this.note[k])) continue; const n = this.up(this.note[k], o); if (n < 0) continue;
      let at = this.length, twice = false; for (let j = 0; j < this.length; j++) if (this.line[j] === n) twice = true; if (twice) continue;
      if (sorted) for (; at > 0 && this.height(this.line[at - 1]) > this.height(n); at--) { this.line[at] = this.line[at - 1]; this.lineAccent[at] = this.lineAccent[at - 1]; }
      this.line[at] = n; this.lineAccent[at] = this.accent[k]; this.length++;
    }
  }
  pick(turn, n) {
    if (n < 2) return 0;
    switch (ARPS[this.way]) {
      case 'down': return n - 1 - turn % n;
      case 'both': { const k = turn % (2 * n - 2); return k < n ? k : 2 * n - 2 - k; }
      case 'bass': return turn % 2 ? 1 + (turn - 1) / 2 % (n - 1) : 0;
      case 'outside': { const k = turn % n; return k % 2 ? n - 1 - (k - 1) / 2 : k / 2; }
      case 'random': { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; const k = (x >>> 0) % (n - 1); return k < this.last ? k : k + 1; } // never the same one twice
      default: return turn % n;
    }
  }
  /* The next note. It starts over when the lowest one is another, which is what a new chord has. */
  step(engine, i) {
    this.quiet(engine, i); const low = this.lowest();
    if (low !== this.low) { this.low = low; this.turn = 0; } const way = ARPS[this.way], turn = this.turn++;
    if (way === 'chord') { const o = turn % this.octaves; this.lay(o, o + 1, true); if (!this.length) this.lay(0, 1, true); for (let k = 0; k < this.length && k < TOGETHER; k++) this.sound(engine, i, k); }
    else { this.lay(0, this.octaves, way !== 'played'); if (this.length) this.sound(engine, i, this.last = this.pick(turn, this.length)); }
    this.left = Math.max(.05, engine.seq.tracks[i].gate) * this.speed * 15 * engine.sr / engine.seq.bpm; // the Note length knob
  }
  sound(engine, i, k) { this.sounding[this.count++] = this.line[k]; engine.strike(i, this.line[k], this.lineAccent[k]); }
}

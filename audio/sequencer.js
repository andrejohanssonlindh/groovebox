/* The shared clock and what each track plays. Runs in the audio thread, so timing never depends on the screen.

   A pattern is { bars, steps: [{ tie, notes: [{ n, a, c, r, l }], k }], motion: { name: [value or null, ...] } }
   n note, a accent, c chance 0..1, r repeats within the step, l length in steps
   (only on tracks whose notes overlap freely, such as the sampler; elsewhere a step ties to the next). A null pattern is an empty variation.
   k, when a step has it, holds knobs set for that step alone, { name: value }. The sequencer only passes the step on, just before its notes.

   Positions are counted in sixteenths since play was pressed. A track's `origin` is the bar its variation
   counts from, so switching mid-bar keeps the place in the bar. */
export const CHUNK = 16; // samples between checks: a third of a millisecond
export const SLOTS = 8;
const MAX_NOTES = 8, MAX_OFFS = 32, MOST = 1024; // MOST: note numbers go up to here, the sampler having the highest

class TrackSequence {
  constructor() {
    this.patterns = new Array(SLOTS).fill(null);
    this.slot = 0; this.queued = -1; this.origin = 0;
    this.borrowing = false; this.homeSlot = 0; this.homeOrigin = 0;
    this.muted = false; this.gate = .55;
    this.sounding = new Int16Array(MAX_NOTES); this.count = 0;
    this.rNote = new Int16Array(MAX_NOTES); this.rAccent = new Float32Array(MAX_NOTES); this.rTimes = new Uint8Array(MAX_NOTES); this.rNext = new Uint8Array(MAX_NOTES); this.rCount = 0;
    this.overlap = false; this.offNote = new Int16Array(MAX_OFFS); this.offAt = new Float64Array(MAX_OFFS); this.offs = 0; // overlapping notes that sound, and when each ends
    this.skipStep = -1; this.skipNote = -1;
    this.pressed = new Float64Array(MOST).fill(-1); this.pressedSlot = new Int8Array(MOST); this.pressedAt = new Int16Array(MOST);
  }
  get pattern() { return this.patterns[this.slot]; }
  get length() { const p = this.pattern; return p ? p.bars * 16 : 16; }
}

export class Sequencer {
  /* listener: { lock(track, step, note or null), noteOn(track, note, accent), noteOff(track, note), step(), click(first), recorded(event), scene(index), bar() } */
  constructor(sampleRate, tracks, listener) {
    this.sr = sampleRate; this.out = listener; this.seed = 5150;
    this.tracks = Array.from({ length: tracks }, () => new TrackSequence());
    this.bpm = 104; this.swing = 0; this.when = 'bar'; this.click = false; this.recording = false;
    this.playing = false; this.step = -1; this.pos = 0; this.runs = 0; this.nudge = 1; // runs: how often it was started. nudge: a little faster or slower, to catch up with another box
    this.repeat = 0; this.repeatFrom = 0;
    this.scene = -1; this.picks = new Array(tracks).fill(-1); this.mutes = new Array(tracks).fill(false); // the scene that is waiting
  }

  /* Tracks were added or removed. from: where each track was before, or -1 for a new one. */
  arrange(from) {
    const { tracks, picks, mutes } = this;
    tracks.forEach((_, i) => { if (!from.includes(i)) this.release(i); });
    this.tracks = from.map(i => i < 0 ? new TrackSequence() : tracks[i]);
    this.picks = from.map(i => i < 0 ? -1 : picks[i]); this.mutes = from.map(i => i < 0 ? false : mutes[i]);
  }

  chance() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return (x >>> 0) / 4294967296; }
  place(t) { return ((this.heard() - t.origin) % t.length + t.length) % t.length; }

  /* Do the notes of the step that plays go on for so many steps, in one long note or in step after step? */
  reaches(i, steps) {
    const t = this.tracks[i], p = t.pattern; if (!p) return false; const from = this.place(t), { notes } = p.steps[from]; if (t.overlap) for (let k = 0; k < notes.length; k++) if ((notes[k].l || 1) > steps) return true;
    for (let k = 0; k <= steps + 1e-6; k++) if (!p.steps[(from + k) % t.length].notes.length) return false; return true;
  }

  /* Step repeat: the clock runs on underneath while the last 4, 2 or 1 steps go round, or half a step.
     Letting go lands where the music would have been. */
  setRepeat(steps) { if (steps && !this.repeat) this.repeatFrom = this.step; this.repeat = this.playing && this.step >= 0 ? steps : 0; }
  heard() {
    if (!this.repeat) return this.step;
    const n = Math.max(1, this.repeat), start = Math.floor(this.repeatFrom / n) * n; return start + (this.step - start) % n;
  }

  play() { if (!this.playing) this.begin(0); }
  /* Starts at a step, also when it plays already */
  begin(step) {
    if (this.playing) for (let i = 0; i < this.tracks.length; i++) { this.release(i); this.tracks[i].pressed.fill(-1); this.tracks[i].skipStep = -1; if (this.tracks[i].borrowing) this.tracks[i].homeOrigin = 0; }
    this.playing = true; this.runs++; this.repeat = 0; this.step = step - 1; this.pos = 1; // the next chunk starts the step
    for (const t of this.tracks) t.origin = 0;
  }
  stop() {
    this.playing = false; this.pos = 0; this.repeat = 0;
    this.tracks.forEach((t, i) => {
      this.release(i); t.pressed.fill(-1); t.skipStep = -1;
      if (t.borrowing) this.giveBack(i);
      if (t.queued >= 0) { t.slot = t.queued; t.queued = -1; }
    });
    if (this.scene >= 0) this.startScene();
    this.step = -1; this.out.step();
  }

  // Variations
  switchTo(i, slot, keepPlace) {
    const t = this.tracks[i]; t.slot = slot; t.queued = -1;
    if (!keepPlace) t.origin = this.step < 0 ? 0 : this.step - this.step % 16;
  }
  queue(i, slot) {
    const t = this.tracks[i];
    if (t.borrowing) this.giveBack(i);
    this.picks[i] = -1; // a tap on one track wins over a waiting scene
    if (t.queued === slot || slot === t.slot) t.queued = -1; // tapping it again, or the one playing, cancels
    else if (!this.playing || this.when === 'now') this.switchTo(i, slot, false);
    else t.queued = slot;
    this.out.step();
  }
  /* A scene changes every track and its mutes at the same moment */
  queueScene(index, picks, mutes) {
    if (this.scene === index) { this.scene = -1; this.out.step(); return; }
    this.scene = index; picks.forEach((p, i) => { this.picks[i] = p; this.mutes[i] = mutes[i]; this.tracks[i].queued = -1; });
    if (!this.playing || this.when === 'now') this.startScene(); this.out.step();
  }
  startScene() {
    for (let i = 0; i < this.tracks.length; i++) {
      const t = this.tracks[i]; if (t.borrowing) { t.borrowing = false; t.slot = t.homeSlot; t.origin = t.homeOrigin; }
      if (this.picks[i] >= 0 && this.picks[i] !== t.slot) this.switchTo(i, this.picks[i], false);
      this.mute(i, this.mutes[i]);
    }
    const index = this.scene; this.scene = -1; this.out.scene(index);
  }
  /* Has everything come to its end? The longest track decides. */
  atEnd() { if (!this.tracks.length) return this.step % 16 === 0; let longest = this.tracks[0]; for (const t of this.tracks) if (t.length > longest.length) longest = t; return (this.step - longest.origin) % longest.length === 0; }
  due(ended) { return this.when === 'now' || (this.when === 'beat' && this.step % 4 === 0) || (this.when === 'bar' && this.step % 16 === 0) || (this.when === 'end' && ended); }

  /* Used by branch and undo: change at once and stay exactly where we are */
  jump(i, slot) { const t = this.tracks[i]; if (t.borrowing) t.borrowing = false; if (t.slot !== slot) this.switchTo(i, slot, true); this.out.step(); }
  borrow(i, slot) {
    const t = this.tracks[i];
    if (!t.borrowing) { t.homeSlot = t.slot; t.homeOrigin = t.origin; t.borrowing = true; }
    const queued = t.queued; this.switchTo(i, slot, false); t.queued = queued; this.out.step();
  }
  giveBack(i) {
    const t = this.tracks[i]; if (!t.borrowing) return;
    t.borrowing = false; t.slot = t.homeSlot; t.origin = t.homeOrigin; this.out.step();
  }
  mute(i, on) { const t = this.tracks[i]; t.muted = on; if (on) this.release(i); }

  release(i) {
    const t = this.tracks[i];
    for (let k = 0; k < t.count; k++) this.out.noteOff(i, t.sounding[k]);
    t.count = 0; t.rCount = 0;
    while (t.offs) this.out.noteOff(i, t.offNote[--t.offs]);
  }
  /* An overlapping note ends at a given step. Struck again before that, it gets the new end. */
  endAt(i, t, note, step) {
    let k = 0; while (k < t.offs && t.offNote[k] !== note) k++;
    if (k === MAX_OFFS) { k = 0; for (let j = 1; j < MAX_OFFS; j++) if (t.offAt[j] < t.offAt[k]) k = j; this.out.noteOff(i, t.offNote[k]); } else if (k === t.offs) t.offs++;
    t.offNote[k] = note; t.offAt[k] = step;
  }

  // Playing by hand. While recording, each note is reported with the nearest step.
  pressed(i, note, accent = 0) {
    if (!this.playing || !this.recording || this.step < 0) return;
    const t = this.tracks[i], late = this.pos > .5, step = this.step + (late ? 1 : 0);
    if (late) { t.skipStep = step; t.skipNote = note; } // it is sounding already, so the coming step must not play it twice
    const at = ((step - t.origin) % t.length + t.length) % t.length;
    t.pressed[note] = step; t.pressedSlot[note] = t.slot; t.pressedAt[note] = at;
    this.out.recorded('note', i, t.slot, note, at, 0, accent);
  }
  lifted(i, note) {
    const t = this.tracks[i]; if (t.pressed[note] < 0) return;
    const steps = Math.round(this.step + this.pos - t.pressed[note]);
    if (steps > 1) this.out.recorded('length', i, t.pressedSlot[note], note, t.pressedAt[note], steps, 0);
    t.pressed[note] = -1;
  }

  startStep() {
    if (this.scene >= 0 && this.due(this.atEnd())) this.startScene();
    if (this.step % 16 === 0) this.out.bar();
    for (let i = 0; i < this.tracks.length; i++) {
      const t = this.tracks[i];
      if (t.queued >= 0 && this.due((this.step - t.origin) % t.length === 0))
        this.switchTo(i, t.queued, false);
      this.startTrack(i, t);
    }
    if (this.click && this.step % 4 === 0) this.out.click(this.step % 16 === 0);
    this.out.step();
  }

  startTrack(i, t) {
    const p = t.pattern, s = p ? p.steps[this.place(t)] : null, notes = s ? s.notes : null;
    let held = !!s && s.tie && !t.muted && t.count > 0 && t.count === notes.length;
    for (let k = 0; held && k < notes.length; k++) { let found = false; for (let j = 0; j < t.count; j++) if (t.sounding[j] === notes[k].n) found = true; held = found; }
    t.rCount = 0;
    if (held) { if (s.k) this.out.lock(i, s, null); return; }
    if (!t.overlap) this.release(i);
    if (!notes || t.muted) return;
    for (let k = 0; k < notes.length && k < MAX_NOTES; k++) {
      const x = notes[k];
      if (this.step === t.skipStep && x.n === t.skipNote) continue;
      if (x.c < 1 && this.chance() >= x.c) continue;
      this.out.lock(i, s, x.n); this.out.noteOn(i, x.n, x.a);
      if (t.overlap) this.endAt(i, t, x.n, this.step + (x.l || 1)); else t.sounding[t.count++] = x.n;
      const times = this.repeat === .5 ? Math.max(2, x.r) : x.r;
      if (times > 1) { const j = t.rCount++; t.rNote[j] = x.n; t.rAccent[j] = x.a; t.rTimes[j] = times; t.rNext[j] = 1; }
    }
  }

  midStep(i, t) {
    for (let k = t.offs - 1; k >= 0; k--) if (this.step + this.pos > t.offAt[k] - .03) { const n = t.offNote[k]; t.offs--; t.offNote[k] = t.offNote[t.offs]; t.offAt[k] = t.offAt[t.offs]; this.out.noteOff(i, n); }
    for (let j = 0; j < t.rCount; j++) {
      if (t.rNext[j] < t.rTimes[j] && this.pos >= t.rNext[j] / t.rTimes[j]) { t.rNext[j]++; this.out.noteOff(i, t.rNote[j]); this.out.noteOn(i, t.rNote[j], t.rAccent[j]); }
    }
    if (t.count && t.rCount === 0 && this.pos > t.gate) {
      const p = t.pattern, next = p ? p.steps[(this.place(t) + 1) % t.length] : null;
      if (!(next && next.tie && next.notes.length)) this.release(i);
    }
  }

  stepSamples(step) { const sw = this.swing * .34; return this.sr * 15 / this.bpm * (step % 2 ? 1 - sw : 1 + sw); }

  /* Where the music would be without swing, in steps */
  straight() { const sw = this.swing * .34; return this.step < 0 ? 0 : this.step % 2 ? this.step + sw + this.pos * (1 - sw) : this.step + this.pos * (1 + sw); }

  advance(n) {
    if (!this.playing) return;
    if (this.step >= 0) this.pos += n * this.nudge / this.stepSamples(this.step);
    if (this.pos >= 1) {
      const left = this.step < 0 ? 0 : (this.pos - 1) * this.stepSamples(this.step);
      this.step++; this.pos = left / this.stepSamples(this.step); this.startStep();
    } else for (let i = 0; i < this.tracks.length; i++) this.midStep(i, this.tracks[i]);
  }
}

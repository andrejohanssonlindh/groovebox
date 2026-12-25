/* The whole box: instruments, sequencer, mix and limiter.
   No Web Audio here, so it can be rendered and measured in Node. */
import { Drums } from './instruments/drums.js';
import { Glod } from './instruments/glod.js';
import { Limiter } from './limiter.js';
import { CHUNK, Sequencer } from './sequencer.js';
import { StressRig } from './stress-rig.js';

const INSTRUMENTS = { drums: Drums, glod: Glod };

class Track {
  constructor(type, sampleRate) {
    this.instrument = new INSTRUMENTS[type](sampleRate);
    this.level = this.levelS = .8; this.pan = this.panS = .5; this.peak = 0;
    this.patch = {};          // what the knobs say, to return to when recorded movement ends
    this.grabbed = new Set(); // knobs under a finger, which recorded movement leaves alone
    this.moving = null;       // the movement now in charge of some knobs
  }
}

export class Engine {
  constructor(sampleRate, blockSize = 128, types = ['drums', 'glod']) {
    this.sr = sampleRate; this.blockSize = blockSize;
    this.buf = new Float32Array(blockSize);
    this.parts = Array.from({ length: blockSize / CHUNK }, (_, i) => this.buf.subarray(i * CHUNK, (i + 1) * CHUNK));
    this.tracks = types.map(t => new Track(t, sampleRate));
    this.limiter = new Limiter(sampleRate);
    this.rig = null;
    this.clickLevel = 0; this.clickPhase = 0; this.clickHz = 0;
    this.onevent = () => {};
    this.place = { t: 'step', playing: false, step: -1, slots: types.map(() => 0), queued: types.map(() => -1), steps: types.map(() => 0), borrowed: types.map(() => false) };
    this.event = { t: 'recorded', kind: '', track: 0, slot: 0, note: 0, step: 0, length: 0 };
    this.seq = new Sequencer(sampleRate, types.length, {
      noteOn: (i, note, accent) => this.tracks[i].instrument.noteOn(note, accent),
      noteOff: (i, note) => this.tracks[i].instrument.noteOff(note),
      step: () => this.reportStep(),
      click: first => { this.clickLevel = .25; this.clickPhase = 0; this.clickHz = first ? 1900 : 1300; },
      recorded: (kind, track, slot, note, step, length) => { Object.assign(this.event, { kind, track, slot, note, step, length }); this.onevent(this.event); }
    });
  }

  reportStep() {
    const p = this.place, q = this.seq; p.playing = q.playing; p.step = q.step;
    q.tracks.forEach((t, i) => { p.slots[i] = t.slot; p.queued[i] = t.queued; p.steps[i] = q.step < 0 ? -1 : q.place(t); p.borrowed[i] = t.borrowing; });
    this.onevent(p);
  }

  message(m) {
    const i = m.track || 0, track = this.tracks[i], q = this.seq;
    if (!track) return;
    switch (m.t) {
      case 'on': track.instrument.noteOn(m.note, m.accent || 0); q.pressed(i, m.note); break;
      case 'off': track.instrument.noteOff(m.note); q.lifted(i, m.note); break;
      case 'set': this.setPatch(track, m.name, m.value); break;
      case 'patch': for (const k in m.values) this.setPatch(track, k, m.values[k]); break;
      case 'touch': track.instrument.set(m.name, m.value); break; // heard now, without changing the patch
      case 'bend': track.instrument.set('bend', m.value); break;
      case 'grab': if (m.on) track.grabbed.add(m.name); else track.grabbed.delete(m.name); if (m.on) track.instrument.set(m.name, track.patch[m.name]); break;
      case 'mix': if (Number.isFinite(m.level)) track.level = m.level; if (Number.isFinite(m.pan)) track.pan = m.pan; break;
      case 'pattern': q.tracks[i].patterns[m.slot] = m.pattern; break;
      case 'queue': q.queue(i, m.slot); break;
      case 'jump': q.jump(i, m.slot); break;
      case 'borrow': q.borrow(i, m.slot); break;
      case 'giveback': q.giveBack(i); break;
      case 'mute': q.mute(i, m.on); break;
      case 'clock': for (const k of ['bpm', 'swing', 'when', 'click', 'recording']) if (k in m) q[k] = m[k]; break;
      case 'play': if (m.on) q.play(); else { q.stop(); this.allNotesOff(); } break;
      case 'panic': this.allNotesOff(); break;
      case 'stress': // a count starts or changes the test, null ends it
        if (m.count === null) this.rig = null;
        else { q.stop(); this.rig ||= new StressRig(this.sr, this.blockSize); this.rig.setCount(m.count); }
        break;
    }
  }

  allNotesOff() { for (const t of this.tracks) t.instrument.allNotesOff(); }

  setPatch(track, name, value) {
    if (!Number.isFinite(value)) return;
    track.patch[name] = value;
    if (name === 'gate') { this.seq.tracks[this.tracks.indexOf(track)].gate = value; return; }
    const lane = track.moving && track.moving[name];
    if (!lane || track.grabbed.has(name)) track.instrument.set(name, value);
  }

  // Recorded knob movement: glide between neighbouring steps, and give every knob back when its movement ends
  move(i) {
    const track = this.tracks[i], t = this.seq.tracks[i], p = t.pattern, now = this.seq.playing && p ? p.motion : null;
    if (track.moving !== now) {
      for (const k in track.moving) if (!track.grabbed.has(k) && k in track.patch) track.instrument.set(k, track.patch[k]);
      track.moving = now;
    }
    if (!now || this.seq.step < 0) return;
    const at = this.seq.place(t), next = (at + 1) % t.length;
    for (const k in now) {
      if (track.grabbed.has(k)) continue;
      const a = now[k][at], b = now[k][next];
      if (a === null || a === undefined) track.instrument.set(k, track.patch[k]);
      else track.instrument.set(k, b === null || b === undefined ? a : a + (b - a) * this.seq.pos);
    }
  }

  render(left, right, n) {
    left.fill(0); right.fill(0);
    if (this.rig) this.rig.render(left, right, n);
    else this.renderTracks(left, right, n);
    this.limiter.process(left, right, n);
  }

  renderTracks(left, right, n) {
    for (let from = 0, c = 0; from < n; from += CHUNK, c++) {
      this.seq.advance(CHUNK);
      for (let i = 0; i < this.tracks.length; i++) {
        const t = this.tracks[i], part = this.parts[c];
        this.move(i);
        t.instrument.render(part, CHUNK);
        t.levelS += (t.level - t.levelS) * .03; t.panS += (t.pan - t.panS) * .03;
        const g = t.levelS * t.levelS * 1.5, gl = g * Math.cos(t.panS * Math.PI / 2), gr = g * Math.sin(t.panS * Math.PI / 2);
        let peak = 0;
        for (let j = 0; j < CHUNK; j++) { const x = part[j], a = x < 0 ? -x : x; if (a > peak) peak = a; left[from + j] += x * gl; right[from + j] += x * gr; }
        if (peak > t.peak) t.peak = peak;
      }
      if (this.clickLevel > .001) for (let j = 0; j < CHUNK; j++) {
        this.clickPhase += this.clickHz / this.sr; const x = Math.sin(6.28318 * this.clickPhase) * this.clickLevel; this.clickLevel *= .9975;
        left[from + j] += x; right[from + j] += x;
      }
    }
  }
}

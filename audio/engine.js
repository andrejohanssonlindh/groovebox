/* The whole box: instruments, sequencer, mix and limiter.
   No Web Audio here, so it can be rendered and measured in Node. */
import { Drums } from './instruments/drums.js';
import { Glod } from './instruments/glod.js';
import { Sampler } from './instruments/sampler.js';
import { Fold } from './instruments/fold.js';
import { Poly } from './instruments/poly.js';
import { Limiter } from './limiter.js';
import { CHUNK, Sequencer } from './sequencer.js';
import { Recorder } from './recorder.js';
import { StressRig } from './stress-rig.js';
import { Bus } from './effects/bus.js';
import { duckTime } from './effects/duck.js';
import { TapeDelay } from './effects/delay.js';
import { Performance } from './effects/performance.js';
import { Reverb } from './effects/reverb.js';

const INSTRUMENTS = { drums: Drums, glod: Glod, fold: Fold, poly: Poly, sampler: Sampler };
const KICK = 0;
const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);
const MIX = ['level', 'pan', 'drive', 'duck', 'delay', 'reverb'];

const FADE = 300; // chunks a removed track gets to fade out, about a tenth of a second

class Track {
  constructor(type, sampleRate, id) {
    this.type = type; this.id = id; this.left = FADE; this.samples = [];
    this.instrument = new INSTRUMENTS[type](sampleRate);
    // What the mix knobs say, and the same values gliding after them, once for the track or once for each of its sounds
    this.mix = { level: .8, pan: .5, drive: 0, duck: 0, delay: 0, reverb: 0 }; this.peak = 0;
    this.strips = Array.from({ length: this.instrument.pipes?.length || 1 }, () => ({ now: { ...this.mix }, warm: 0, warmR: 0 }));
    this.patch = {};          // what the knobs say, to return to when recorded movement ends
    this.grabbed = new Set(); // knobs under a finger, which recorded movement leaves alone
    this.moving = null;       // the movement now in charge of some knobs
  }
}

export class Engine {
  constructor(sampleRate, blockSize = 128, types = ['drums', 'glod', 'fold', 'poly', 'sampler']) {
    this.sr = sampleRate; this.blockSize = blockSize;
    this.buf = new Float32Array(blockSize);
    this.parts = Array.from({ length: blockSize / CHUNK }, (_, i) => this.buf.subarray(i * CHUNK, (i + 1) * CHUNK));
    this.right = new Float32Array(CHUNK); // second channel of a stereo instrument
    this.tracks = types.map((t, i) => new Track(t, sampleRate, `${i}`)); this.leaving = []; this.rev = 0;
    this.samples = new Map(); this.hush = 0; this.hushS = 0;
    this.limiter = new Limiter(sampleRate);
    this.rig = null;
    const chunk = () => new Float32Array(CHUNK);
    this.mixL = chunk(); this.mixR = chunk(); this.plainL = chunk(); this.plainR = chunk();
    this.echoL = chunk(); this.echoR = chunk(); this.roomL = chunk(); this.roomR = chunk();
    this.delay = new TapeDelay(sampleRate); this.reverb = new Reverb(sampleRate); this.bus = new Bus(sampleRate); this.performance = new Performance(sampleRate);
    this.age = .4;
    this.kick = 0; this.dip = 0; this.kickFall = .9982; // set by each kick, followed by ducking
    this.goal = { level: 0, pan: 0, drive: 0, duck: 0, delay: 0, reverb: 0 };
    this.throwing = 0; this.throwS = 0; this.dropping = 0; this.dropS = 0;
    this.plain = 0; this.plainS = 0;           // 1 plays the mix without any effects, for comparing
    this.loudWet = this.loudPlain = 1e-4;
    this.clickLevel = 0; this.clickPhase = 0; this.clickHz = 0;
    this.onevent = () => {};
    this.recorder = new Recorder(sampleRate); this.offset = 0;
    this.place = { t: 'step', rev: 0, playing: false, step: -1, slots: types.map(() => 0), queued: types.map(() => -1), scene: -1, steps: types.map(() => 0), borrowed: types.map(() => false) };
    this.event = { t: 'recorded', rev: 0, kind: '', track: 0, slot: 0, note: 0, step: 0, length: 0 };
    this.seq = new Sequencer(sampleRate, types.length, {
      noteOn: (i, note, accent) => this.strike(i, note, accent),
      noteOff: (i, note) => this.tracks[i].instrument.noteOff(note),
      step: () => this.reportStep(),
      scene: index => this.onevent({ t: 'scene', index, rev: this.rev }),
      bar: () => this.recorder.markBar(this.offset),
      click: first => { this.clickLevel = .25; this.clickPhase = 0; this.clickHz = first ? 1900 : 1300; },
      recorded: (kind, track, slot, note, step, length) => { Object.assign(this.event, { kind, track, slot, note, step, length }); this.onevent(this.event); }
    });
    this.seq.tracks.forEach((t, k) => { t.overlap = types[k] === 'sampler'; });
  }

  reportStep() {
    const p = this.place, q = this.seq; p.rev = this.event.rev = this.rev; p.playing = q.playing; p.step = q.step; p.scene = q.scene;
    q.tracks.forEach((t, i) => { p.slots[i] = t.slot; p.queued[i] = t.queued; p.steps[i] = q.step < 0 ? -1 : q.place(t); p.borrowed[i] = t.borrowing; });
    this.onevent(p);
  }

  /* Which tracks there are, in order: [{ id, type }]. Tracks that stay keep sounding and keep their place. */
  setTracks(list, rev) {
    const old = this.tracks, from = list.map(x => old.findIndex(t => t.id === x.id));
    this.seq.arrange(from);
    this.tracks = list.map((x, k) => from[k] < 0 ? new Track(x.type, this.sr, x.id) : old[from[k]]);
    this.tracks.forEach((t, k) => { this.seq.tracks[k].overlap = t.type === 'sampler'; });
    for (const t of old) if (!this.tracks.includes(t)) this.leaving.push(t);
    const p = this.place; this.rev = rev; p.slots = list.map(() => 0); p.queued = list.map(() => -1); p.steps = list.map(() => 0); p.borrowed = list.map(() => false);
    this.setTempo(); this.forgetSamples(); this.reportStep();
  }
  setTempo() { this.delay.setTempo(this.seq.bpm); for (const t of this.tracks) t.instrument.setTempo?.(this.seq.bpm); }
  forgetSamples() { for (const id of this.samples.keys()) if (!this.tracks.some(t => t.samples.includes(id))) this.samples.delete(id); }

  message(m) {
    const i = m.track || 0, track = this.tracks[i], q = this.seq;
    if (!track && m.track !== undefined) return;
    switch (m.t) {
      case 'tracks': this.setTracks(m.list, m.rev); break;
      case 'on': this.strike(i, m.note, m.accent || 0); q.pressed(i, m.note); break;
      case 'off': track.instrument.noteOff(m.note); q.lifted(i, m.note); break;
      case 'set': this.setPatch(track, m.name, m.value); break;
      case 'patch': for (const k in m.values) this.setPatch(track, k, m.values[k]); break;
      case 'touch': track.instrument.set(m.name, m.value); break; // heard now, without changing the patch
      case 'bend': track.instrument.set('bend', m.value); break;
      case 'grab': if (m.on) track.grabbed.add(m.name); else track.grabbed.delete(m.name); if (m.on) track.instrument.set(m.name, track.patch[m.name]); break;
      case 'mix': for (const k of MIX) if (Number.isFinite(m[k])) track.mix[k] = m[k]; break;
      case 'effects': for (const k in m.values) this.setEffect(k, m.values[k]); break;
      case 'perform': this.perform(m.name, m.amount); break;
      case 'plain': this.plain = m.on ? 1 : 0; break;
      case 'sample': this.samples.set(m.id, m.sample); break;
      case 'pads': track.samples = m.ids; track.instrument.assign(m.ids.map(id => this.samples.get(id))); this.forgetSamples(); break;
      case 'hush': this.hush = m.on ? 1 : 0; break;
      case 'pattern': q.tracks[i].patterns[m.slot] = m.pattern; break;
      case 'queue': q.queue(i, m.slot); break;
      case 'scene': q.queueScene(m.index, m.picks, m.mutes); break;
      case 'capture': this.onevent({ t: 'capture', length: this.recorder.begin(m.bars), rate: this.sr }); break;
      case 'jump': q.jump(i, m.slot); break;
      case 'borrow': q.borrow(i, m.slot); break;
      case 'giveback': q.giveBack(i); break;
      case 'mute': q.mute(i, m.on); break;
      case 'clock': for (const k of ['bpm', 'swing', 'when', 'click', 'recording']) if (k in m) q[k] = m[k]; this.setTempo(); if (Number.isFinite(m.age)) this.age = m.age; break;
      case 'play': if (m.on) { this.recorder.clearBars(); q.play(); } else { q.stop(); this.allNotesOff(); } break;
      case 'panic': this.allNotesOff(); break;
      case 'stress': // a count starts or changes the test, null ends it
        if (m.count === null) this.rig = null;
        else { q.stop(); this.rig ||= new StressRig(this.sr, this.blockSize); this.rig.setCount(m.count); }
        break;
    }
  }

  strike(i, note, accent) {
    if (this.tracks[i].type === 'drums' && note === KICK) this.kick = 1;
    this.tracks[i].instrument.noteOn(note, accent);
  }

  setEffect(name, value) {
    if (!Number.isFinite(value)) return;
    if (name === 'glue' || name === 'tape') this.bus[name] = value;
    else if (name === 'duck.length') this.kickFall = Math.exp(-CHUNK / this.sr / duckTime(value));
    else { const at = name.indexOf('.'), unit = name.slice(0, at); if (unit === 'delay' || unit === 'reverb') this[unit].set(name.slice(at + 1), value); }
  }

  /* An amount of null lets go */
  perform(name, amount) {
    const off = amount === null;
    if (name === 'repeat') this.seq.setRepeat(off ? 0 : amount);
    else if (name === 'filter' || name === 'crush') this.performance[name] = off ? 0 : amount;
    else if (name === 'throw') { this.throwing = off ? 0 : amount; this.delay.boost = off ? 0 : .8; }
    else if (name === 'drop') this.dropping = off ? 0 : 1;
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
    if (!this.rig) this.recorder.write(left, right, n);
    if (this.hush || this.hushS > .001) for (let i = 0; i < n; i++) { this.hushS += (this.hush - this.hushS) * .002; left[i] *= 1 - this.hushS; right[i] *= 1 - this.hushS; } // quiet for the microphone, while everything runs on
  }

  renderTracks(left, right, n) {
    const { mixL, mixR, plainL, plainR, echoL, echoR, roomL, roomR } = this;
    for (let from = 0, c = 0; from < n; from += CHUNK, c++) {
      this.offset = from; this.seq.advance(CHUNK);
      mixL.fill(0); mixR.fill(0); plainL.fill(0); plainR.fill(0); echoL.fill(0); echoR.fill(0); roomL.fill(0); roomR.fill(0);
      this.kick *= this.kickFall; this.dip += (this.kick * this.kick - this.dip) * (this.kick * this.kick > this.dip ? .12 : .06); // about 3 ms down, a fifth of a second back
      this.throwS += (this.throwing - this.throwS) * .06; this.dropS += (this.dropping - this.dropS) * .08;
      const open = 1 - this.dropS, sag = 1 - this.dip * this.age * .05; // the supply sags a little under each kick
      for (let i = 0; i < this.tracks.length; i++) { this.move(i); this.renderTrack(this.tracks[i], this.parts[c], sag * open); }
      for (let i = this.leaving.length - 1; i >= 0; i--) { const t = this.leaving[i]; t.left--; this.renderTrack(t, this.parts[c], sag * open); if (!t.left) this.leaving.splice(i, 1); }
      this.delay.process(echoL, echoR, mixL, mixR, CHUNK);
      this.reverb.process(roomL, roomR, mixL, mixR, CHUNK);
      this.performance.process(mixL, mixR, CHUNK);
      this.bus.process(mixL, mixR, CHUNK);
      this.compare(left, right, from);
      if (this.clickLevel > .001) for (let j = 0; j < CHUNK; j++) {
        this.clickPhase += this.clickHz / this.sr; const x = Math.sin(6.28318 * this.clickPhase) * this.clickLevel; this.clickLevel *= .9975;
        left[from + j] += x; right[from + j] += x;
      }
    }
  }

  /* One track into the mix. `open` is how much the whole box lets through. */
  renderTrack(t, part, open) {
    const { instrument: x, strips, mix } = t, { pipes } = x;
    if (!pipes) { const other = x.stereo ? this.right : part; x.render(part, CHUNK, other); this.strip(t, strips[0], part, other, open, mix); return; }
    for (let k = 0; k < pipes.length; k++) { // each sound goes its own way; what is set for the track as a whole is the least it gets
      const p = pipes[k], s = strips[k], goal = this.goal; part.fill(0);
      goal.level = mix.level; goal.drive = Math.max(p.drive, mix.drive); goal.duck = k === KICK ? 0 : Math.max(p.duck, mix.duck); goal.delay = Math.max(p.delay, mix.delay); goal.reverb = Math.max(p.reverb, mix.reverb); goal.pan = Math.max(0, Math.min(1, mix.pan + p.pan - .5));
      if (x.renderPart(k, part, CHUNK)) this.strip(t, s, part, part, open, goal);
      else { for (let j = 0; j < MIX.length; j++) s.now[MIX[j]] = goal[MIX[j]]; s.warm = 0; }
    }
  }

  /* Drive, ducking, level and pan, and the way to the delay and reverb */
  strip(t, s, part, other, open, goal) {
    const { mixL, mixR, plainL, plainR, echoL, echoR, roomL, roomR } = this, v = s.now;
    if (t.left < FADE) for (let j = 0; j < CHUNK; j++) { const g = (t.left + 1 - j / CHUNK) / FADE; part[j] *= g; if (other !== part) other[j] *= g; }
    for (let k = 0; k < MIX.length; k++) v[MIX[k]] += (goal[MIX[k]] - v[MIX[k]]) * .03;
    const g = v.level * v.level * 1.5, pl = Math.cos(v.pan * Math.PI / 2) * g, pr = Math.sin(v.pan * Math.PI / 2) * g;
    const pre = 1 + v.drive * v.drive * 11, post = Math.pow(pre, .27 * v.drive - .8), soft = 1 - .45 * v.drive, wet = Math.min(1, v.drive * 6);
    const duck = (1 - v.duck * this.dip) * open, echo = v.delay * v.delay * 1.8 + this.throwS * .8, room = v.reverb * v.reverb * 1.3 + this.age * .012; // tracks leak into the room
    let peak = 0;
    for (let j = 0; j < CHUNK; j++) {
      const x = part[j], z = other[j], a = x < 0 ? -x : x; if (a > peak) peak = a;
      plainL[j] += x * pl; plainR[j] += z * pr;
      s.warm += (sat(x * pre + .08 * v.drive) * post - s.warm) * soft;
      let w = s.warm; if (other !== part) { s.warmR += (sat(z * pre + .08 * v.drive) * post - s.warmR) * soft; w = s.warmR; }
      const l = (x + (s.warm - x) * wet) * duck * pl, r = (z + (w - z) * wet) * duck * pr;
      mixL[j] += l; mixR[j] += r; echoL[j] += l * echo; echoR[j] += r * echo; roomL[j] += l * room; roomR[j] += r * room;
    }
    if (peak > t.peak) t.peak = peak;
  }

  /* Hands over the finished mix, or the same music without effects at the same loudness, so the ear compares sound and not volume */
  compare(left, right, from) {
    const { mixL, mixR, plainL, plainR } = this; let wet = 0, plain = 0;
    for (let j = 0; j < CHUNK; j++) { wet += mixL[j] * mixL[j] + mixR[j] * mixR[j]; plain += plainL[j] * plainL[j] + plainR[j] * plainR[j]; }
    if (plain > 1e-6 && !this.dropping) { this.loudWet += (wet - this.loudWet) * .00015; this.loudPlain += (plain - this.loudPlain) * .00015; }
    this.plainS += (this.plain - this.plainS) * .03;
    const match = Math.max(.4, Math.min(2.5, Math.sqrt(this.loudWet / this.loudPlain))) * this.plainS, keep = 1 - this.plainS;
    for (let j = 0; j < CHUNK; j++) { left[from + j] = mixL[j] * keep + plainL[j] * match; right[from + j] = mixR[j] * keep + plainR[j] * match; }
  }
}

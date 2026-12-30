/* The whole box: instruments, sequencer, mix and limiter.
   No Web Audio here, so it can be rendered and measured in Node. */
import { Drums, SOUNDS } from './instruments/drums.js';
import { Glod } from './instruments/glod.js';
import { PADS, Sampler } from './instruments/sampler.js';
import { Fold } from './instruments/fold.js';
import { Poly } from './instruments/poly.js';
import { Veck } from './instruments/veck.js';
import { Arp, HAND, STEPS } from './arp.js';
import { Follower } from './follow.js';
import { bendBy, DEPTH, nesting, parentOf, RATE, Wave } from './lfo.js';
import { Limiter } from './limiter.js';
import { MidiOut, Route } from './midi-out.js';
import { CHUNK, Sequencer } from './sequencer.js';
import { Recorder } from './recorder.js';
import { Listener } from './listener.js';
import { Side } from './side.js';
import { StressRig } from './stress-rig.js';
import { Bus } from './effects/bus.js';
import { Ducker } from './effects/duck.js';
import { Shaper } from './effects/drive.js';
import { Chorus, chorusDefaults } from './effects/chorus.js';
import { Filter, filterDefaults } from './effects/filter.js';
import { Glitch } from './effects/glitch.js';
import { TapeDelay } from './effects/delay.js';
import { Performance } from './effects/performance.js';
import { Reverb } from './effects/reverb.js';
import { OwnEffects } from './own.js';
import { FIRST, Tryout, Waves } from './waves.js';

const INSTRUMENTS = { drums: Drums, glod: Glod, fold: Fold, poly: Poly, sampler: Sampler, veck: Veck };
const KICK = 0;
const sat = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);
const RINGS = 200; // chunks of silence after which a filter or chorus has nothing left, longer than any of their delays
const MIX = ['level', 'pan', 'drive', 'duck', 'delay', 'reverb', 'glitch', 'filter', 'chorus'];

const IN_OWN = 'fx.'; // and those of effects that are the track's own by these
const IN_MIX = 'mix.', MIX_NAMES = Object.fromEntries(MIX.map(k => [k, IN_MIX + k])); // the mix knobs go by these names beside the instrument's own
// Which knobs belong to a note: those of its drum or pad. On a synth all of them do.
const GROUPS = { drums: SOUNDS.map(s => `${s}.`), sampler: Array.from({ length: PADS }, (_, i) => `pad${i + 1}.`) };
const belongs = (name, group) => group === null || name.startsWith(group) || name.startsWith(IN_MIX) || name.startsWith(IN_OWN);

const FADE = 300; // chunks a removed track gets to fade out, about a tenth of a second

/* A set of knobs and what moves them. The effects of the whole box are one; every track is one with an instrument. */
class Knobs {
  constructor() {
    this.patch = {};          // what the knobs say, to return to when recorded movement ends
    this.grabbed = new Set(); // knobs under a finger, which recorded movement leaves alone
    this.moving = null;       // the movement now in charge of some knobs
    // Where a knob really is: under a finger, or else set for the step that sounds, or else moved by a recording, or else as in the patch. An LFO comes on top.
    this.touched = new Map(); this.locks = new Map(); this.gliding = new Map(); this.lfos = new Map(); this.waves = [];
  }
  quickFor() { return null; }
}
class Track extends Knobs {
  constructor(type, sampleRate, id, waves) {
    super(); this.type = type; this.id = id; this.left = FADE; this.samples = [];
    this.instrument = new INSTRUMENTS[type](sampleRate); this.instrument.waves = waves;
    // What the mix is told, and the same values gliding after it, once for the track or once for each of its sounds
    this.mix = { level: .8, pan: .5, drive: 0, duck: 0, delay: 0, reverb: 0, glitch: 0, filter: 0, chorus: 0 }; this.peak = 0; this.own = new OwnEffects(sampleRate);
    this.strips = Array.from({ length: this.instrument.pipes?.length || 1 }, () => ({ now: { ...this.mix }, warm: 0, warmR: 0, left: new Shaper(), right: new Shaper(), filter: new Filter(sampleRate), chorus: new Chorus(sampleRate), quiet: 0 }));
    this.arp = type === 'drums' ? null : new Arp(type); this.route = new Route(type); this.groups = GROUPS[type] || null; this.quick = { level: null, pan: null, filter: null };
  }
  /* Some knobs can be moved at every single sample, fast enough to be heard as a tone: pitch, filter, level and pan. Says where to put
     the values: { at, key, as }, as being 'pitch' for a factor on the speed, a number for a factor of so many octaves, or null for the values as they are. */
  quickFor(name) { return name === 'mix.level' || name === 'mix.pan' ? { at: this.quick, key: name.slice(IN_MIX.length), as: null } : name === 'fx.filter.cut' ? { at: this.quick, key: 'filter', as: 10 } : this.instrument.quickFor?.(name) || null; }
  groupOf(note) { return this.groups && this.groups[note % this.groups.length]; }
}

export class Engine {
  constructor(sampleRate, blockSize = 128, types = ['drums', 'glod', 'fold', 'poly', 'sampler']) {
    this.sr = sampleRate; this.blockSize = blockSize;
    this.buf = new Float32Array(blockSize);
    this.parts = Array.from({ length: blockSize / CHUNK }, (_, i) => this.buf.subarray(i * CHUNK, (i + 1) * CHUNK));
    this.right = new Float32Array(CHUNK); // second channel of a stereo instrument
    this.designed = new Waves(); this.tryout = new Tryout(sampleRate); // designed waves, and the one in the designer
    this.tracks = types.map((t, i) => new Track(t, sampleRate, `${i}`, this.designed)); this.leaving = []; this.tails = []; this.rev = 0;
    this.box = new Knobs(); this.samples = new Map(); this.hush = 0; this.hushS = 0; this.listener = new Listener(sampleRate);
    this.limiter = new Limiter(sampleRate);
    this.rig = null;
    const chunk = () => new Float32Array(CHUNK);
    this.mixL = chunk(); this.mixR = chunk(); this.plainL = chunk(); this.plainR = chunk();
    this.echoL = chunk(); this.echoR = chunk(); this.roomL = chunk(); this.roomR = chunk(); this.cutL = chunk(); this.cutR = chunk();
    this.delay = new TapeDelay(sampleRate); this.reverb = new Reverb(sampleRate); this.bus = new Bus(sampleRate); this.performance = new Performance(sampleRate);
    this.glitch = new Glitch(sampleRate); this.glitch.often = 0; this.grab = new Glitch(sampleRate); this.grab.often = 0; // one for the tracks that are sent there, one for the whole mix under a finger
    this.glitchEcho = 0; this.glitchEchoS = 0; this.drive = { kind: 0, tone: 0 }; this.filter = filterDefaults(); this.chorus = chorusDefaults(); this.shade = 1 - Math.exp(-2 * Math.PI * 1300 / sampleRate);
    this.age = .4; this.position = 0; // in steps, for the LFOs; it runs on when the music stands still
    this.ducker = new Ducker(sampleRate); this.beat = -1;
    this.goal = { level: 0, pan: 0, drive: 0, duck: 0, delay: 0, reverb: 0, glitch: 0, filter: 0, chorus: 0 };
    this.drivenL = new Float64Array(CHUNK); this.drivenR = new Float64Array(CHUNK); // one track, driven, filtered and chorused, before it is sent on
    this.throwing = 0; this.throwS = 0; this.dropping = 0; this.dropS = 0;
    this.plain = 0; this.plainS = 0;           // 1 plays the mix without any effects, for comparing
    this.loudWet = this.loudPlain = 1e-4;
    this.clickLevel = 0; this.clickPhase = 0; this.clickHz = 0; this.clickAt = 0;
    this.onevent = () => {};
    this.recorder = new Recorder(sampleRate); this.offset = 0;
    this.time = 0; this.midi = new MidiOut(); this.follower = new Follower(); this.ownBpm = 104; this.toldBpm = 104; this.shownBpm = 0; // time: of the block being made, in seconds
    this.place = { t: 'step', rev: 0, playing: false, step: -1, slots: types.map(() => 0), queued: types.map(() => -1), scene: -1, steps: types.map(() => 0), borrowed: types.map(() => false) };
    this.event = { t: 'recorded', rev: 0, kind: '', track: 0, slot: 0, note: 0, step: 0, length: 0, accent: 0 };
    this.seq = new Sequencer(sampleRate, types.length, {
      noteOn: (i, note, accent) => this.press(i, note, accent, STEPS),
      lock: (i, step, note) => this.lock(i, step, note),
      noteOff: (i, note) => this.letGo(i, note, STEPS),
      step: () => this.reportStep(),
      scene: index => this.onevent({ t: 'scene', index, rev: this.rev }),
      bar: () => this.recorder.markBar(this.offset),
      click: first => { this.clickLevel = .25; this.clickPhase = 0; this.clickHz = first ? 1900 : 1300; this.clickAt = this.offset; },
      recorded: (kind, track, slot, note, step, length, accent) => { Object.assign(this.event, { kind, track, slot, note, step, length, accent }); this.onevent(this.event); }
    });
    this.seq.tracks.forEach((t, k) => { t.overlap = types[k] === 'sampler'; }); this.side = new Side(this);
  }

  get dip() { return this.ducker.dip; }

  reportStep() {
    const p = this.place, q = this.seq; p.rev = this.event.rev = this.rev; p.playing = q.playing; p.step = q.step; p.scene = q.scene;
    q.tracks.forEach((t, i) => { p.slots[i] = t.slot; p.queued[i] = t.queued; p.steps[i] = q.step < 0 ? -1 : q.place(t); p.borrowed[i] = t.borrowing; });
    this.onevent(p);
  }

  /* Which tracks there are, in order: [{ id, type }]. Tracks that stay keep sounding and keep their place. */
  setTracks(list, rev) {
    const old = this.tracks, from = list.map(x => old.findIndex(t => t.id === x.id));
    this.seq.arrange(from);
    this.tracks = list.map((x, k) => from[k] < 0 ? new Track(x.type, this.sr, x.id, this.designed) : old[from[k]]);
    this.tracks.forEach((t, k) => { this.seq.tracks[k].overlap = t.type === 'sampler'; });
    for (const t of old) if (!this.tracks.includes(t)) { this.midi.allOff(t.route, this.moment()); this.setLfos(t, []); this.leaving.push(t); }
    const p = this.place; this.rev = rev; p.slots = list.map(() => 0); p.queued = list.map(() => -1); p.steps = list.map(() => 0); p.borrowed = list.map(() => false);
    this.setTempo(); this.forgetSamples(); this.reportStep();
  }
  setTempo() { this.toldBpm = this.seq.bpm; this.delay.setTempo(this.seq.bpm); for (const t of this.tracks) { t.instrument.setTempo?.(this.seq.bpm); t.own.setTempo(this.seq.bpm); } }
  forgetSamples() { for (const id of this.samples.keys()) if (!this.tracks.some(t => t.samples.includes(id))) this.samples.delete(id); }

  message(m) {
    const i = m.track || 0, track = this.tracks[i], q = this.seq;
    if (!track && m.track !== undefined) return;
    switch (m.t) {
      case 'tracks': this.setTracks(m.list, m.rev); break;
      case 'on': this.lock(i, null, m.note); this.press(i, m.note, m.accent || 0, HAND); q.pressed(i, m.note, m.accent || 0); break;
      case 'off': this.letGo(i, m.note, HAND); q.lifted(i, m.note); break;
      case 'set': this.setPatch(track, m.name, m.value); break;
      case 'patch': for (const k in m.values) this.setPatch(track, k, m.values[k]); break;
      case 'try': for (const n of m.notes) { this.lock(i, m.step, n); this.press(i, n, m.accent || 0, HAND); } break; // one step, heard while the music stands still
      case 'lfos': this.setLfos(m.track === undefined ? this.box : track, m.list); break;
      case 'touch': if (Number.isFinite(m.value)) { track.touched.set(m.name, m.value); this.refresh(track, m.name); } break; // heard now, without changing the patch
      case 'side': this.side.set(m); break;
      case 'sidenote': if (m.accent === null) this.side.letGo(m.note); else this.side.press(m.note, m.accent); break;
      case 'arp': track.arp?.set(this, i, m); break;
      case 'bend': track.instrument.set('bend', m.value); break;
      case 'grab': if (m.on) track.grabbed.add(m.name); else track.grabbed.delete(m.name); track.touched.delete(m.name); this.refresh(track, m.name); break;
      case 'mix': for (const k of MIX) this.setPatch(track, MIX_NAMES[k], m[k]); break;
      case 'own': for (const u of track.own.take(m.list, m.memory)) { for (const k in track.patch) if (k.startsWith(`${IN_OWN}${u}.`)) this.refresh(track, k); track.own.settle(u); } break; // which effects the track has to itself
      case 'effects': for (const k in m.values) this.setPatch(this.box, k, m.values[k]); break;
      case 'perform': this.perform(m.name, m.amount, m.mode); break;
      case 'plain': this.plain = m.on ? 1 : 0; break;
      case 'wave': this.designed.put(m.id, m.tables); break;
      case 'tryout': if (m.tables) this.tryout.set(m.tables); if (m.on) this.tryout.play(m.note); else if (m.on === false) this.tryout.stop(); break;
      case 'sample': this.samples.set(m.id, m.sample); break;
      case 'pads': track.samples = m.ids; track.instrument.assign(m.ids.map(id => this.samples.get(id))); this.forgetSamples(); break;
      case 'hush': this.hush = m.on ? 1 : 0; break;
      case 'pattern': q.tracks[i].patterns[m.slot] = m.pattern; break;
      case 'queue': q.queue(i, m.slot); break;
      case 'scene': q.queueScene(m.index, m.picks, m.mutes); break;
      case 'capture': this.onevent({ t: 'capture', length: this.recorder.begin(m.bars), rate: this.sr, bpm: this.seq.bpm, lines: this.recorder.barLines() }); break;
      case 'listen': if (m.sample) this.listener.play(m.sample, m.loop, m.wait); else this.listener.stop(); break; // a piece of sound on its own, while the music runs on unheard
      case 'jump': q.jump(i, m.slot); break;
      case 'borrow': q.borrow(i, m.slot); break;
      case 'giveback': q.giveBack(i); break;
      case 'mute': q.mute(i, m.on); break;
      case 'clock': for (const k of ['swing', 'when', 'click', 'recording']) if (k in m) q[k] = m[k]; if ('bpm' in m) { this.ownBpm = m.bpm; if (!this.follower.settled) q.bpm = m.bpm; }
        if ('sync' in m) this.setSync(m.sync); this.setTempo(); if (Number.isFinite(m.age)) this.age = m.age; break;
      case 'play': if (m.on) this.play(); else { q.stop(); this.allNotesOff(); } break;
      case 'route': this.midi.route(track.route, m, this.moment()); if (!m.here) track.instrument.allNotesOff(); break;
      case 'tick': { if (!this.follower.on) break; const from = this.follower.tick(m.at, q.bpm); if (from >= 0) this.begin(from); break; }
      case 'other': this.other(m.does, m.step); break;
      case 'panic': this.allNotesOff(); break;
      case 'stress': // a count starts or changes the test, null ends it
        if (m.count === null) this.rig = null;
        else { q.stop(); this.rig ||= new StressRig(this.sr, this.blockSize); this.rig.setCount(m.count); }
        break;
    }
  }

  moment() { return this.time + this.offset / this.sr; }
  /* Another box leads, follows, or neither: 'lead', 'follow' or 'own' */
  setSync(sync) {
    const f = this.follower, on = sync === 'follow'; this.midi.setLead(sync === 'lead', this.seq.playing, this.moment());
    if (on !== f.on) { f.on = on; f.forget(); this.seq.nudge = 1; if (!on) { this.seq.bpm = this.ownBpm; this.tellTempo(0); } }
  }
  tellTempo(bpm) { this.shownBpm = bpm; this.onevent({ t: 'tempo', bpm }); }
  begin(step) { this.recorder.clearBars(); this.seq.begin(step); }
  /* Pressed here while another box is running, it joins in where that one is */
  play() {
    const f = this.follower; if (this.seq.playing) return; if (!f.settled) { this.begin(0); return; }
    if (f.rolling) this.begin(Math.max(0, Math.round(f.place(this.time)))); else { f.base = 0; f.base = f.place(this.time) * 6; this.begin(0); }
  }
  /* The other box was started, goes on, or stopped */
  other(does, step) {
    const f = this.follower; if (!f.on) return;
    if (does === 'start') f.armed = 0; else if (does === 'continue') f.armed = step ?? f.stopped ?? 0; else { f.stopped = f.gone ? 0 : Math.max(0, Math.round(f.place(this.time))); f.rolling = false; f.armed = -1; }
  }
  follow() {
    const f = this.follower, q = this.seq; if (!f.on) return; if (f.lost(this.time)) { q.nudge = 1; this.tellTempo(0); return; } // the music goes on by itself
    if (f.gone) return;
    if (f.settled) { q.bpm = f.bpm; if (Math.abs(q.bpm / this.toldBpm - 1) > .004) this.setTempo(); if (Math.abs(q.bpm - this.shownBpm) > .15) this.tellTempo(Math.round(q.bpm * 10) / 10); }
    if (q.playing && q.step >= 0) q.nudge = 1 + Math.max(-.2, Math.min(.2, (f.place(this.time) - q.straight()) * .25));
  }

  /* Notes that are held, by a hand or by a step. They go to the instrument, or to the arp, which plays them one by one. */
  press(i, note, accent, who) { const { arp } = this.tracks[i]; arp?.press(note, accent, who); if (!arp?.takes(note)) this.strike(i, note, accent, who === HAND ? 1 : 0); }
  letGo(i, note, who) { const { arp } = this.tracks[i]; arp?.release(this, i, note, who); if (!arp?.takes(note)) this.lift(i, note, who === HAND ? 1 : 0); }
  lift(i, note, hand = 0) { const t = this.tracks[i]; t.instrument.noteOff(note); if (t.route.count) this.midi.noteOff(t.route, note, this.moment(), hand); }
  strike(i, note, accent, hand = 0) {
    if (this.tracks[i].type === 'drums' && note === KICK) { this.ducker.drum(); for (const t of this.tracks) t.own.duck?.drum(); }
    const t = this.tracks[i];
    for (let k = 0; k < t.waves.length; k++) { const l = t.waves[k]; if (l.again && belongs(l.to, t.groupOf(note))) { l.restart(this.now()); this.wave(t, l, true); } }
    if (t.route.channel) this.midi.noteOn(t.route, note, accent, this.moment(), hand); if (t.route.here) { t.instrument.noteOn(note, accent); (t.strips[t.instrument.pipes ? note : 0] || t.strips[0]).filter.hit(); }
  }

  /* The knobs a step has of its own hold from its note until the next one of the same drum, pad or synth. A tied step has no note and adds to what is there. */
  lock(i, step, note) {
    const t = this.tracks[i], own = step ? step.k : undefined; if (!own && !t.locks.size) return;
    const tied = note === null, group = tied ? null : t.groupOf(note); let changed = false;
    if (!tied) for (const name of t.locks.keys()) if (belongs(name, group) && !(own && name in own)) { t.locks.delete(name); this.refresh(t, name); changed = true; }
    for (const name in own) if (belongs(name, group)) { t.locks.set(name, own[name]); this.refresh(t, name); changed = true; }
    if (changed && !tied && t.instrument.pipes) { const s = t.strips[note], goal = s && this.aim(t, note); if (s) for (let j = 0; j < MIX.length; j++) s.now[MIX[j]] = goal[MIX[j]]; } // a short hit is over before a glide would be
  }

  /* list: LFOs as in lfo.js, each with the low and high end of its knob. One that was there already keeps its place in the wave. */
  setLfos(t, list) {
    const old = t.lfos; t.lfos = new Map(list.map((l, k) => [l.to, Object.assign(old.get(l.to) || new Wave(CHUNK, k), { times: 1 }, l)]));
    t.waves = [...t.lfos.values()].sort((a, b) => nesting(b.to) - nesting(a.to)); // those that move others go first
    for (const l of t.waves) {
      if (!l.again) l.from = 0; l.byRate = t.lfos.get(l.to + RATE) || null; l.byDepth = t.lfos.get(l.to + DEPTH) || null; l.parent = t.lfos.get(parentOf(l.to)) || null;
      if (!old.has(l.to)) l.quick = t.quickFor(l.to); l.fine = !!(l.quick || l.parent || l.byRate || l.byDepth);
    }
    for (const [name, l] of old) if (!t.lfos.has(name)) {
      if (l.quick) { l.quick.at[l.quick.key] = null; if (name.startsWith(IN_MIX)) for (const s of t.strips) s.now[name.slice(IN_MIX.length)] = Math.max(0, Math.min(1, s.now[name.slice(IN_MIX.length)] + l.now)); } // from where the wave was, it glides back
      this.refresh(t, name);
    }
  }
  now() { const q = this.seq; return q.playing && q.step >= 0 ? q.step + q.pos : this.position; }
  wave(t, l, atOnce = false) {
    l.table = l.shape >= FIRST ? this.designed.slow(l.shape) : null;
    l.run(this.now(), this.seq.bpm / 15, this.sr, l.key ? t.instrument.sounding?.() ?? 60 : 60, atOnce); if (l.parent) { l.value = Math.max(0, Math.min(1, (l.to.endsWith(RATE) ? l.parent.rate : l.parent.depth) + l.now)); return; }
    this.refresh(t, l.to); if (!l.quick || atOnce) return;
    const { out, factor, quick } = l, { as } = quick, base = this.standing(t, l.to) ?? 0, semis = Math.max(.001, l.reach);
    for (let j = 0; j < CHUNK; j++) {
      if (as === 'pitch') { factor[j] = bendBy(out[j] / semis, semis, l.hertz); continue; }
      const by = Math.max(l.low, Math.min(l.high, base + out[j])) - base; factor[j] = as === null ? by : Math.pow(2, as * by);
    }
    quick.at[quick.key] = factor;
  }
  waves(t) { for (let k = 0; k < t.waves.length; k++) this.wave(t, t.waves[k]); }

  setEffect(name, value) {
    if (!Number.isFinite(value)) return;
    const at = name.indexOf('.'), unit = at < 0 ? name : name.slice(0, at), what = at < 0 ? name : name.slice(at + 1);
    switch (unit) {
      case 'glue': case 'tape': this.bus[what] = value; break;
      case 'delay': case 'reverb': this[unit].set(what, value); break;
      case 'glitch': if (what === 'echo') this.glitchEcho = value; else this.glitch[what] = value; break;
      case 'drive': case 'filter': case 'chorus': this[unit][what] = value; break;
      case 'duck': this.ducker.set(what, value); break;
    }
  }

  /* An amount of null lets go */
  perform(name, amount, mode = 0) {
    const off = amount === null;
    if (name === 'repeat') this.seq.setRepeat(off ? 0 : amount);
    else if (name === 'filter' || name === 'crush') this.performance[name] = off ? 0 : amount;
    else if (name === 'glitch') this.grab.hold(mode, amount);
    else if (name === 'throw') { this.throwing = off ? 0 : amount; this.delay.boost = off ? 0 : .8; }
    else if (name === 'drop') this.dropping = off ? 0 : 1;
  }

  allNotesOff() { this.tryout.stop(); for (const t of this.tracks) { t.instrument.allNotesOff(); t.arp?.clear(); this.midi.allOff(t.route, this.moment()); } this.side.silence(); }

  setPatch(track, name, value) {
    if (!Number.isFinite(value)) return;
    track.patch[name] = value; this.refresh(track, name);
  }

  /* Where a knob stands before its LFO */
  standing(t, name) { const v = t.grabbed.has(name) ? t.touched.get(name) : t.locks.get(name) ?? t.gliding.get(name); return v === undefined ? t.patch[name] : v; }
  /* Works out where a knob is now, and tells whoever it belongs to */
  refresh(t, name) {
    let v = this.standing(t, name); if (v === undefined) return;
    const l = t.lfos.get(name); if (l) { l.value = Math.max(l.low, Math.min(l.high, v + l.now)); if (!l.quick) v = l.value; } // a quick knob gets the wave by itself
    if (t === this.box) this.setEffect(name, v);
    else if (name === 'gate') { const at = this.tracks.indexOf(t); if (at >= 0) this.seq.tracks[at].gate = v; }
    else if (name.startsWith(IN_MIX)) t.mix[name.slice(IN_MIX.length)] = v;
    else if (name.startsWith(IN_OWN)) t.own.set(name.slice(IN_OWN.length), v);
    else t.instrument.set(name, v);
  }

  // Recorded knob movement: glide between neighbouring steps, and give every knob back when its movement ends
  move(i) {
    const track = this.tracks[i], t = this.seq.tracks[i], p = t.pattern, now = this.seq.playing && p ? p.motion : null;
    if (track.moving !== now) {
      for (const k in track.moving) { track.gliding.delete(k); this.refresh(track, k); }
      track.moving = now;
    }
    if (!now || this.seq.step < 0) return;
    const at = this.seq.place(t), next = (at + 1) % t.length;
    for (const k in now) {
      const a = now[k][at], b = now[k][next];
      if (a === null || a === undefined) track.gliding.delete(k);
      else track.gliding.set(k, b === null || b === undefined ? a : a + (b - a) * this.seq.pos);
      if (!track.grabbed.has(k)) this.refresh(track, k);
    }
  }

  render(left, right, n) {
    left.fill(0); right.fill(0); this.follow();
    if (this.rig) this.rig.render(left, right, n);
    else this.renderTracks(left, right, n);
    this.limiter.process(left, right, n);
    if (!this.rig) this.recorder.write(left, right, n);
    this.click(left, right, n);
    const { listener } = this, hush = this.hush || listener.playing ? 1 : 0;
    if (hush || this.hushS > .001) for (let i = 0; i < n; i++) { this.hushS += (hush - this.hushS) * .002; left[i] *= 1 - this.hushS; right[i] *= 1 - this.hushS; } // quiet for the microphone, while everything runs on
    if (listener.busy && listener.render(left, right, n)) this.onevent({ t: 'listened' });
    this.time += n / this.sr; this.offset = 0;
  }

  /* The metronome comes after the recorder, so that it is heard but never ends up in a capture or a sample */
  click(left, right, n) {
    if (this.clickLevel > .001) for (let i = this.clickAt; i < n; i++) {
      this.clickPhase += this.clickHz / this.sr; const x = Math.sin(6.28318 * this.clickPhase) * this.clickLevel, room = 1 - Math.abs(x); this.clickLevel *= .9975;
      left[i] = left[i] * room + x; right[i] = right[i] * room + x;
    }
    this.clickAt = 0;
  }

  renderTracks(left, right, n) {
    const { mixL, mixR, plainL, plainR, echoL, echoR, roomL, roomR, cutL, cutR } = this;
    for (let from = 0, c = 0; from < n; from += CHUNK, c++) {
      this.offset = from; this.seq.advance(CHUNK); this.midi.run(this.seq, this.moment(), CHUNK / this.sr); this.position = this.seq.playing ? this.now() : this.position + CHUNK * this.seq.bpm / (15 * this.sr);
      for (let i = 0; i < this.tracks.length; i++) this.tracks[i].arp?.run(this, i, CHUNK * this.seq.bpm / (15 * this.sr)); this.side.run(CHUNK * this.seq.bpm / (15 * this.sr));
      mixL.fill(0); mixR.fill(0); plainL.fill(0); plainR.fill(0); echoL.fill(0); echoR.fill(0); roomL.fill(0); roomR.fill(0); cutL.fill(0); cutR.fill(0);
      if (this.seq.step !== this.beat) { this.beat = this.seq.step; if (this.seq.playing) { this.ducker.beat(this.beat); for (const t of this.tracks) t.own.duck?.beat(this.beat); } }
      this.ducker.run();
      this.throwS += (this.throwing - this.throwS) * .06; this.dropS += (this.dropping - this.dropS) * .08;
      const open = 1 - this.dropS, sag = 1 - this.dip * this.age * .05; // the supply sags a little under each kick
      for (let i = 0; i < this.tracks.length; i++) { this.move(i); this.waves(this.tracks[i]); this.renderTrack(this.tracks[i], this.parts[c], sag * open); }
      for (let i = this.leaving.length - 1; i >= 0; i--) { const t = this.leaving[i]; t.left--; this.renderTrack(t, this.parts[c], sag * open); if (!t.left) { this.leaving.splice(i, 1); if (t.own.ringing) this.tails.push(t.own); } } // its own echoes ring on
      this.waves(this.box);
      const stepLength = 15 * this.sr / this.seq.bpm, pump = 1 - this.ducker.wet * this.dip;
      for (let i = 0; i < this.tracks.length; i++) this.tracks[i].own.process(this, pump, this.position, stepLength);
      for (let i = 0; i < this.leaving.length; i++) this.leaving[i].own.process(this, pump, this.position, stepLength);
      for (let i = this.tails.length - 1; i >= 0; i--) { const x = this.tails[i]; x.begin(this); x.process(this, pump, this.position, stepLength); if (!x.ringing) this.tails.splice(i, 1); }
      this.glitch.process(cutL, cutR, CHUNK, this.position, stepLength);
      this.glitchEchoS += ((this.glitch.on ? this.glitchEcho : 0) - this.glitchEchoS) * .06; const thrown = this.glitchEchoS * this.glitchEchoS * 1.5;
      for (let j = 0; j < CHUNK; j++) { mixL[j] += cutL[j]; mixR[j] += cutR[j]; echoL[j] += cutL[j] * thrown; echoR[j] += cutR[j] * thrown; }
      this.delay.process(echoL, echoR, mixL, mixR, CHUNK, roomL, roomR, pump);
      this.reverb.process(roomL, roomR, mixL, mixR, CHUNK, pump);
      this.grab.process(mixL, mixR, CHUNK, this.position, stepLength);
      this.performance.process(mixL, mixR, CHUNK);
      this.bus.process(mixL, mixR, CHUNK);
      this.compare(left, right, from);
      this.tryout.render(left, right, from, CHUNK);
    }
  }

  /* One track into the mix. `open` is how much the whole box lets through. */
  renderTrack(t, part, open) {
    const { instrument: x, strips, mix } = t, { pipes } = x; t.own.begin(this);
    if (!pipes) { const other = x.stereo ? this.right : part; x.render(part, CHUNK, other); this.strip(t, strips[0], part, other, open, mix); return; }
    for (let k = 0; k < pipes.length; k++) { // each sound goes its own way; what is set for the track as a whole is the least it gets
      const s = strips[k], goal = this.aim(t, k); part.fill(0);
      if (x.renderPart(k, part, CHUNK) || this.rings(s, goal)) this.strip(t, s, part, part, open, goal);
      else { for (let j = 0; j < MIX.length; j++) s.now[MIX[j]] = goal[MIX[j]]; s.warm = 0; }
    }
  }

  /* A drum that is over can still be heard in its filter or chorus */
  rings(s, goal) { return s.quiet < RINGS && (goal.filter > .001 || goal.chorus > .001); }

  /* Where one drum's way through the mix is heading */
  aim(t, k) {
    const { mix } = t, p = t.instrument.pipes[k], goal = this.goal;
    goal.level = mix.level; goal.glitch = mix.glitch; goal.filter = mix.filter; goal.chorus = mix.chorus; goal.drive = Math.max(p.drive, mix.drive); goal.duck = k === KICK ? 0 : Math.max(p.duck, mix.duck); goal.delay = Math.max(p.delay, mix.delay); goal.reverb = Math.max(p.reverb, mix.reverb); goal.pan = Math.max(0, Math.min(1, mix.pan + p.pan - .5)); return goal;
  }

  /* Drive, ducking, level and pan, and the way to the delay and reverb */
  strip(t, s, part, other, open, goal) {
    const { mixL, mixR, plainL, plainR, echoL, echoR, roomL, roomR, cutL, cutR } = this, { own } = t, { kind, on, tone } = own.driver, { delay, reverb, glitch } = own, v = s.now, dip = own.dip(this.dip);
    if (t.left < FADE) for (let j = 0; j < CHUNK; j++) { const g = (t.left + 1 - j / CHUNK) / FADE; part[j] *= g; if (other !== part) other[j] *= g; }
    for (let k = 0; k < MIX.length; k++) v[MIX[k]] += (goal[MIX[k]] - v[MIX[k]]) * .03;
    const byLevel = t.quick.level, byPan = t.quick.pan, moved = byLevel || byPan; let g = v.level * v.level * 1.5, pl = Math.cos(v.pan * Math.PI / 2) * g, pr = Math.sin(v.pan * Math.PI / 2) * g;
    const pre = 1 + v.drive * v.drive * 11, post = Math.pow(pre, .27 * v.drive - .8), soft = 1 - .45 * v.drive, wet = Math.min(1, v.drive * 6) * on, cut = v.glitch < .0005 ? 0 : v.glitch;
    const duck = (1 - v.duck * dip) * open, echo = v.delay * v.delay * 1.8 + this.throwS * .8, room = v.reverb * v.reverb * 1.3 + this.age * .012; // tracks leak into the room
    const sd = own.share.delay, sr = own.share.reverb, sg = own.share.glitch, mine = sd > 0 || sr > 0 || (cut > 0 && sg > 0); // how much goes to the track's own effects
    if (sd > 0) delay.used = true; if (sr > 0) reverb.used = true; if (cut > 0 && sg > 0) glitch.used = true;
    const { drivenL, drivenR } = this; let peak = 0;
    for (let j = 0; j < CHUNK; j++) {
      const x = part[j], z = other[j], a = x < 0 ? -x : x; if (a > peak) peak = a;
      s.warm += ((kind ? s.left.run(kind, x * pre) : sat(x * pre + .08 * v.drive)) * post - s.warm) * soft;
      let w = s.warm; if (other !== part) { s.warmR += ((kind ? s.right.run(kind, z * pre) : sat(z * pre + .08 * v.drive)) * post - s.warmR) * soft; w = s.warmR; }
      let u = s.warm; if (tone !== 0) { u = s.left.tone(u, tone, this.shade); w = other === part ? u : s.right.tone(w, tone, this.shade); }
      drivenL[j] = x + (u - x) * wet; drivenR[j] = z + (w - z) * wet;
    }
    if (v.filter > .0005 || v.chorus > .0005 || s.filter.wet > 0 || s.chorus.wet > 0) this.insert(t, s, v, other === part);
    for (let j = 0; j < CHUNK; j++) {
      if (moved) { const at = Math.max(0, Math.min(1, v.pan + (byPan ? byPan[j] : 0))) * Math.PI / 2; g = Math.max(0, v.level + (byLevel ? byLevel[j] : 0)); g *= g * 1.5; pl = Math.cos(at) * g; pr = Math.sin(at) * g; }
      plainL[j] += part[j] * pl; plainR[j] += other[j] * pr;
      const l = drivenL[j] * duck * pl, r = drivenR[j] * duck * pr;
      if (cut > 0) { mixL[j] += l * (1 - cut); mixR[j] += r * (1 - cut); if (sg < 1) { cutL[j] += l * cut * (1 - sg); cutR[j] += r * cut * (1 - sg); } } else { mixL[j] += l; mixR[j] += r; }
      if (mine) {
        if (sg > 0 && cut > 0) { glitch.l[j] += l * cut * sg; glitch.r[j] += r * cut * sg; }
        if (sd > 0) { delay.l[j] += l * echo * sd; delay.r[j] += r * echo * sd; } if (sd < 1) { echoL[j] += l * echo * (1 - sd); echoR[j] += r * echo * (1 - sd); }
        if (sr > 0) { reverb.l[j] += l * room * sr; reverb.r[j] += r * room * sr; } if (sr < 1) { roomL[j] += l * room * (1 - sr); roomR[j] += r * room * (1 - sr); }
      } else { echoL[j] += l * echo; echoR[j] += r * echo; roomL[j] += l * room; roomR[j] += r * room; }
    }
    if (peak > t.peak) t.peak = peak;
  }

  /* The filter and then the chorus, on one track or one drum */
  insert(t, s, v, same) {
    const { drivenL: l, drivenR: r } = this, { own } = t;
    const filter = v.filter > .0005 ? v.filter : 0, chorus = v.chorus > .0005 ? v.chorus : 0;
    if (filter || s.filter.wet) { s.filter.run(l, same ? l : r, filter, own.filterHand, own.filterHand.trk ? t.instrument.sounding?.() ?? 60 : 60, own.on.filter ? t.quick.filter : null); if (same) r.set(l); }
    if (chorus || s.chorus.wet) s.chorus.run(l, r, chorus, own.chorusHand);
    let least = l[0], most = least; for (let j = 1; j < CHUNK; j++) { if (l[j] < least) least = l[j]; if (l[j] > most) most = l[j]; } // what stands still cannot be heard
    if (most - least > 1e-5) s.quiet = 0; else s.quiet++;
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

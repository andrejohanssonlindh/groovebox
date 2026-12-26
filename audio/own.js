/* The effects a track has to itself. Each one is either shared, which is the one on Mix, or the track's own, and changing
   between them is a short glide. An effect that has gone quiet is not worked out at all until there is sound for it again. */
import { CHUNK } from './sequencer.js';
import { ChorusHand, chorusDefaults } from './effects/chorus.js';
import { TapeDelay } from './effects/delay.js';
import { Driver } from './effects/drive.js';
import { Ducker } from './effects/duck.js';
import { FilterHand, filterDefaults } from './effects/filter.js';
import { Glitch } from './effects/glitch.js';
import { Reverb } from './effects/reverb.js';

export const OWN = ['delay', 'reverb', 'glitch', 'drive', 'duck', 'filter', 'chorus'];
/* These work on the track itself, before it is sent anywhere. Every track has them at hand; its own is only a matter of whose settings they follow. */
const INSERTS = ['drive', 'filter', 'chorus'];
/* How much memory an effect needs for each side, in samples. It is made ready outside the audio thread. */
export const memoryOf = (unit, sampleRate) => unit === 'delay' ? TapeDelay.memory(sampleRate) : unit === 'glitch' ? Glitch.memory(sampleRate) : 0;
const SILENT = 1e-5, SLEEP = { delay: 7, reverb: .8, glitch: 8.5 }; // seconds of silence after which nothing can come out any more
const chunk = () => new Float32Array(CHUNK), all = value => Object.fromEntries(OWN.map(u => [u, value]));

/* An effect that sound is sent to, with what goes in */
class Unit {
  constructor(kind, sampleRate, memory) {
    this.fx = kind === 'delay' ? new TapeDelay(sampleRate, memory) : kind === 'glitch' ? new Glitch(sampleRate, memory) : new Reverb(sampleRate);
    this.l = chunk(); this.r = chunk(); this.most = SLEEP[kind] * sampleRate / CHUNK; this.quiet = this.most; this.used = false;
  }
  clear() { if (this.used) { this.l.fill(0); this.r.fill(0); this.used = false; } }
  get awake() { return this.quiet < this.most; }
  /* Is there anything to do? */
  listen() { if (this.used && loud(this.l, this.r)) this.quiet = 0; return this.awake; }
}
const loud = (l, r) => { for (let j = 0; j < CHUNK; j++) if (l[j] > SILENT || l[j] < -SILENT || r[j] > SILENT || r[j] < -SILENT) return true; return false; };

export class OwnEffects {
  constructor(sampleRate) {
    this.sr = sampleRate; this.bpm = 104; this.on = all(false); this.share = all(0); this.fresh = true; // share: how much goes to the track's own, from 0 to 1
    this.delay = this.reverb = this.glitch = null; this.outL = chunk(); this.outR = chunk();
    this.drive = { kind: 0, tone: 0 }; this.driver = new Driver(); this.filter = filterDefaults(); this.filterHand = new FilterHand(); this.chorus = chorusDefaults(); this.chorusHand = new ChorusHand(sampleRate); this.duck = null; this.echo = 0; this.echoS = 0;
  }
  /* list: which effects are the track's own from now on. Returns the ones that are new and need to be told their settings. */
  take(list, memory = {}) {
    const made = [];
    for (const u of OWN) {
      this.on[u] = list.includes(u); if (this.fresh) this.share[u] = this.on[u] ? 1 : 0;
      if (!this.on[u] || this[u] && !INSERTS.includes(u)) continue;
      if (u === 'duck') this.duck = new Ducker(this.sr); else if (!INSERTS.includes(u)) this[u] = new Unit(u, this.sr, memory[u]); made.push(u);
    }
    this.fresh = false; this.setTempo(this.bpm); return made;
  }
  /* A new effect starts where its settings are instead of gliding there */
  settle(unit) { if (unit === 'delay') this.delay.fx.time = this.delay.fx.target; else if (unit === 'reverb') this.reverb.fx.mix = this.reverb.fx.type; }
  setTempo(bpm) { this.bpm = bpm; this.delay?.fx.setTempo(bpm); }
  set(name, value) {
    const at = name.indexOf('.'), unit = name.slice(0, at), what = name.slice(at + 1);
    if (INSERTS.includes(unit)) this[unit][what] = value; else if (unit === 'duck') this.duck?.set(what, value);
    else if (name === 'glitch.echo') this.echo = value; else if (unit === 'glitch') { if (this.glitch) this.glitch.fx[what] = value; } else this[unit]?.fx.set(what, value);
  }
  /* Before the track is worked out. shared: where the settings on Mix are */
  begin(shared) {
    const { on } = this; this.driver.run((on.drive ? this : shared).drive); this.filterHand.run((on.filter ? this : shared).filter); this.chorusHand.run((on.chorus ? this : shared).chorus); this.duck?.run();
    for (let k = 0; k < OWN.length; k++) { const u = OWN[k], goal = this.on[u] ? 1 : 0, s = this.share[u]; if (s !== goal) this.share[u] = Math.abs(goal - s) < .002 ? goal : s + (goal - s) * .03; }
    this.delay?.clear(); this.reverb?.clear(); this.glitch?.clear();
  }
  /* How far down a ducked sound is */
  dip(shared) { return this.duck ? shared + (this.duck.dip - shared) * this.share.duck : shared; }
  get ringing() { return !!(this.delay?.awake || this.reverb?.awake || this.glitch?.awake); }

  /* After the track is worked out. What comes out is added to the mix. What an effect passes on goes to the track's own next one, or to the shared one. */
  process(box, pump, position, stepLength) {
    const { outL, outR, delay, reverb, glitch, share } = this; if (!delay && !reverb && !glitch) return;
    const { mixL, mixR, echoL, echoR, roomL, roomR } = box; if (this.duck) pump += (1 - this.duck.wet * this.duck.dip - pump) * share.duck;
    if (glitch?.listen()) {
      const { l, r, fx } = glitch, here = delay ? share.delay : 0; fx.process(l, r, CHUNK, position, stepLength); this.echoS += ((fx.on ? this.echo : 0) - this.echoS) * .06; const thrown = this.echoS * this.echoS * 1.5;
      if (loud(l, r)) glitch.quiet = 0; else glitch.quiet++;
      for (let j = 0; j < CHUNK; j++) { mixL[j] += l[j]; mixR[j] += r[j]; }
      if (thrown > 1e-5) { if (here < 1) for (let j = 0; j < CHUNK; j++) { echoL[j] += l[j] * thrown * (1 - here); echoR[j] += r[j] * thrown * (1 - here); } if (here > 0) { delay.used = true; for (let j = 0; j < CHUNK; j++) { delay.l[j] += l[j] * thrown * here; delay.r[j] += r[j] * thrown * here; } } }
    }
    if (delay?.listen()) {
      outL.fill(0); outR.fill(0); const near = reverb && this.on.reverb; if (near) reverb.used = true; delay.fx.boost = box.delay.boost;
      delay.fx.process(delay.l, delay.r, outL, outR, CHUNK, near ? reverb.l : roomL, near ? reverb.r : roomR, pump); this.add(delay, mixL, mixR);
    }
    if (reverb?.listen()) { outL.fill(0); outR.fill(0); reverb.fx.process(reverb.l, reverb.r, outL, outR, CHUNK, pump); this.add(reverb, mixL, mixR); }
  }
  add(unit, mixL, mixR) { const { outL, outR } = this; if (loud(outL, outR)) unit.quiet = 0; else unit.quiet++; for (let j = 0; j < CHUNK; j++) { mixL[j] += outL[j]; mixR[j] += outR[j]; } }
}

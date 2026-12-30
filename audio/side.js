/* Keys for other gear alone: held notes and an arp of their own, which go out over MIDI and are never heard here. It is no track, so the jam knows nothing of it.
   Many synths, the Syntakt among them, play one note at a time on each track. Spread out, a chord gets a channel for each of its notes.
   Nothing here allocates after the constructor. */
import { Arp, HAND } from './arp.js';
import { Route } from './midi-out.js';

const LANES = 4; // notes of a chord that get a channel each
export const SIDE = 2; // how its messages are marked

export class Side {
  constructor(engine) {
    this.engine = engine; this.sr = engine.sr; this.arp = new Arp('side'); this.lanes = Array.from({ length: LANES }, () => new Route('side')); this.spread = false; this.next = 0;
    // The arp reads the shared clock, and finds here how long its notes are
    this.gate = { gate: .55 }; this.seq = Object.create(engine.seq, { tracks: { value: [this.gate] } });
  }
  get position() { return this.engine.position; }
  now() { return this.engine.now(); }

  /* channel: 1 to 16, or 0 for nowhere */
  set({ channel, port, spread, gate, arp }) {
    const { midi } = this.engine, at = this.engine.moment(); if (this.spread !== spread) for (const r of this.lanes) midi.allOff(r, at); this.spread = spread; this.gate.gate = gate;
    this.lanes.forEach((r, k) => midi.route(r, { channel: channel && Math.min(16, channel + k), way: 'standard', here: false, port }, at)); this.arp.set(this, 0, arp);
  }
  press(note, accent) { this.arp.press(note, accent, HAND); if (!this.arp.on) this.strike(0, note, accent); }
  letGo(note) { this.arp.release(this, 0, note, HAND); if (!this.arp.on) this.lift(0, note); }
  run(steps) { this.arp.run(this, 0, steps); }
  silence() { this.arp.clear(); for (const r of this.lanes) this.engine.midi.allOff(r, this.engine.moment()); }

  strike(_, note, accent) {
    let r = this.lanes[0];
    if (this.spread) { r = this.lanes.find(x => holds(x, note)) || this.lanes.find(x => !x.count); if (!r) { r = this.lanes[this.next]; this.next = (this.next + 1) % LANES; this.engine.midi.allOff(r, this.engine.moment()); } }
    this.engine.midi.noteOn(r, note, accent, this.engine.moment(), SIDE);
  }
  lift(_, note) { for (const r of this.lanes) if (holds(r, note)) this.engine.midi.noteOff(r, note, this.engine.moment(), SIDE); }
}
function holds(r, note) { for (let k = 0; k < r.count; k++) if (r.held[k] === note) return true; return false; }

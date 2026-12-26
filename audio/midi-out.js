/* What goes out to other gear: notes of the tracks that are sent there, and the clock.
   Messages are kept with their exact time until the page fetches them. Nothing here allocates after the constructor. */
import { padOf, pitchOf } from './instruments/sampler.js';

export const ROOM = 512; // messages in one block
const HELD = 32;
/* How drums and pads go out: 'standard' as the usual drum notes, 'row' as a row of pads from 36 up, as on the K.O. II,
   'each' with a channel for each sound, from the track's own up, as the tracks of an Elektron box are played */
export const WAYS = ['standard', 'row', 'each'];
const STANDARD = [36, 38, 39, 42, 46, 45, 50, 51], MIDDLE = 60;
export const velocityOf = accent => Math.max(1, Math.min(127, Math.round(96 + accent * (accent < 0 ? 80 : 31))));
export const accentOf = velocity => velocity < 96 ? (velocity - 96) / 80 : (velocity - 96) / 31;

/* Where a track is sent. channel: 1 to 16. here: is it heard from this box as well? port: a number the page gives each device, 0 for all */
export class Route {
  constructor(type) { this.type = type; this.channel = 0; this.way = 'standard'; this.here = true; this.port = 0; this.held = new Int16Array(HELD); this.count = 0; }
  noteOf(note) {
    if (this.type !== 'drums' && this.type !== 'sampler') return note;
    const up = this.type === 'sampler' ? pitchOf(note) : 0, pad = this.type === 'sampler' ? padOf(note) : note;
    return Math.max(0, Math.min(127, (this.way === 'each' ? MIDDLE : this.way === 'row' || this.type === 'sampler' ? 36 + pad : STANDARD[pad]) + up));
  }
  channelOf(note) { return this.way !== 'each' || (this.type !== 'drums' && this.type !== 'sampler') ? this.channel : Math.min(16, this.channel + (this.type === 'sampler' ? padOf(note) : note)); }
}

export class MidiOut {
  constructor() {
    this.count = 0; this.at = new Float64Array(ROOM); this.bytes = new Uint8Array(ROOM * 3); this.port = new Uint8Array(ROOM); this.hand = new Uint8Array(ROOM);
    this.lead = false; this.runs = -1; this.sent = -1; this.phase = 0; this.waiting = false; this.rolling = false;
  }
  put(at, a, b = 0, c = 0, port = 0, hand = 0) {
    if (this.count >= ROOM) return; const k = this.count++; this.at[k] = at; this.bytes[k * 3] = a; this.bytes[k * 3 + 1] = b; this.bytes[k * 3 + 2] = c; this.port[k] = port; this.hand[k] = hand;
  }
  noteOn(r, note, accent, at, hand = 0) {
    if (!r.channel) return; this.noteOff(r, note, at, hand); if (r.count === HELD) this.noteOff(r, r.held[0], at);
    r.held[r.count++] = note; this.put(at, 143 + r.channelOf(note), r.noteOf(note), velocityOf(accent), r.port, hand);
  }
  noteOff(r, note, at, hand = 0) {
    for (let k = 0; k < r.count; k++) if (r.held[k] === note) { r.count--; for (; k < r.count; k++) r.held[k] = r.held[k + 1]; this.put(at, 127 + r.channelOf(note), r.noteOf(note), 0, r.port, hand); return; }
  }
  allOff(r, at) { while (r.count) this.noteOff(r, r.held[r.count - 1], at); }
  route(r, { channel, way, here, port }, at) {
    if (r.channel !== channel || r.way !== way || r.port !== port) this.allOff(r, at);
    r.channel = channel; r.way = way; r.here = here; r.port = port;
  }

  setLead(on, playing, at) { if (on === this.lead) return; this.lead = on; if (!on && this.rolling) this.put(at, 252); this.rolling = false; this.waiting = playing; this.sent = -1; this.runs = -1; }
  /* The clock, once for every chunk. A box that is told to lead while the music plays starts the others at the next bar. */
  run(seq, at, seconds) {
    if (!this.lead) return;
    if (!seq.playing || seq.step < 0) {
      if (this.rolling) { this.rolling = false; this.put(at, 252); this.phase = 0; }
      this.waiting = false; this.runs = -1; if ((this.phase += seconds * seq.bpm * .4) >= 1) { this.phase -= 1; this.put(at, 248); } return; // so that the others know the tempo beforehand
    }
    const now = Math.floor(seq.straight() * 6 + 1e-6);
    if (this.runs !== seq.runs) { this.runs = seq.runs; this.sent = now - 1; if (!this.waiting) this.start(at, seq); }
    if (this.waiting && seq.step % 16 === 0 && this.sent < seq.step * 6) { this.waiting = false; this.start(at, seq); }
    while (this.sent < now) { this.sent++; this.put(at, 248); }
  }
  start(at, seq) { if (this.rolling) this.put(at - .003, 252); this.rolling = true; this.put(at - .002, 250); this.phase = 0; } // just before the first tick, as gear expects
}

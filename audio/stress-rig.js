/* The load for the stress test: many Glöds, each holding three notes with every oscillator on,
   noise in the mix and knobs moving. All of them are made up front, because making one while
   sound is running could cause the very gap the test is looking for. */
import { Glod } from './instruments/glod.js';

export const MAX_GLODS = 64;
const CHORDS = [[45, 52, 60], [41, 48, 57], [48, 55, 64], [43, 50, 59]];
const CHORD_SECONDS = 6;

export class StressRig {
  constructor(sampleRate, blockSize) {
    this.sr = sampleRate; this.count = 0; this.frame = 0; this.mix = 0;
    this.buf = new Float32Array(blockSize);
    this.slots = Array.from({ length: MAX_GLODS }, (_, i) => {
      const glod = new Glod(sampleRate, 22222 + i * 7919);
      const patch = { mode: 0, o1oct: 2, o2oct: 2, o3oct: 2, o2wav: 1 + i % 5, noise: .12, pink: 1, atk: .45, dec: .6, sus: .8, cont: .15, vol: .7 };
      for (const k in patch) glod.set(k, patch[k]);
      return { glod, level: 0, chord: -1, pan: .5 + .4 * Math.sin(i * 2.4), phase: i * 1.7 };
    });
  }

  setCount(n) { this.count = Math.max(0, Math.min(MAX_GLODS, n | 0)); }

  play(slot, chord) {
    if (slot.chord >= 0) for (let k = 0; k < 3; k++) slot.glod.noteOff(CHORDS[slot.chord][k]);
    slot.chord = chord;
    if (chord >= 0) for (let k = 0; k < 3; k++) slot.glod.noteOn(CHORDS[chord][k]);
  }

  render(left, right, n) {
    const t = this.frame / this.sr, chord = Math.floor(t / CHORD_SECONDS) % CHORDS.length;
    this.frame += n;
    // Keep the total loudness steady however many are playing
    this.mix += ((this.count ? .5 / Math.sqrt(this.count) : 0) - this.mix) * .01;
    for (let i = 0; i < MAX_GLODS; i++) {
      const s = this.slots[i], on = i < this.count;
      if (!on && s.level < .001) { if (s.chord >= 0) { this.play(s, -1); s.level = 0; } continue; } // costs nothing when out
      if (on && s.chord !== chord) this.play(s, chord);
      s.glod.set('cut', .5 + .15 * Math.sin(t * .7 + s.phase));
      s.glod.set('emp', .3 + .25 * Math.sin(t * .43 + s.phase));
      s.glod.set('drv', .35 + .2 * Math.sin(t * .31 + s.phase));
      s.glod.set('o2tun', .1 * Math.sin(t * .23 + s.phase));
      s.glod.render(this.buf, n);
      const target = on ? 1 : 0, step = (target - s.level) / n * .04; // fade in and out, so a change never clicks
      for (let j = 0; j < n; j++) {
        s.level += step;
        const y = this.buf[j] * s.level * this.mix;
        left[j] += y * (1 - s.pan); right[j] += y * s.pan;
      }
    }
  }
}

/* The whole box: holds the instruments, mixes them and ends in the limiter.
   No Web Audio here, so it can be rendered and measured in Node. */
import { Glod } from './instruments/glod.js';
import { Limiter } from './limiter.js';
import { StressRig } from './stress-rig.js';

export class Engine {
  constructor(sampleRate, blockSize = 128) {
    this.sr = sampleRate; this.blockSize = blockSize;
    this.buf = new Float32Array(blockSize);
    this.tracks = [{ instrument: new Glod(sampleRate), level: .8, pan: .5 }];
    this.limiter = new Limiter(sampleRate);
    this.rig = null;
  }

  message(m) {
    const track = this.tracks[m.track || 0];
    switch (m.t) {
      case 'on': track?.instrument.noteOn(m.note); break;
      case 'off': track?.instrument.noteOff(m.note); break;
      case 'set': track?.instrument.set(m.name, m.value); break;
      case 'panic': for (const t of this.tracks) t.instrument.allNotesOff(); break;
      case 'stress': // a count starts or changes the test, null ends it
        if (m.count === null) this.rig = null;
        else { this.rig ||= new StressRig(this.sr, this.blockSize); this.rig.setCount(m.count); }
        break;
    }
  }

  render(left, right, n) {
    left.fill(0); right.fill(0);
    if (this.rig) this.rig.render(left, right, n);
    else for (let k = 0; k < this.tracks.length; k++) {
      const t = this.tracks[k], gl = t.level * Math.SQRT2 * Math.cos(t.pan * Math.PI / 2), gr = t.level * Math.SQRT2 * Math.sin(t.pan * Math.PI / 2);
      t.instrument.render(this.buf, n);
      for (let i = 0; i < n; i++) { left[i] += this.buf[i] * gl; right[i] += this.buf[i] * gr; }
    }
    this.limiter.process(left, right, n);
  }
}

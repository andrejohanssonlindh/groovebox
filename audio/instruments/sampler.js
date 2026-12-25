/* Twelve pads playing recorded sound, eight voices. Each pad is a note number, 0 to 11.
   Same contract as every instrument, but in stereo: render(left, n, right).
   A sample is { rate, channels, data }, data being 16-bit, left and right taking turns when there are two channels.
   Several pads can share one sample and play different parts of it. */
export const PADS = 12;
export const PAD_FIELDS = { start: 0, end: 1, tune: 0, tone: 1, decay: 1, level: .8, mode: 0, back: 0 };
export const ONCE = 0, HELD = 1, LOOP = 2;
const VOICES = 8;

class Voice {
  constructor() {
    this.pad = -1; this.sample = null; this.at = 0; this.from = 0; this.to = 0; this.speed = 1; this.age = 0;
    this.env = 0; this.fall = 1; this.gain = 0; this.releasing = false; this.t = 0;
    this.a1 = this.b1 = this.a2 = this.b2 = 0; this.lastL = this.lastR = 0;
  }
}

export class Sampler {
  constructor(sampleRate) {
    this.sr = sampleRate; this.stereo = true;
    this.pads = Array.from({ length: PADS }, () => ({ ...PAD_FIELDS })); this.sounds = new Array(PADS).fill(null);
    this.where = {}; for (let i = 0; i < PADS; i++) for (const f in PAD_FIELDS) this.where[`pad${i + 1}.${f}`] = [this.pads[i], f];
    this.voices = Array.from({ length: VOICES }, () => new Voice()); this.clock = 0;
    this.tailL = this.tailR = 0; this.tailFall = Math.exp(-1 / (sampleRate * .0015));
    this.fadeIn = 1 / (sampleRate * .0006); this.fadeOut = Math.exp(-1 / (sampleRate * .006)); this.edge = sampleRate * .003;
  }

  set(name, value) { if (!Number.isFinite(value)) return; const w = this.where[name]; if (w) w[0][w[1]] = value; }
  /* Which sample each pad plays. Voices already sounding finish with the one they started with. */
  assign(sounds) { for (let i = 0; i < PADS; i++) this.sounds[i] = sounds[i] || null; }

  silence(v) { this.tailL += v.lastL; this.tailR += v.lastR; v.lastL = v.lastR = 0; v.pad = -1; v.sample = null; } // what was sounding fades instead of clicking

  noteOn(note, accent = 0) {
    const s = this.sounds[note], p = this.pads[note]; if (!s || !p) return;
    let v = null;
    for (let i = 0; i < VOICES; i++) { const x = this.voices[i]; if (x.pad === note) { v = x; break; } if (!v || (v.pad >= 0 && (x.pad < 0 || x.age < v.age))) v = x; }
    if (v.pad >= 0) this.silence(v);
    const frames = s.data.length / s.channels, a = Math.min(p.start, p.end), b = Math.max(p.start, p.end);
    v.from = Math.floor(a * frames); v.to = Math.max(v.from + 32, Math.floor(b * frames)); if (v.to > frames) { v.to = frames; v.from = Math.max(0, Math.min(v.from, frames - 32)); }
    v.pad = note; v.sample = s; v.age = ++this.clock; v.t = 0; v.env = 0; v.releasing = false;
    v.at = p.back ? v.to - 1 : v.from; v.a1 = v.b1 = v.a2 = v.b2 = 0;
    v.gain = p.level * p.level * 1.5 * (accent ? 1.4 : 1);
  }
  noteOff(note) { if (this.pads[note]?.mode === ONCE) return; for (let i = 0; i < VOICES; i++) if (this.voices[i].pad === note) this.voices[i].releasing = true; }
  allNotesOff() { for (let i = 0; i < VOICES; i++) if (this.voices[i].pad >= 0) this.voices[i].releasing = true; }

  read(v, channel) { // four-point curve between samples, silent outside the sample
    const { data, channels } = v.sample, i = Math.floor(v.at), f = v.at - i, k = i * channels + channel;
    const a = data[k - channels] || 0, b = data[k] || 0, c = data[k + channels] || 0, d = data[k + 2 * channels] || 0;
    return (((((.5 * (d - a) + 1.5 * (b - c)) * f + (a - 2.5 * b + 2 * c - .5 * d)) * f) + .5 * (c - a)) * f + b) / 32768;
  }

  render(left, n, right) {
    left.fill(0); right.fill(0);
    for (let k = 0; k < VOICES; k++) {
      const v = this.voices[k]; if (v.pad < 0) continue;
      const p = this.pads[v.pad], two = v.sample.channels === 2, back = p.back > .5;
      const speed = v.sample.rate / this.sr * Math.pow(2, Math.round(p.tune * 24) / 12), step = back ? -speed : speed;
      const open = p.tone > .985, g = Math.tan(Math.PI * Math.min(180 * Math.pow(2, 6.8 * p.tone), this.sr * .45) / this.sr), d = 1 / (1 + g * (g + 1.2));
      const fall = p.decay > .985 ? 1 : Math.exp(-1 / (this.sr * (.01 + 2.5 * p.decay * p.decay * p.decay)));
      let decay = p.decay > .985 ? 1 : Math.exp(-v.t / (this.sr * (.01 + 2.5 * p.decay * p.decay * p.decay)));
      for (let i = 0; i < n; i++) {
        if (back ? v.at < v.from : v.at >= v.to) {
          if (p.mode === LOOP && !v.releasing) v.at += back ? v.to - v.from : v.from - v.to;
          else { this.silence(v); break; }
        }
        if (v.releasing) { v.env *= this.fadeOut; if (v.env < 1e-4) { this.silence(v); break; } } else if (v.env < 1) v.env = Math.min(1, v.env + this.fadeIn);
        // Ease out over the last moment, so a cut in the middle of a sound does not click. Loops cross their seam at full level.
        const rest = (back ? v.at - v.from : v.to - v.at) / speed, ease = p.mode !== LOOP && rest < this.edge ? rest / this.edge : 1, amp = v.env * ease * decay * v.gain;
        let l = this.read(v, 0), r = two ? this.read(v, 1) : l;
        if (!open) {
          let h = (l - (g + 1.2) * v.a1 - v.b1) * d, b = g * h + v.a1; v.a1 = g * h + b; l = g * b + v.b1; v.b1 = g * b + l;
          if (two) { h = (r - (g + 1.2) * v.a2 - v.b2) * d; b = g * h + v.a2; v.a2 = g * h + b; r = g * b + v.b2; v.b2 = g * b + r; } else r = l;
        }
        v.lastL = l * amp; v.lastR = r * amp; left[i] += v.lastL; right[i] += v.lastR;
        v.at += step; v.t++; decay *= fall;
        if (decay < 1e-4) { this.silence(v); break; }
      }
    }
    if (this.tailL !== 0 || this.tailR !== 0) for (let i = 0; i < n; i++) { left[i] += this.tailL; right[i] += this.tailR; this.tailL *= this.tailFall; this.tailR *= this.tailFall; if (Math.abs(this.tailL) + Math.abs(this.tailR) < 1e-6) { this.tailL = this.tailR = 0; break; } }
  }
}

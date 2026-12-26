/* Twelve pads playing recorded sound, eight voices. A pad plays its sound in one of three ways:
   tape     read straight through, so a higher note is also shorter
   stretch  pitch and length are apart: a play head sets the time, while the sound is read at its own pitch and rejoined where the waves match
   grains   a cloud of short pieces from around one place
   Same contract as every instrument, but in stereo: render(left, n, right). Nothing here allocates after the constructor.
   A sample is { rate, channels, data, marks }, data being 16-bit, left and right taking turns when there are two channels, and
   marks the frames where something is struck. Several pads can share one sample and play different parts of it. */
export const PADS = 12;
export const TAPE = 0, STRETCH = 1, GRAINS = 2;
export const PAD_FIELDS = {
  start: 0, end: 1, tune: 0, tone: 1, decay: 1, level: .8, mode: 0, back: 0,
  way: STRETCH, fine: 0, atk: 0, rel: 0, cut: 0, root: 0, // root is only for the screen: the note the sound has, or 0 to find it
  pace: 0, fit: 0,
  place: .2, travel: .25, size: .45, dense: .6, scatter: .2, width: .5, sparkle: 0
};
export const ONCE = 0, HELD = 1, LOOP = 2;
const VOICES = 8, GRAINS_EACH = 10, BLOCK = 64, POINTS = 56, NONE = new Int32Array(0);

/* A note says which pad and how many semitones above or below its own pitch: 0 to 11 are the pads as they are,
   the next twelve are one semitone up, and so on up to REACH, then one semitone down and on. */
export const REACH = 36, NOTES = PADS * (2 * REACH + 1);
export const padOf = note => note % PADS;
export const pitchOf = note => { const k = Math.floor(note / PADS); return k <= REACH ? k : REACH - k; };
export const noteFor = (pad, semitones) => { const s = Math.max(-REACH, Math.min(REACH, Math.round(semitones))); return pad + PADS * (s >= 0 ? s : REACH - s); };

export const attackTime = v => .0006 * Math.pow(4000, v);
export const releaseTime = v => .006 * Math.pow(400, v);
export const paceOf = v => Math.pow(2, 2 * v);
export const travelOf = v => v < .02 ? 0 : 2 * v;
export const grainTime = v => .012 * Math.pow(40, v);
export const overlapOf = v => .5 * Math.pow(16, v);
export const FIT_BEATS = [0, 1, 2, 4, 8, 16]; // how many beats the part is made to last

const HANN = Float32Array.from({ length: 1026 }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * Math.min(i, 1024) / 1024));

class Voice {
  constructor() {
    this.note = -1; this.pad = -1; this.sample = null; this.way = TAPE; this.pitch = 0; this.from = 0; this.to = 0; this.age = 0;
    this.env = 0; this.gain = 0; this.releasing = false; this.choked = false; this.t = 0;
    this.a1 = this.b1 = this.a2 = this.b2 = 0; this.lastL = this.lastR = 0;
    this.at = 0;                                  // tape: where it reads
    this.head = 0; this.old = 0; this.now = 0; this.mix = 1; this.mixUp = 0; this.wait = 0; this.mark = 0; // stretch: two readers, the time, and the crossfade between the readers
    this.moved = 0; this.next = 0;                // grains: how far the place has travelled, and samples until the next one
    this.gOn = new Uint8Array(GRAINS_EACH); this.gAt = new Float64Array(GRAINS_EACH); this.gOct = new Float32Array(GRAINS_EACH); this.gPos = new Float32Array(GRAINS_EACH); this.gInc = new Float32Array(GRAINS_EACH); this.gL = new Float32Array(GRAINS_EACH); this.gR = new Float32Array(GRAINS_EACH);
  }
}

export class Sampler {
  constructor(sampleRate, seed = 70913) {
    this.sr = sampleRate; this.stereo = true; this.seed = seed; this.bpm = 104; this.bend = this.bendS = 0;
    this.pads = Array.from({ length: PADS }, () => ({ ...PAD_FIELDS })); this.sounds = new Array(PADS).fill(null); this.quick = this.pads.map(() => ({ pitch: null, tone: null }));
    this.where = {}; for (let i = 0; i < PADS; i++) for (const f in PAD_FIELDS) this.where[`pad${i + 1}.${f}`] = [this.pads[i], f];
    this.voices = Array.from({ length: VOICES }, () => new Voice()); this.clock = 0;
    this.l = new Float32Array(BLOCK); this.r = new Float32Array(BLOCK); this.want = new Float32Array(POINTS);
    this.tailL = this.tailR = 0; this.tailFall = Math.exp(-1 / (sampleRate * .0015)); this.edge = sampleRate * .003;
  }
  rnd() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648; } // -1 to 1

  set(name, value) { if (!Number.isFinite(value)) return; if (name === 'bend') { this.bend = value; return; } const w = this.where[name]; if (w) w[0][w[1]] = value; }
  /* Knobs that can follow a wave at every sample */
  quickFor(name) { const at = name.indexOf('.'), q = this.quick[+name.slice(3, at) - 1], key = name.slice(at + 1); return !q ? null : key === 'pitch' ? { at: q, key, as: 'pitch' } : key === 'tone' ? { at: q, key, as: 6.8 } : null; }
  setTempo(bpm) { this.bpm = bpm; }
  /* Which sample each pad plays. Voices already sounding finish with the one they started with. */
  assign(sounds) { for (let i = 0; i < PADS; i++) this.sounds[i] = sounds[i] || null; }

  silence(v) { this.tailL += v.lastL; this.tailR += v.lastR; v.lastL = v.lastR = 0; v.note = v.pad = -1; v.sample = null; } // what was sounding fades instead of clicking

  noteOn(note, accent = 0) {
    const pad = padOf(note), s = this.sounds[pad], p = this.pads[pad]; if (!s || !p) return;
    let v = null;
    for (let i = 0; i < VOICES; i++) {
      const x = this.voices[i]; if (x.pad < 0 || x.note === note || (x.pad === pad && x.t < this.sr * .012)) continue; // notes this close together are one chord, which does not cut itself off
      if ((p.cut === 1 && x.pad === pad) || (p.cut === 2 && this.pads[x.pad].cut === 2)) x.releasing = x.choked = true;
    }
    for (let i = 0; i < VOICES; i++) { const x = this.voices[i]; if (x.note === note) { v = x; break; } if (!v || (v.pad >= 0 && (x.pad < 0 || x.age < v.age))) v = x; }
    if (v.pad >= 0) this.silence(v);
    const frames = s.data.length / s.channels, a = Math.min(p.start, p.end), b = Math.max(p.start, p.end);
    v.from = Math.floor(a * frames); v.to = Math.max(v.from + 32, Math.floor(b * frames)); if (v.to > frames) { v.to = frames; v.from = Math.max(0, Math.min(v.from, frames - 32)); }
    v.note = note; v.pad = pad; v.pitch = pitchOf(note); v.sample = s; v.way = p.way; v.age = ++this.clock; v.t = 0; v.env = 0; v.releasing = v.choked = false;
    v.a1 = v.b1 = v.a2 = v.b2 = 0; v.gain = p.level * p.level * 1.5 * (accent ? 1.4 : 1);
    v.at = p.back ? v.to - 1 : v.from;
    v.head = v.old = v.now = 0; v.mix = 1; v.mixUp = 0; v.wait = this.sr * .003 * (this.clock % 8); // chords do not all look for their joins at once
    v.mark = this.nextMark(v, 1, p.back > .5);
    v.moved = 0; v.next = 0; v.gOn.fill(0);
  }
  noteOff(note) { for (let i = 0; i < VOICES; i++) { const v = this.voices[i]; if (v.note === note && v.pad >= 0 && (v.way === GRAINS || this.pads[v.pad].mode !== ONCE)) v.releasing = true; } }
  allNotesOff() { for (let i = 0; i < VOICES; i++) if (this.voices[i].pad >= 0) this.voices[i].releasing = true; }

  read(s, at, channel) { // four-point curve between samples, silent outside the sample
    const { data, channels } = s, i = Math.floor(at), f = at - i, k = i * channels + channel;
    const a = data[k - channels] || 0, b = data[k] || 0, c = data[k + channels] || 0, d = data[k + 2 * channels] || 0;
    return (((((.5 * (d - a) + 1.5 * (b - c)) * f + (a - 2.5 * b + 2 * c - .5 * d)) * f) + .5 * (c - a)) * f + b) / 32768;
  }

  // Each way fills this.l and this.r with up to n samples and says how many it made. Fewer than n means the sound has ended.
  tape(v, p, n, ratio) {
    const { l, r } = this, q = this.quick[v.pad].pitch, s = v.sample, two = s.channels === 2, back = p.back > .5, loop = p.mode === LOOP, speed = s.rate / this.sr * ratio, step = back ? -speed : speed;
    for (let i = 0; i < n; i++) {
      if (back ? v.at < v.from : v.at >= v.to) { if (loop && !v.releasing) v.at += back ? v.to - v.from : v.from - v.to; else return i; }
      // Ease out over the last moment, so a cut in the middle of a sound does not click. Loops cross their seam at full level.
      const rest = (back ? v.at - v.from : v.to - v.at) / speed, ease = !loop && rest < this.edge ? rest / this.edge : 1;
      l[i] = this.read(s, v.at, 0) * ease; r[i] = two ? this.read(s, v.at, 1) * ease : l[i]; v.at += q ? step * q[i] : step;
    }
    return n;
  }

  /* The next struck place after `at`, or the end of the part. Played backwards there are no attacks to look after. */
  nextMark(v, at, back) {
    const len = v.to - v.from; if (back) return len;
    const m = v.sample.marks || NONE, want = v.from + at; let a = 0, b = m.length;
    while (a < b) { const c = (a + b) >> 1; if (m[c] <= want) a = c + 1; else b = c; }
    return a < m.length && m[a] < v.to ? m[a] - v.from : len;
  }
  /* Time is v.now, counted from the start of the part. v.head reads at the wanted pitch and so runs ahead of time or falls behind it;
     when it has gone too far it is put back, at the nearest place where the wave looks the same. Attacks are always played from their very start. */
  stretch(v, p, n, ratio) {
    const { l, r, sr } = this, q = this.quick[v.pad].pitch, s = v.sample, two = s.channels === 2, back = p.back > .5, loop = p.mode === LOOP, len = v.to - v.from, fit = FIT_BEATS[Math.round(p.fit)] || 0;
    const plain = s.rate / sr, pace = plain * (fit ? Math.max(.05, Math.min(20, len / s.rate / (fit * 60 / this.bpm))) : paceOf(p.pace)), pitch = plain * ratio;
    const base = back ? v.to - 1 : v.from, dir = back ? -1 : 1, slack = s.rate * .008, hop = sr * .038, soft = sr * .016, quick = sr * .002;
    for (let i = 0; i < n; i++) {
      if (v.now >= v.mark) { // an attack, or the end
        if (v.mark >= len) { if (!loop || v.releasing) return i; v.now -= len; if (v.now >= len) v.now = 0; v.mark = 0; }
        if (Math.abs(v.head - v.now) > s.rate * .0015) this.join(v, v.now, quick, hop);
        v.mark = this.nextMark(v, v.now + 1, back);
      } else if (v.wait <= 0 && Math.abs(v.head - v.now) > slack) this.join(v, this.match(v, base, dir, len, pitch * soft), soft, hop);
      else if (v.mix >= 1 && v.head >= v.mark - pitch * Math.min(soft, (v.mark - v.now) / pace * .4) && v.mark - v.now > pace * quick * 2) { // about to run into an attack that is not due yet: go round once more before it
        const fade = Math.max(quick, Math.min(soft, (v.mark - v.head) / pitch)); this.join(v, Math.max(0, Math.min(v.now, v.mark - pitch * fade * 2.5)), fade, hop);
      }
      const at = base + dir * v.head; let x = this.read(s, at, 0), y = two ? this.read(s, at, 1) : x;
      if (v.mix < 1) {
        const old = base + dir * v.old, g = v.mix * v.mix * (3 - 2 * v.mix), k = 1 - g, z = this.read(s, old, 0);
        x = x * g + z * k; y = two ? y * g + this.read(s, old, 1) * k : x; v.old += q ? pitch * q[i] : pitch; v.mix += v.mixUp;
      }
      const rest = (len - v.now) / pace, ease = !loop && rest < this.edge ? rest / this.edge : 1;
      l[i] = x * ease; r[i] = y * ease; v.head += q ? pitch * q[i] : pitch; v.now += pace; v.wait--;
    }
    return n;
  }
  join(v, to, fade, hop) { v.old = v.head; v.head = to; v.mix = 0; v.mixUp = 1 / fade; v.wait = Math.max(hop, fade); }
  /* Looks around the play head for the place that carries on best from where the reader is now */
  match(v, base, dir, len, span) {
    const { data, channels } = v.sample, reach = v.sample.rate * .011, gap = Math.max(1, Math.floor(span * 1.2 / POINTS)), high = Math.max(0, Math.min(len - 1, v.now + reach, v.mark - span * 1.5)), low = Math.min(high, Math.max(0, v.now - reach)), { want } = this;
    for (let k = 0; k < POINTS; k++) want[k] = this.read(v.sample, base + dir * (v.head + k * gap), 0) + (channels === 2 ? this.read(v.sample, base + dir * (v.head + k * gap), 1) : 0);
    const score = u => {
      let ab = 0, bb = 1e3, at = Math.floor(base + dir * u) * channels; const step = dir * gap * channels;
      if (at < 0 || at + step * POINTS < 0 || at + step * POINTS >= data.length) return -Infinity;
      for (let k = 0; k < POINTS; k++, at += step) { const b = channels === 2 ? data[at] + data[at + 1] : data[at]; ab += want[k] * b; bb += b * b; }
      return ab / Math.sqrt(bb);
    };
    // First roughly, liking places near the play head a little better, then to a fraction of a sample, so that the pitch stays true
    let best = -1, top = -Infinity; const from = Math.ceil(low), coarse = Math.max(3, Math.round(v.sample.rate / 11000));
    for (let u = from; u <= high; u += coarse) { const q = score(u) * (1 - .08 * Math.abs(u - v.now) / reach); if (q > top) { top = q; best = u; } }
    if (best < 0) return Math.max(0, Math.min(v.now, high));
    const middle = best; top = -Infinity; for (let d = -coarse; d <= coarse; d++) if (middle + d >= 0) { const q = score(middle + d); if (q > top) { top = q; best = middle + d; } }
    const a = score(best - 1), c = score(best + 1), bend = a - 2 * top + c, part = bend < 0 && Number.isFinite(bend) ? .5 * (a - c) / bend : 0;
    return Math.max(0, best + Math.max(-.5, Math.min(.5, part)) );
  }

  grains(v, p, n, ratio) {
    const { l, r, sr } = this, q = this.quick[v.pad].pitch, s = v.sample, two = s.channels === 2, back = p.back > .5, len = v.to - v.from, pitch = s.rate / sr * ratio;
    const overlap = overlapOf(p.dense), time = grainTime(p.size) * sr, level = Math.pow(Math.max(1, overlap * .5), -.7) * 1.15, travel = travelOf(p.travel) * s.rate / sr * (back ? -1 : 1);
    l.fill(0, 0, n); r.fill(0, 0, n);
    for (let i = 0; i < n;) {
      if (v.next <= 0) {
        v.next += Math.max(16, time / overlap * (1 + this.rnd() * p.scatter * .6));
        let k = 0; while (k < GRAINS_EACH && v.gOn[k]) k++;
        if (k < GRAINS_EACH) {
          const lucky = Math.abs(this.rnd()) < p.sparkle * .8, oct = lucky ? this.rnd() > -.4 ? 2 : .5 : 1, step = pitch * oct;
          const long = Math.min(time, len / step), span = long * step; // never longer than the part itself
          let at = p.place * (len - 1) + v.moved + this.rnd() * (p.scatter * p.scatter * len * .5 + s.rate * .003); // never quite the same place twice, or the pieces would cancel or pile up
          at -= Math.floor(at / len) * len; at = Math.min(at, len - span);
          const pan = Math.PI / 4 * (1 + this.rnd() * p.width);
          v.gOn[k] = 1; v.gAt[k] = v.from + at + (back ? span : 0); v.gOct[k] = oct; v.gPos[k] = 0; v.gInc[k] = 1024 / long; v.gL[k] = Math.cos(pan) * 1.41421 * level; v.gR[k] = Math.sin(pan) * 1.41421 * level;
        }
      }
      const run = Math.min(n - i, Math.max(1, Math.ceil(v.next))), to = i + run;
      for (let k = 0; k < GRAINS_EACH; k++) {
        if (!v.gOn[k]) continue;
        const step = pitch * v.gOct[k] * (back ? -1 : 1), inc = v.gInc[k], a = v.gL[k], b = v.gR[k]; let at = v.gAt[k], pos = v.gPos[k];
        for (let j = i; j < to; j++) {
          if (pos >= 1024) { v.gOn[k] = 0; break; }
          const w = pos | 0, g = HANN[w] + (HANN[w + 1] - HANN[w]) * (pos - w), x = this.read(s, at, 0) * g; l[j] += x * a; r[j] += (two ? this.read(s, at, 1) * g : x) * b; at += q ? step * q[j] : step; pos += inc;
        }
        v.gAt[k] = at; v.gPos[k] = pos;
      }
      v.next -= run; v.moved += travel * run; if (v.moved >= len) v.moved -= len; else if (v.moved < 0) v.moved += len; i = to;
    }
    return n;
  }

  render(left, n, right) {
    left.fill(0); right.fill(0);
    this.bendS += (this.bend - this.bendS) * (1 - Math.exp(-n / (this.sr * .008)));
    for (let k = 0; k < VOICES; k++) for (let from = 0; from < n && this.voices[k].pad >= 0; from += BLOCK) this.voice(this.voices[k], left, right, from, Math.min(BLOCK, n - from));
    if (this.tailL !== 0 || this.tailR !== 0) for (let i = 0; i < n; i++) { left[i] += this.tailL; right[i] += this.tailR; this.tailL *= this.tailFall; this.tailR *= this.tailFall; if (Math.abs(this.tailL) + Math.abs(this.tailR) < 1e-6) { this.tailL = this.tailR = 0; break; } }
  }
  voice(v, left, right, from, n) {
    const p = this.pads[v.pad], sr = this.sr, two = v.sample.channels === 2 || v.way === GRAINS;
    const ratio = Math.pow(2, (Math.round(p.tune * 24) + v.pitch + p.fine * .5 + this.bendS * 2) / 12), made = (v.way === GRAINS ? this.grains(v, p, n, ratio) : v.way === STRETCH ? this.stretch(v, p, n, ratio) : this.tape(v, p, n, ratio));
    const byTone = this.quick[v.pad].tone, open = p.tone > .985 && !byTone, g0 = Math.tan(Math.PI * Math.min(180 * Math.pow(2, 6.8 * p.tone), sr * .45) / sr); let g = g0, d = 1 / (1 + g * (g + 1.2));
    const falls = p.decay <= .985, slow = sr * (.01 + 2.5 * p.decay * p.decay * p.decay), fall = falls ? Math.exp(-1 / slow) : 1; let decay = falls ? Math.exp(-v.t / slow) : 1;
    const up = 1 / (sr * attackTime(p.atk)), down = Math.exp(-1 / (sr * (v.choked ? .004 : Math.max(v.way === GRAINS ? .03 : 0, releaseTime(p.rel)))));
    const { l: L, r: R } = this;
    for (let i = 0; i < made; i++) {
      if (v.releasing) { v.env *= down; if (v.env < 1e-4) { this.silence(v); return; } } else if (v.env < 1) v.env = Math.min(1, v.env + up);
      const amp = v.env * decay * v.gain; let l = L[i], r = R[i];
      if (!open) {
        if (byTone) { g = Math.min(6.3, g0 * byTone[from + i]); d = 1 / (1 + g * (g + 1.2)); }
        let h = (l - (g + 1.2) * v.a1 - v.b1) * d, b = g * h + v.a1; v.a1 = g * h + b; l = g * b + v.b1; v.b1 = g * b + l;
        if (two) { h = (r - (g + 1.2) * v.a2 - v.b2) * d; b = g * h + v.a2; v.a2 = g * h + b; r = g * b + v.b2; v.b2 = g * b + r; } else r = l;
      }
      v.lastL = l * amp; v.lastR = r * amp; left[from + i] += v.lastL; right[from + i] += v.lastR; v.t++; decay *= fall;
      if (decay < 1e-4) { this.silence(v); return; }
    }
    if (made < n) this.silence(v);
  }
}

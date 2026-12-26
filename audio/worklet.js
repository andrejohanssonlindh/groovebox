/* The single AudioWorklet. It runs the engine and, once a second, reports how busy it has been. */
import { Engine } from './engine.js';

// Chrome has no precise clock in here. Whole milliseconds, averaged over hundreds of blocks, give a fair load figure.
const now = globalThis.performance?.now ? () => performance.now() : () => Date.now();

registerProcessor('groovebox', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = new Engine(sampleRate);
    this.engine.onevent = event => this.port.postMessage(event);
    this.report = { t: 'load', load: 0, lostMs: 0 };
    this.meters = { t: 'levels', rev: 0, peaks: this.engine.tracks.map(() => 0) }; this.sinceMeters = 0;
    this.busy = 0; this.frames = 0; this.origin = now() - currentTime * 1000; this.lag = Infinity; this.lastLag = null;
    this.port.onmessage = e => this.engine.message(e.data);
  }

  /* Passes the microphone on in short blocks. The page keeps what it needs. */
  listen(input) {
    const n = input[0].length; this.heard ||= new Float32Array(2048); this.heardAt ||= 0;
    for (let i = 0; i < n; i++) this.heard[this.heardAt + i] = input[1] ? (input[0][i] + input[1][i]) * .5 : input[0][i];
    if ((this.heardAt += n) >= 2048) { this.port.postMessage({ t: 'heard', block: this.heard }, [this.heard.buffer]); this.heard = null; this.heardAt = 0; }
  }

  process(inputs, outputs) {
    const [left, right] = outputs[0], start = now();
    // How far the audio clock has fallen behind real time. It only jumps when sound was lost.
    this.lag = Math.min(this.lag, start - this.origin - currentTime * 1000);
    this.engine.time = currentTime; this.engine.render(left, right, left.length);
    const { midi } = this.engine; if (midi.count) { this.port.postMessage({ t: 'midi', at: midi.at.slice(0, midi.count), bytes: midi.bytes.slice(0, midi.count * 3), ports: midi.port.slice(0, midi.count), hand: midi.hand.slice(0, midi.count) }); midi.count = 0; }
    if (inputs[0]?.length) this.listen(inputs[0]); // the microphone is connected
    if (this.engine.recorder.reading) { const slice = this.engine.recorder.next(); this.port.postMessage({ t: 'slice', slice, last: !this.engine.recorder.reading }, [slice.buffer]); }
    this.busy += now() - start; this.frames += left.length;
    if ((this.sinceMeters += left.length) >= sampleRate / 20) {
      this.sinceMeters = 0; let any = false; const { tracks, rev } = this.engine;
      if (this.meters.rev !== rev) this.meters = { t: 'levels', rev, peaks: tracks.map(() => 0) };
      tracks.forEach((t, i) => { if (t.peak > .001 || this.meters.peaks[i] > 0) any = true; this.meters.peaks[i] = t.peak > .001 ? t.peak : 0; t.peak = 0; });
      this.meters.waves = null; if (tracks.some(t => t.waves.length)) { any = true; this.meters.waves = tracks.map(t => Object.fromEntries(t.waves.map(l => [l.to, l.value]))); } // where the LFOs have their knobs
      const { waves } = this.engine.box; this.meters.mixWaves = waves.length ? Object.fromEntries(waves.map(l => [l.to, l.value])) : null; if (waves.length) any = true;
      if (any) this.port.postMessage(this.meters);
    }
    if (this.frames >= sampleRate) {
      this.report.load = this.busy / (this.frames / sampleRate * 1000);
      this.report.lostMs = this.lastLag === null ? 0 : Math.max(0, this.lag - this.lastLag);
      this.port.postMessage(this.report);
      this.lastLag = this.lag; this.lag = Infinity; this.busy = 0; this.frames = 0;
    }
    return true;
  }
});

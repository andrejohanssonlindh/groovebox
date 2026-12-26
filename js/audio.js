/* The only file that talks to the audio engine. Everything else uses these functions. */
const LATENCY = { fast: 'interactive', safe: .06 };

let shift = null; // from the engine's clock to the page's, in milliseconds
let ctx = null, node = null, analyser = null, reportedLoss = 0;
let stateListener = () => {}, loadListener = () => {}, startListener = () => {}, eventListener = () => {};

export const audio = {
  setting: 'fast',
  /* The clock can start before the engine is in place, and a tap would then be lost */
  get running() { return ctx?.state === 'running' && !!node; },
  get started() { return !!ctx; },
  get sampleRate() { return ctx?.sampleRate; },
  /* Seconds from the engine to the speaker, as the browser reports it */
  get delay() { return ctx ? (ctx.baseLatency || 0) + (ctx.outputLatency || 0) : 0; },
  /* When something the engine makes is heard, on the page's clock, and the other way round. The reading is smoothed, as it trembles a little. */
  toPage(seconds) {
    const t = ctx.getOutputTimestamp?.(), fine = t?.contextTime > 0 && t.performanceTime > 0, now = fine ? t.performanceTime - t.contextTime * 1000 : performance.now() - (ctx.currentTime - this.delay) * 1000;
    shift = shift === null || Math.abs(now - shift) > 40 ? now : shift + (now - shift) * .02; return seconds * 1000 + shift;
  },
  fromPage(ms) { return (ms - this.toPage(0)) / 1000; },
  get countsGaps() { return !!ctx?.playbackStats; },
  /* Gaps in the sound since switch-on. Older Chrome has no counter, so lost time is used instead. */
  get gaps() { return ctx?.playbackStats ? ctx.playbackStats.underrunEvents : reportedLoss; },

  onstate(fn) { stateListener = fn; },
  onload(fn) { loadListener = fn; },
  /* A new engine has just been made and needs to be told everything */
  onstart(fn) { startListener = fn; },
  onevent(fn) { eventListener = fn; },

  /* Must be called from a real tap */
  async start(setting = this.setting) {
    if (ctx) return ctx.resume(); shift = null;
    this.setting = setting; reportedLoss = 0;
    const mine = ctx = new AudioContext({ latencyHint: LATENCY[setting] });
    mine.onstatechange = () => { if (ctx === mine) stateListener(); };
    const resumed = mine.resume();
    try {
      await mine.audioWorklet.addModule('audio/worklet.js');
      if (ctx !== mine) return;
      node = new AudioWorkletNode(mine, 'groovebox', { numberOfInputs: 1, outputChannelCount: [2] });
      node.port.onmessage = ({ data }) => {
        if (data.t !== 'load') return eventListener(data);
        if (data.lostMs > 8) reportedLoss++;
        loadListener(data.load);
      };
      analyser = mine.createAnalyser(); analyser.fftSize = 1024;
      node.connect(analyser); node.connect(mine.destination);
      startListener();
      await resumed;
    } catch (err) { if (ctx === mine) { ctx = node = analyser = null; } mine.close(); throw err; }
    stateListener();
  },

  /* The buffer size is fixed when audio starts, so changing it means starting again. Only the stress test does this. */
  async restart(setting) {
    const old = ctx; ctx = node = analyser = null;
    if (old) old.close();
    await this.start(setting);
  },

  wake() { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); },
  send(message, transfer = []) { node?.port.postMessage(message, transfer); },
  decode(bytes) { return ctx.decodeAudioData(bytes); },
  /* Connects the microphone to the engine, which passes on what it hears as 'heard' events. Returns a function that closes it. */
  async openMicrophone() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const mine = ctx, source = mine.createMediaStreamSource(stream); source.connect(node); this.wake();
    return () => { source.disconnect(); stream.getTracks().forEach(t => t.stop()); };
  },
  scope(target) { if (analyser) analyser.getFloatTimeDomainData(target); else target.fill(0); return target; }
};

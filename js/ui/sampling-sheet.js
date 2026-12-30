/* Ways to fill a pad: the microphone, a file, or what the box itself just played. */
import { audio } from '../audio.js';
import * as box from '../box.js';
import { findSound, makeSample } from '../sampling.js';
import { cutter } from './cut-sheet.js';
import { buzz, h, pressed } from './dom.js';

const MOST = 30; // seconds of microphone
let quiet = true; // remembered while the app is open
const done = () => document.dispatchEvent(new Event('close-sheet'));
const join = blocks => { const x = new Float32Array(blocks.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of blocks) { x.set(b, at); at += b.length; } return x; };

export function makeSampling(i, pad, openSheet) {
  const say = h('p', { role: 'status' }), level = h('i'), meter = h('div', { class: 'meter', 'aria-hidden': 'true' }, level);
  const record = h('button', { type: 'button', class: 'main' }, 'Use the microphone');
  const hushing = h('button', { type: 'button', class: 'flip', onclick: () => { quiet = !quiet; pressed(hushing, quiet); if (state === 'ready' || state === 'recording') box.hush(quiet); } }, 'Silence the music while the microphone is on'); pressed(hushing, quiet);
  let state = 'closed', close = () => {}, stopListening = () => {}, blocks = [], frames = 0, pressedAt = 0, gone = false;

  function heard(block) {
    let peak = 0; for (const x of block) peak = Math.max(peak, Math.abs(x)); level.style.transform = `scaleX(${Math.min(1, Math.sqrt(peak))})`;
    blocks.push(block); frames += block.length;
    if (state !== 'recording') { while (blocks.length > 3) frames -= blocks.shift().length; return; } // a moment from before the press, so the attack is never lost
    say.textContent = `Recording, ${(frames / audio.sampleRate).toFixed(1)} s`;
    if (frames > MOST * audio.sampleRate) finish();
  }
  async function open() {
    state = 'opening'; say.textContent = 'Waiting for the microphone';
    try { const end = await audio.openMicrophone(); if (gone) return end(); close = end; stopListening = box.listen(heard); }
    catch (e) { state = 'closed'; say.textContent = e.name === 'NotAllowedError' ? 'The microphone is not allowed. You can change that in the site settings in Chrome.' : 'No microphone could be opened.'; return; }
    state = 'ready'; box.hush(quiet); record.textContent = 'Hold to record'; say.textContent = 'Ready. Hold the button, or tap it to start and tap again to stop.';
  }
  function start() { state = 'recording'; buzz(10); record.classList.add('live'); record.textContent = 'Recording'; }
  function finish() {
    state = 'ready'; record.classList.remove('live'); record.textContent = 'Hold to record';
    const x = join(blocks), rate = audio.sampleRate, found = findSound(x, rate); blocks = []; frames = 0;
    if (!found) { say.textContent = 'That was silent. Try again, closer to the sound.'; return; }
    put('Room', makeSample([x.subarray(...found)], rate));
  }
  function put(name, sample) {
    const used = new Set(box.track(i).samples.filter(Boolean).map(s => s.name)); let k = 1, full = name; while (used.has(full)) full = `${name} ${++k}`;
    box.putSample(i, pad, full, sample); done(); box.say(full, `On pad ${pad + 1}`); if (!box.live.recording) { box.noteOn(i, pad); setTimeout(() => box.noteOff(i, pad), 400); }
  }
  record.onpointerdown = e => { if (state === 'ready') { record.setPointerCapture(e.pointerId); pressedAt = e.timeStamp; start(); } else if (state === 'recording') { pressedAt = 0; finish(); } };
  record.onpointerup = record.onpointercancel = e => { if (state === 'recording' && pressedAt && e.timeStamp - pressedAt > 350) finish(); };
  record.onclick = e => { if (state === 'closed') open(); else if (e.detail === 0) { if (state === 'ready') { pressedAt = 0; start(); } else if (state === 'recording') finish(); } }; // detail 0 is a keyboard press

  const file = h('input', { type: 'file', accept: 'audio/*', hidden: true, 'aria-label': 'Sound file' });
  file.onchange = async () => {
    const f = file.files[0]; file.value = ''; if (!f) return; say.textContent = 'Reading the file';
    try { const b = await audio.decode(await f.arrayBuffer()); put(f.name.replace(/\.\w+$/, '').slice(0, 14).trim() || 'File', makeSample(Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, c) => b.getChannelData(c)), b.sampleRate)); if (b.duration > 60) box.say('Only the first minute was kept'); }
    catch { say.textContent = 'That file could not be read as sound.'; }
  };
  const resample = bars => async () => {
    say.textContent = 'Taking it from the box'; const got = await box.captureMix(bars); if (!got) { say.textContent = 'Nothing to take yet. Play something first.'; return; }
    const data = new Int16Array(got.slices.reduce((n, s) => n + s.length, 0)); let at = 0; for (const s of got.slices) { data.set(s, at); at += s.length; }
    put(`${bars} bar${bars > 1 ? 's' : ''}`, { rate: got.rate, channels: 2, data: data.slice(0, 60 * got.rate * 2) });
  };
  const el = h('div', { class: 'tools' }, h('h2', {}, `Pad ${pad + 1}`), record, meter, say, hushing, h('div', { class: 'toolgrid four' },
    h('button', { type: 'button', onclick: () => file.click() }, 'Sound file'), ...[1, 2, 4].map(n => h('button', { type: 'button', onclick: resample(n) }, `Last ${n > 1 ? `${n} bars` : 'bar'}`))), h('button', { type: 'button', onclick: () => openSheet(cutter({ i, pad })) }, 'Cut from the last 4 minutes'), file);
  say.textContent = 'Record the room, open a file, or take what the box just played.';
  return { el, close() { gone = true; box.hush(false); stopListening(); close(); } };
}

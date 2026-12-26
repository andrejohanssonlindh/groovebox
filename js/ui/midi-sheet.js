/* Other gear over MIDI: whether it is used, who sets the tempo, what keys play, and which tracks are sent where */
import * as box from '../box.js';
import { fullName, TRACKS, targetOf } from '../controls.js';
import { midi, setMidi, startMidi, stopMidi, untie } from '../midi.js';
import { choices, h, pressed } from './dom.js';

const STATES = { off: 'Plug your gear into the phone with a USB cable, then turn this on. The phone asks once if Härd may use it.', asking: 'The phone is asking if Härd may use MIDI. Choose Allow.', denied: 'The phone said no. In Chrome, open the settings for this site, allow MIDI devices, and try again.', missing: 'This browser has no MIDI. Chrome on Android does.' };
const SYNCS = { own: 'Härd and your gear each keep their own tempo.', lead: 'Härd sets the tempo. Play and stop here start and stop your gear. Your gear must be set to receive clock.', follow: 'Your gear sets the tempo. Play and stop there start and stop Härd. Your gear must be set to send clock.' };
const KEYS = { screen: 'Keys and pads play the track you opened last.', channel: 'Channel 1 plays the first track, channel 2 the second, and so on.' };

export function midiSheet() {
  const on = h('button', { type: 'button', class: 'flip', onclick: () => midi.state === 'on' ? stopMidi() : startMidi() }, 'Use MIDI'), status = h('p', { class: 'about', role: 'status' }), heard = h('p', { class: 'about' }), rest = h('div', { class: 'tools' });
  const syncs = choices('Who sets the tempo', [['own', 'Each its own'], ['lead', 'Härd'], ['follow', 'Your gear']], v => setMidi({ sync: v })), aboutSync = h('p', { class: 'about' });
  const keys = choices('What keys play', [['screen', 'Open track'], ['channel', 'By channel']], v => setMidi({ keys: v })), aboutKeys = h('p', { class: 'about' });
  const list = h('div', { class: 'sends' }), knobs = h('div', { class: 'chips' }), noKnobs = h('p', { class: 'about' }, 'To move something with a knob on your gear, hold it on the screen and choose “Move it with a knob on your gear”.'), knobPart = h('div', { class: 'moved' }, knobs);
  let drawn = '', tied = '';
  /* One track: where it goes, how its drums or pads are sent, and if it is heard from here too */
  function row(i) {
    const t = box.track(i), get = () => ({ channel: 0, way: 'standard', here: true, ...box.track(i).midi }), set = v => { box.setRoute(i, { ...get(), ...v }); show(); }, rows = TRACKS[t.type].rows > 0;
    const pick = (label, options, value, choose) => { const s = h('select', { 'aria-label': `${box.titleOf(i)}, ${label}`, onchange: () => choose(s.value) }, options.map(([v, text]) => h('option', { value: v }, text))); s.value = String(value); return s; };
    const m = get(), here = h('button', { type: 'button', class: 'flip', 'aria-label': `${box.titleOf(i)}, heard here too`, onclick: () => set({ here: !get().here }) }, 'Here too'); pressed(here, m.here); here.hidden = !m.channel;
    const channel = pick('sent to', [[0, 'Not sent'], ...Array.from({ length: 16 }, (_, n) => [n + 1, `Channel ${n + 1}`])], m.channel, v => set({ channel: +v }));
    const way = rows && m.channel ? pick('sounds as', [['standard', t.type === 'drums' ? 'Usual drum notes' : 'Pads from note 36'], ['row', 'K.O. II pads'], ['each', 'Elektron tracks']].filter(([v]) => t.type === 'drums' || v !== 'row'), m.way, v => set({ way: v })) : null;
    const names = [...new Set([...midi.outputs.map(o => o.name), ...(m.to ? [m.to] : [])])], to = m.channel && (names.length > 1 || m.to) ? pick('device', [['', 'All gear'], ...names.map(n => [n, n])], m.to || '', v => set({ to: v || undefined })) : null;
    return h('div', { class: `send hue${t.colour}` }, h('b', {}, box.titleOf(i)), channel, here, way, to, rows && m.channel && m.way === 'each' ? h('p', { class: 'about' }, `Each sound has a channel: ${m.channel} to ${Math.min(16, m.channel + TRACKS[t.type].rows - 1)}.`) : null);
  }
  function show(what) {
    heard.textContent = midi.heard ? `Last heard: ${midi.heard}.` : 'Play something on your gear, and it shows here.'; if (what === 'heard') return;
    const { state, inputs, outputs } = midi, names = [...new Set([...inputs, ...outputs].map(x => x.name))]; pressed(on, state === 'on'); rest.hidden = state !== 'on';
    status.textContent = STATES[state] || (names.length ? `Connected: ${names.join(', ')}.` : 'Nothing is connected yet. Plug your gear in with a USB cable, and it shows here.');
    syncs.show(midi.sync); aboutSync.textContent = SYNCS[midi.sync] + (midi.sync === 'follow' ? box.live.tempo ? ` Now at ${box.live.tempo.toFixed(1)} bpm.` : ' No clock is coming in yet.' : ''); keys.show(midi.keys); aboutKeys.textContent = KEYS[midi.keys];
    const { tracks } = box.project(), key = JSON.stringify([tracks.map(t => [t.id, t.type, t.midi]), names]); if (key !== drawn) { drawn = key; list.replaceChildren(...tracks.length ? tracks.map((_, i) => row(i)) : [h('p', { class: 'about' }, 'Add a track first.')]); }
    const now = JSON.stringify(midi.knobs); if (now !== tied) { tied = now; knobPart.hidden = !midi.knobs.length; knobs.replaceChildren(...midi.knobs.map(k => { const label = `${k.cc}: ${k.type === 'box' ? '' : `${TRACKS[k.type].name}, `}${fullName(targetOf(k.type, k.name)).toLowerCase()}`; return h('div', {}, h('button', { type: 'button', disabled: true }, label), h('button', { type: 'button', class: 'drop', 'aria-label': `Untie knob ${label}`, onclick: () => untie(k.type, k.name) }, '×')); })); }
  }
  rest.append(heard, h('h2', {}, 'Who sets the tempo'), syncs, aboutSync, h('h2', {}, 'Your gear plays'), keys, aboutKeys, h('h2', {}, 'Tracks that play your gear'), list, h('h2', {}, 'Knobs'), noKnobs, knobPart);
  show(); return { el: h('div', { class: 'tools' }, h('h2', {}, 'MIDI'), on, status, rest), show };
}

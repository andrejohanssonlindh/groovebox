/* A page with nothing but keys, chords and an arp, for playing other gear. Nothing on it is heard from the phone or changes the jam. */
import * as box from '../box.js';
import { noteName } from '../controls.js';
import { ARP_NAMES, ARP_TIMES, chordName, CHORDS, KEYS, SCALES } from '../harmony.js';
import { midi, setMidi, startMidi } from '../midi.js';
import { deviceNow, isReady, lately, lift, liftAll, notesOf, onSide, press, setLatch, setSide, side, sounding } from '../side.js';
import { choices, h, pressed } from './dom.js';
import { allowed, keyRows, keySheet, keySignature } from './key.js';
import { makeKeyboard } from './keyboard.js';
import { makeSlider } from './slider.js';

const wide = matchMedia('(orientation: landscape) and (max-height: 500px)');
const option = (v, text) => h('option', { value: v }, text);

export function makeSide(openSheet) {
  const b = (label, onclick, more = {}) => h('button', { type: 'button', onclick, ...more }, label), part = (title, ...items) => h('section', {}, h('h3', {}, title), items);
  const status = h('p', { class: 'about', role: 'status' }), use = b('Use MIDI', () => startMidi(), { class: 'strong' }), guide = b('How to connect a Syntakt', () => openSheet(guideSheet()));
  const channel = h('select', { 'aria-label': 'Channel', onchange: () => setSide({ channel: +channel.value }) }, Array.from({ length: 16 }, (_, n) => option(n + 1, `Channel ${n + 1}`))), device = h('select', { 'aria-label': 'Device', onchange: () => setSide({ to: device.value }) });
  const spread = choices('Notes of a chord go to', [['one', 'One channel'], ['each', 'A channel each']], v => setSide({ spread: v === 'each' })), aboutSpread = h('p', { class: 'about' });
  const chord = choices('One finger plays', Object.entries(CHORDS).map(([id, c]) => [id, c.name]), v => { liftAll(); setSide({ chord: v }); });
  const arpTo = values => setSide({ arp: { ...side.arp, ...values } });
  const ways = h('div', { class: 'toolgrid' }, [['off', 'Off'], ...Object.entries(ARP_NAMES)].map(([id, name]) => b(name, () => { arpTo(id === 'off' ? { on: false } : { on: true, way: id }); box.say('Arp', name); }, { data: { id } })));
  const speeds = h('div', { class: 'toolgrid four' }, ARP_TIMES.map((name, n) => b(name, () => { arpTo({ speed: n }); box.say('A note every', name); }))), octaves = choices('Octaves', [1, 2, 3, 4].map(n => [n, String(n)]), v => arpTo({ octaves: +v }));
  const long = makeSlider({ label: 'Note length', read: v => `${Math.round(v * 100)}%`, get: () => side.gate, set: v => setSide({ gate: Math.max(.05, v) }), reset: () => .5, say: box.say }), hard = makeSlider({ label: 'How hard', read: v => String(Math.round(1 + v * 126)), get: () => (side.hard - 1) / 126, set: v => setSide({ hard: Math.round(1 + v * 126) }), reset: () => 95 / 126, say: box.say });
  const syncs = choices('Who sets the tempo', [['own', 'Each its own'], ['lead', 'Härd'], ['follow', 'Your gear']], v => setMidi({ sync: v }));
  const arpMore = [part('A note every', speeds), part('Octaves', octaves), long];
  const list = h('div', { class: 'knoblist' }, h('section', {}, status, use, guide), part('Play on', h('div', { class: 'send where' }, channel, device)), part('One finger plays', chord), part('Arp', ways), arpMore, hard, part('Notes of a chord go to', spread, aboutSpread), part('Who sets the tempo', syncs));

  const out = h('p', { class: 'out', 'aria-label': 'Notes going out' }), hold = b('Hold', () => { setLatch(!side.latch); box.say('Hold', side.latch ? 'Keys keep sounding' : 'Off'); }), key = b('', () => openSheet(keySheet()), { class: 'keyname' }), holder = h('div', { class: 'holder' });
  const shift = d => { side.octave = Math.max(1, Math.min(6, side.octave + d)); setSide({}); build(); box.say('Octave', String(side.octave)); };
  const keys = h('div', { class: 'keys' }, h('div', { class: 'row' }, b('−', () => shift(-1), { 'aria-label': 'Octave down' }), b('+', () => shift(1), { 'aria-label': 'Octave up' }), hold, key), holder); let board = null, signature = '';
  const label = n => !box.project().lock ? n % 12 ? '' : noteName(n) : chordName(notesOf(n)) || noteName(n), signed = () => `${keySignature()} ${wide.matches}`;
  function build() {
    liftAll(); signature = signed(); const { lock, key: tonic } = box.project(), c = (side.octave + 1) * 12 + (lock ? tonic > 6 ? tonic - 12 : tonic : 0), two = keyRows() !== 'one'; keys.classList.toggle('two', two);
    board = makeKeyboard(two ? [[c + 12, c + 24], [c, c + 12]] : [[c, c + 12]], { press, lift, only: lock ? allowed : null, label }); holder.replaceChildren(board);
  }
  function showOut() { out.textContent = lately.length ? `Out: ${lately.map(noteName).join(' ')}` : 'Notes that go out show here'; }
  function show() {
    if (signature !== signed()) build(); board.name(label); board.light(sounding()); pressed(hold, side.latch); const p = box.project(); key.textContent = `${KEYS[p.key]} ${SCALES[p.scale].name.replace(/, .*/, '').toLowerCase()}`;
    const names = [...new Set([...midi.outputs.map(o => o.name), ...(side.to ? [side.to] : [])])], given = JSON.stringify(names); if (device.dataset.names !== given) { device.dataset.names = given; device.replaceChildren(option('', 'All gear'), ...names.map(n => option(n, n))); }
    device.value = deviceNow(); device.hidden = names.length < 2 && !side.to; channel.value = side.channel; use.hidden = midi.state === 'on'; const last = Math.min(16, side.channel + 3);
    status.textContent = isReady() ? `These keys play ${deviceNow() || midi.outputs.map(o => o.name).join(' and ')}. The phone itself stays silent.` : midi.state === 'on' ? 'Nothing is connected yet. Plug your gear in with a USB cable.' : midi.state === 'missing' ? 'This browser has no MIDI. Chrome on Android does.' : midi.state === 'denied' ? 'The phone said no. In Chrome, open the settings for this site, allow MIDI devices, and try again.' : 'These keys play other gear, not the phone. Turn MIDI on first.';
    chord.show(side.chord); spread.show(side.spread ? 'each' : 'one'); aboutSpread.textContent = side.spread ? `Up to four notes at once, on channels ${side.channel} to ${last}. On a Syntakt that is tracks ${side.channel} to ${last}; give them the same sound.` : 'A Syntakt track plays one note at a time, so of a whole chord you hear only one. The arp plays them one by one.';
    [...ways.children].forEach(x => pressed(x, x.dataset.id === (side.arp.on ? side.arp.way : 'off'))); [...speeds.children].forEach((x, n) => pressed(x, n === side.arp.speed)); octaves.show(side.arp.octaves); arpMore.forEach(x => { x.hidden = !side.arp.on; }); long.show(); hard.show(); syncs.show(midi.sync); showOut();
  }
  build();
  return { el: h('div', { class: 'view track side' }, h('div', { class: 'head' }, h('h2', {}, 'Play other gear')), list, h('div', { class: 'surface roomy' }, out, keys)), show() { onSide(what => what === 'out' ? showOut() : show()); show(); }, hide() { liftAll(); onSide(() => {}); }, update(what) { if (what === 'clock') show(); }, take: 'side' };
}

/* Menu names as in Elektron's manual for the Syntakt */
export function guideSheet() {
  const steps = (...list) => h('ol', { class: 'guide' }, list.map(x => h('li', {}, x)));
  return { el: h('div', { class: 'tools' }, h('h2', {}, 'Connect a Syntakt'),
    h('h3', {}, 'Once, on the Syntakt. Open SETTINGS'), steps('SYSTEM > USB CONFIG: choose USB MIDI. With USB AUDIO/MIDI the phone may send its own sound into the Syntakt.', 'MIDI CONFIG > PORT CONFIG: set INPUT FROM and OUTPUT TO to MIDI+USB, and turn RECEIVE NOTES on.', 'MIDI CONFIG > SYNC: turn on CLOCK and TRANSPORT, both RECEIVE and SEND. Then either of the two can set the tempo.', 'MIDI CONFIG > CHANNELS: tracks 1 to 12 are on channels 1 to 12 from the start. Note which channel AUTO CHANNEL has.'),
    h('h3', {}, 'Test 1: does it play?'), steps('Join the two with a USB cable, from the phone to USB on the Syntakt, which needs its own power.', 'Here, tap Use MIDI and allow it.', 'Choose channel 1 and play a key. Track 1 on the Syntakt should sound.'),
    h('h3', {}, 'Test 2: an arp'), steps('Set “One finger plays” to Triad, choose Up under Arp, and turn on Hold.', 'Tap a key. The Syntakt should play the chord note by note until you tap the same key again.'),
    h('h3', {}, 'Test 3: record it on the Syntakt'), steps('Open a new, empty jam here, so that only the Syntakt is heard. Come back to this page and choose “Your gear” under “Who sets the tempo”.', 'Choose the channel that the Syntakt has as AUTO CHANNEL. That plays the track that is chosen there, and it is the one the Syntakt records from.', 'On the Syntakt, choose a track, hold RECORD and press PLAY. It starts to record, and Härd starts with it.', 'Play a chord here with the arp on, for as long as the pattern is. Then press STOP on the Syntakt. The notes are now steps there.', 'If they sit a little beside the steps, FUNC + TRIG opens QUANTIZE.'),
    h('h3', {}, 'Good to know'), h('p', { class: 'about' }, 'The Syntakt counts octaves one higher: C4 here is C5 there. It is the same note.'), h('p', { class: 'about' }, 'Play also starts the jam that is open here. What you set on this page stays the same in every jam.')), show() {} };
}

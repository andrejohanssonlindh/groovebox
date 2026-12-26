/* The LFO of one knob. It is there as soon as it moves the knob at all, and gone when the distance is back at zero.
   Where i is null, the knob belongs to an effect of the whole box. */
import * as box from '../box.js';
import { DEEPEST, DEPTH, lfoHertz, nesting, parentOf, RATE, ratioOf, RATIOS, reachOf, SHAPES, spanOf, SPANS, TIMES } from '../../audio/lfo.js';
import { canFollow, FX_CONTROLS, groupOf, isQuick, MIX_CONTROLS, percent, targetOf, canWave, waveNames } from '../controls.js';
import { choices, h, pressed } from './dom.js';
import { makeSlider } from './slider.js';
import { FIRST } from '../../audio/waves.js';
import { canTie, isTying, midi, tie, tieOf, untie } from '../midi.js';
import { waveName } from '../waves.js';
import { openPicker } from './wave-picker.js';

const LASTS = { 128: '8 bars', 64: '4 bars', 32: '2 bars', 16: '1 bar', 8: '2 beats', 6: '6 steps', 4: '1 beat', 3: '3 steps', 2: '2 steps', 1: '1 step', .5: 'half a step' };
const NEW = { shape: 0, rate: SPANS.indexOf(16) / (SPANS.length - 1), depth: 0, sync: true, again: false }; // one bar
const SMOOTHED = 30; // waves a second that an ordinary knob can follow
const hue = i => i === null ? '' : `hue${box.track(i).colour}`;
const AS_NOTE = RATIOS.indexOf(2) / (RATIOS.length - 1); // twice the note, where following it starts
const inSecond = l => l.key ? 220 * ratioOf(l.rate) : (l.sync ? box.project().bpm / 15 / spanOf(l.rate) : lfoHertz(l.rate)) * (l.times || 1);
function lasts(l) {
  if (l.key) return ratioOf(l.rate) === 1 ? 'As the note' : `${ratioOf(l.rate)}× the note`;
  const f = inSecond(l), steps = spanOf(l.rate) / (l.times || 1); if (l.sync && f < 20) return LASTS[steps] || (steps > 1 ? `${steps} steps` : `${+(1 / steps).toFixed(1)} in a step`);
  return f < .2 ? `${(1 / f).toFixed(0)} s` : f < 20 ? `${f.toFixed(1)} Hz` : f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} kHz`;
}
const times = x => `${x < 9.95 ? +x.toFixed(x < 1 ? 2 : 1) : Math.round(x)}×`;

export function lfoSheet(i, name, openSheet) {
  const type = box.kindAt(i), c = targetOf(type, name), up = parentOf(name); let l = { ...NEW, ...box.lfoOf(i, name) }, others = [];
  const put = (values, merge) => {
    const was = l, on = box.lfoOf(i, name); l = { ...l, ...values }; if (!l.key) delete l.key; if (on && l.depth <= .01) others = box.lfosOn(i, name); // back again if the finger goes on to the right
    if (!box.setLfo(i, name, l.depth > .01 ? l : null, merge, on ? [] : others)) l = was; show();
  };
  const far = makeSlider({ label: 'How far', read: v => v > .01 ? `±${Math.max(1, Math.round(reachOf(v) * 100))}%` : 'Off', get: () => l.depth, set: v => put({ depth: v }, 'depth'), reset: () => 0, say: box.say });
  const fast = makeSlider({ label: 'How fast', read: v => lasts({ ...l, rate: v }), get: () => l.rate, set: v => put({ rate: v }, 'rate'), reset: () => l.key ? AS_NOTE : NEW.rate, say: box.say });
  const shape = choices('Shape', [...SHAPES.map((s, k) => [k, s]), ['own', 'Own']], v => { if (v !== 'own') return put({ shape: +v }); openPicker({ title: 'Shape', now: l.shape, choose: s => put({ shape: s }), openSheet, after: () => openSheet(lfoSheet(i, name, openSheet)) }); }), multiple = choices('Times faster', TIMES.map(n => [n, `×${n}`]), v => { put({ times: +v }); box.say('How fast', lasts(l)); }); multiple.classList.add('eight');
  const flip = (label, key) => { const b = h('button', { type: 'button', class: 'flip', onclick: () => put({ [key]: !l[key] }) }, label); b.show = () => pressed(b, l[key]); return b; };
  // The speed is counted in the beat, in the note that sounds, or freely
  let free = l.key ? NEW.rate : l.rate;
  const follow = canFollow(type) ? flip('Follow the note', 'key') : null; if (follow) follow.onclick = () => { if (!l.key) free = l.rate; put(l.key ? { key: false, rate: free } : { key: true, sync: false, rate: AS_NOTE }); box.say('How fast', lasts(l)); };
  const sync = flip('In time with the beat', 'sync'), again = i === null ? null : flip('Start over at each note', 'again'), title = h('h2'), about = h('p', { class: 'about' }), slow = h('p', { class: 'about' });
  sync.onclick = () => put({ sync: !l.sync, ...(l.key && { key: false, rate: free }) });
  // An LFO on this one, and the way back from there
  const lead = (label, to) => { const b = h('button', { type: 'button', onclick: () => openSheet(lfoSheet(i, to, openSheet)) }, label); b.show = () => pressed(b, box.lfoOf(i, to)); return b; };
  const deeper = nesting(name) < DEEPEST ? [lead('LFO on its speed', name + RATE), lead('LFO on its reach', name + DEPTH)] : [], leads = h('div', { class: 'toolgrid two' }, deeper), back = up && h('button', { type: 'button', class: 'back', onclick: () => openSheet(lfoSheet(i, up, openSheet)) });
  // The same knob can be moved by one on other gear
  let stop = () => {}; const tied = h('button', { type: 'button', onclick: () => { if (isTying()) stop(); else if (tieOf(type, name)) untie(type, name); else stop = tie(type, name); showTie(); } });
  const showTie = () => { const at = tieOf(type, name); tied.hidden = midi.state !== 'on' || !canTie(type, name); tied.textContent = isTying() ? 'Now turn a knob on your gear' : at ? `Moved by knob ${at.cc}, channel ${at.channel + 1}. Tap to untie` : 'Move it with a knob on your gear'; pressed(tied, isTying()); };
  function moves() {
    const by = reachOf(l.depth) * (c.high - c.low), parent = up && box.lfoOf(i, up);
    if (up) { if (!parent) return ''; const n = box.lfoNumber(i, up); return name.endsWith(RATE) ? `LFO ${n} runs between ${times(2 ** (-10 * by))} and ${times(2 ** (10 * by))} its speed.` : `LFO ${n} reaches between ${percent(reachOf(Math.max(0, parent.depth - by)))} and ${percent(reachOf(Math.min(1, parent.depth + by)))}.`; }
    const t = i !== null && box.track(i), at = (!t ? box.project().effects[name] : name.startsWith('fx.') ? box.fxOf(i)[name.slice(3)] : name.startsWith('mix.') ? t[name.slice(4)] : t.patch[name]) ?? 0, end = d => c.read(Math.max(c.low, Math.min(c.high, at + d)));
    return `Moves between ${end(-by)} and ${end(by)}.`;
  }
  function show() {
    showTie(); if (i !== null && box.track(i)?.type !== type) return; const now = box.lfoOf(i, name); if (now) l = { ...NEW, ...now }; else if (l.depth > .01) l = { ...l, depth: 0 }; // undone meanwhile
    far.show(); fast.show(); shape.show(l.shape >= FIRST ? 'own' : l.shape); multiple.show(l.times || 1); multiple.hidden = !!l.key; sync.show(); follow?.show(); again?.show(); deeper.forEach(b => b.show()); leads.hidden = !now || !deeper.length;
    title.textContent = `LFO ${now ? `${box.lfoNumber(i, name)} ` : ''}on ${box.lfoTarget(i, name)}`; if (back) back.textContent = `Back to LFO ${box.lfoNumber(i, up) || ''}`;
    about.textContent = now ? `${moves()} ${l.key ? `Speed: ${lasts(l)}` : `One wave: ${lasts(l)}`}.${l.shape >= FIRST ? ` Shape: ${waveName(l.shape)}.` : ''}` : 'Drag “How far” to the right to start it.';
    slow.hidden = up || isQuick(type, name) || inSecond(l) <= SMOOTHED; slow.textContent = i === null ? 'Too fast for this knob to follow all the way.' : 'Too fast for this knob to follow all the way. Pitch, filter, level and pan can.';
  }
  show();
  return { el: h('div', { class: `tools lfo ${hue(i)}` }, title, about, far, fast, multiple, slow, shape, h('div', { class: 'toolgrid two' }, sync, follow, again), leads, tied, back), show, close: () => stop() };
}

/* Every knob that can have one, the pitch, and the LFOs that are there already */
export function lfoPicker(i, sound, openSheet) {
  const type = box.kindAt(i), group = groupOf(type, sound), button = (k, label) => { const b = h('button', { type: 'button', onclick: () => openSheet(lfoSheet(i, k, openSheet)) }, label); pressed(b, box.lfoOf(i, k)); return b; };
  const knobs = waveNames(type).filter(k => k.startsWith(group)), whole = i === null ? [] : Object.keys(MIX_CONTROLS).filter(k => canWave(type, k)), mine = i === null ? [] : Object.keys(FX_CONTROLS).filter(k => !box.isIdle(i, k) && canWave(type, k)), others = box.lfosAt(i).filter(l => !box.isIdle(i, l.to) && nesting(l.to) < DEEPEST);
  const part = (title, buttons, more = '') => buttons.length ? [title && h('h3', {}, title), h('div', { class: `toolgrid ${more}` }, buttons)] : [];
  return { el: h('div', { class: `tools ${hue(i)}` }, h('h2', {}, 'LFO on what?'), ...part('Another LFO', others.flatMap(l => { const n = box.lfoNumber(i, l.to), on = box.lfoTarget(i, l.to); return [button(l.to + RATE, `Speed of LFO ${n}, ${on}`), button(l.to + DEPTH, `Reach of LFO ${n}, ${on}`)]; }), 'two'),
    ...(others.length ? [h('h3', {}, 'A knob')] : []), ...part('', knobs.map(k => button(k, i === null ? box.lfoTarget(i, k) : targetOf(type, k).label))), ...part('The whole track', whole.map(k => button(k, MIX_CONTROLS[k].label))), ...part('Its own effects', mine.map(k => button(k, box.lfoTarget(i, k))))) };
}

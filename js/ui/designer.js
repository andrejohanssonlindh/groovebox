/* The wave designer: up to six waves put together into a new one, heard while it is made. Nothing in the jam changes until it is saved. */
import { MOST_LAYERS, MOST_TIMES, SIZE, SOURCES, tablesOf, WAYS } from '../../audio/waves.js';
import * as box from '../box.js';
import { blankWave, cleanWave, layer, waveOf } from '../waves.js';
import { choices, h, pressed } from './dom.js';
import { makeKeyboard } from './keyboard.js';
import { makeSlider } from './slider.js';
import { drawLine, drawSource } from './wave-art.js';
import { openPicker } from './wave-picker.js';

const SIGNS = ['+', '−', '×', '~', '∧'], KEPT = 'hard.wave', HISTORY = 60;
const percent = v => `${Math.round(v * 100)}%`, off = v => v < .01 ? 'Off' : percent(v);
/* What is being made stays until something else is opened, also when the phone closes the app */
let draft = null, past = [], at = 0;
const remember = () => { try { localStorage.setItem(KEPT, JSON.stringify(draft)); } catch { /* no room */ } };
const recall = () => { try { return cleanWave(JSON.parse(localStorage.getItem(KEPT))); } catch { return null; } };
const start = () => ({ ...blankWave(), layers: [layer(0, 0, 1), layer(1, 0, .4, 3)] });
const freeName = () => { let n = 1; while (box.waves().some(w => w.name === `Wave ${n}`)) n++; return `Wave ${n}`; };
const any = n => Math.floor(Math.random() * n), some = (chance, most) => Math.random() < chance ? Math.random() * most : 0;
const surprise = () => ({ layers: Array.from({ length: 2 + any(3) }, (_, n) => layer(any(SOURCES.length - 1), n ? any(WAYS.length) : 0, n ? .25 + Math.random() * .6 : 1, n ? 1 + any(any(2) ? 4 : 9) : 1, any(2) ? any(8) / 8 : 0)), fold: some(.4, .7), steps: some(.2, .7), smooth: some(.5, .5) });

/* wave: one to change, or null for a new one; left out, the last one is still there. choose(id) is told when it is saved, and title says what for. */
export function designer(openSheet, { wave, choose = null, title = '', after = null } = {}) {
  if (wave !== undefined || !draft) { draft = wave ? structuredClone(wave) : wave === undefined && recall() || start(); past = []; at = 0; }
  if (draft.id && !waveOf(draft.id)) draft.id = null; if (!draft.name) draft.name = freeName();
  let merge = '', when = 0, frame = 0, holding = false, silent = false, octave = 4, board = null; const down = [];

  const seen = h('canvas', { role: 'img', 'aria-label': 'The wave' }), name = h('input', { type: 'text', maxlength: 16, 'aria-label': 'Name of the wave', autocomplete: 'off', value: draft.name, oninput: () => { draft.name = name.value; remember(); }, onkeydown: e => { if (e.key === 'Enter') name.blur(); } });
  const listen = () => { frame = 0; const tables = tablesOf(draft); silent = !tables.some(x => x); drawLine(seen, x => tables[Math.floor(x * SIZE)], { turns: 2, line: 3, middle: true }); save.disabled = saveNew.disabled = silent; box.tryWave({ tables }); };
  const heard = () => { frame ||= requestAnimationFrame(listen); };
  /* what: changes in a row that go by the same name are undone together */
  const change = (fn, what = '') => { const now = Date.now(); if (!what || what !== merge || now - when > 1500) { past.push(structuredClone(draft)); if (past.length > HISTORY) past.shift(); } merge = what; when = now; fn(draft); at = Math.min(at, draft.layers.length - 1); remember(); show(); heard(); };

  // The waves in it
  const row = h('div', { class: 'layers', role: 'group', 'aria-label': 'Waves in it' });
  const showLayers = () => row.replaceChildren(...draft.layers.map((l, n) => {
    const art = h('canvas', { 'aria-hidden': 'true' }), b = h('button', { type: 'button', 'aria-label': `${n ? `${WAYS[l.op]} ` : ''}${SOURCES[l.src]}`, onclick: () => { at = n; show(); } }, n ? h('b', {}, SIGNS[l.op]) : null, art); pressed(b, n === at); b.art = () => drawSource(art, l); return b;
  }), ...(draft.layers.length < MOST_LAYERS ? [h('button', { type: 'button', class: 'more', 'aria-label': 'Add a wave', onclick: () => change(d => { d.layers.push(layer(0, 0, .5, 2)); at = d.layers.length - 1; }) }, '+')] : []));
  const now = () => draft.layers[at], put = (values, what) => change(d => Object.assign(d.layers[at], values), what && `${what} ${at}`);
  const way = choices('How it is put together', WAYS.map((w, k) => [k, w]), v => put({ op: +v }));
  const sources = h('div', { class: 'sources', role: 'radiogroup', 'aria-label': 'Which wave' }, SOURCES.map((s, src) => { const art = h('canvas', { 'aria-hidden': 'true' }), b = h('button', { type: 'button', role: 'radio', onclick: () => put({ src }) }, art, h('span', {}, s)); b.art = () => drawSource(art, { src }); return b; }));
  const slide = (label, read, get, set, rest) => makeSlider({ label, read, get, set, reset: () => rest, say: box.say });
  const much = slide('How much', percent, () => now().much, v => put({ much: v }, 'much'), .5), shift = slide('Shift', v => v < .005 ? 'None' : `${Math.round(v * 360)}°`, () => now().shift, v => put({ shift: v }, 'shift'), 0);
  let exact = 0; const times = slide('Times', v => `${1 + Math.round(v * (MOST_TIMES - 1))}×`, () => { const t = (now().times - 1) / (MOST_TIMES - 1); return Math.abs(exact - t) <= .5 / (MOST_TIMES - 1) + 1e-9 ? exact : exact = t; }, v => { exact = v; put({ times: 1 + Math.round(v * (MOST_TIMES - 1)) }, 'times'); }, 0);
  const away = h('button', { type: 'button', onclick: () => change(d => { d.layers.splice(at, 1); d.layers[0].op = 0; }) }, 'Take this one out');
  const whole = (label, key) => slide(label, off, () => draft[key], v => change(d => { d[key] = v; }, key), 0), wholes = [whole('Fold', 'fold'), whole('Steps', 'steps'), whole('Smooth', 'smooth')];

  // Keys to hear it with
  const hold = h('button', { type: 'button', onclick: () => { holding = !holding; pressed(hold, holding); if (holding) play(down.at(-1) ?? last); else if (!down.length) box.tryWave({ on: false }); light(); } }, 'Hold'); pressed(hold, false); let last = 48;
  const play = n => { last = n; box.tryWave({ on: true, note: n }); }, light = () => board.light(new Set(down.length ? [down.at(-1)] : holding ? [last] : []));
  const holder = h('div', { class: 'holder' }), build = () => { const low = octave * 12; board = makeKeyboard([[low, low + 9]], { press(n) { down.push(n); play(n); light(); }, lift(n) { const k = down.indexOf(n); if (k >= 0) down.splice(k, 1); if (down.length) play(down.at(-1)); else if (!holding) box.tryWave({ on: false }); light(); } }); holder.replaceChildren(board); };
  const reach = d => { octave = Math.max(2, Math.min(7, octave + d)); down.length = 0; if (!holding) box.tryWave({ on: false }); build(); light(); box.say('Octave', String(octave - 1)); };

  // Keeping it
  const keep = anew => () => {
    const wave = { ...draft, id: anew ? null : draft.id, name: name.value.trim() || freeName() }; if (anew && box.waves().some(w => w.name === wave.name)) wave.name = freeName();
    const id = box.keepWave(wave); if (id === null) return; draft = { ...draft, id, name: wave.name }; name.value = wave.name; remember(); box.say('Saved', wave.name);
    if (choose) { choose(id); if (after) after(); else document.dispatchEvent(new Event('close-sheet')); } else show();
  };
  const save = h('button', { type: 'button', class: 'strong', onclick: () => keep(false)() }), saveNew = h('button', { type: 'button', onclick: keep(true) }, 'Save as new');
  const undo = h('button', { type: 'button', onclick: () => { const was = past.pop(); if (!was) return; const { id } = draft; draft = { ...was, id, name: name.value }; merge = ''; at = Math.min(at, draft.layers.length - 1); remember(); show(); heard(); } }, 'Undo');
  const load = w => { draft = structuredClone(w); past = []; at = 0; name.value = draft.name; remember(); show(); heard(); };
  const openOne = h('button', { type: 'button', onclick: () => openPicker({ title: 'Open a wave', now: draft.id, load: true, openSheet, choose: id => load(waveOf(id)) }) }, 'Open');
  const remove = h('button', { type: 'button', onclick: () => { const { id } = draft, users = box.usersOf(id); box.removeWave(id); if (users.length) box.say('Removed, undo brings it back', `Was on ${users.join(', ')}`); draft.id = null; show(); } }, 'Remove from saved');
  const fresh = h('button', { type: 'button', onclick: () => load({ ...start(), name: freeName() }) }, 'Start a new one'), lucky = h('button', { type: 'button', onclick: () => { change(d => Object.assign(d, surprise())); } }, 'Surprise me');

  const parts = h('div', { class: 'parts' }, h('h3', {}, 'Waves in it'), row, way, sources, much, times, shift, away, h('h3', {}, 'All of it'), wholes, h('div', { class: 'toolgrid two' }, lucky, fresh, remove));
  const el = h('div', { class: 'designer' }, h('div', { class: 'save' }, name, openOne, undo), seen, parts,
    h('div', { class: 'tryout' }, h('div', { class: 'row' }, h('button', { type: 'button', 'aria-label': 'Octave down', onclick: () => reach(-1) }, '−'), h('button', { type: 'button', 'aria-label': 'Octave up', onclick: () => reach(1) }, '+'), hold), holder), h('div', { class: 'pairs' }, save, saveNew));
  function show() {
    if (draft.id && !waveOf(draft.id)) draft.id = null; // removed meanwhile
    showLayers(); way.hidden = at === 0; way.show(now().op); [...sources.children].forEach((b, k) => b.setAttribute('aria-checked', k === now().src)); much.show(); times.show(); shift.show(); away.hidden = draft.layers.length < 2; wholes.forEach(w => w.show());
    save.textContent = choose ? `Save for ${title}` : 'Save'; saveNew.hidden = !draft.id; remove.hidden = !draft.id; undo.disabled = !past.length; openOne.disabled = !box.waves().length; requestAnimationFrame(art);
  }
  const art = () => { for (const b of [...row.children, ...sources.children]) b.art?.(); };
  build(); show(); heard(); const resized = () => { art(); heard(); }; addEventListener('resize', resized);
  return { el, show, close() { removeEventListener('resize', resized); cancelAnimationFrame(frame); box.tryWave({ on: false }); } };
}

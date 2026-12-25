/* Steps: write the variation that is playing on this track. A brush decides what a tap does. */
import * as box from '../box.js';
import { canMove, CONTROLS, fullName, noteName, rowName, TRACKS } from '../controls.js';
import * as P from '../patterns.js';
import { buzz, choices, h } from './dom.js';
import { chordName } from '../harmony.js';
import { allowed, keySignature, notesFor } from './key.js';
import { makeKeyboard } from './keyboard.js';
import { keyButton, keyLabel, makeChordPick } from './play.js';

const wide = matchMedia('(orientation: landscape) and (max-height: 500px)');
const chanceText = c => c < 1 ? `${Math.round(c * 100)}%` : '';

export function makeSteps(i, openTools, openSheet) {
  const { type } = box.track(i), { rows, most } = TRACKS[type], grid = rows > 0, controls = CONTROLS[type]; // a grid of hits, or notes from a keyboard
  let brush = 'notes', page = 0, picked = 0, last = null, octave = type === 'fold' ? 4 : 3, lane = { drums: 'closed.decay', glod: 'cut', fold: 'fold', poly: 'cut', sampler: 'pad1.tone' }[type], slot = -1;
  const pattern = () => box.patternOf(i), length = () => (pattern()?.bars || 1) * 16;
  const perPage = () => grid && !wide.matches && brush !== 'move' ? 8 : 16;
  const edit = (label, fn, merge) => box.editPattern(i, label, fn, merge);

  const letter = h('b', { class: 'letter' }), pages = h('div', { class: 'pages' }), body = h('div', { class: 'body' });
  const brushes = choices('What a tap does', [['notes', grid ? 'Hits' : 'Notes'], ...(grid ? [] : [['tie', 'Tie']]), ['accent', 'Accent'], ['chance', 'Chance'], ['repeat', 'Repeat'], ...(type === 'sampler' ? [['length', 'Length']] : []), ['move', 'Knobs']], v => { brush = v; page = Math.min(page, Math.ceil(length() / perPage()) - 1); build(); });
  const el = h('div', { class: 'view steps' }, h('div', { class: 'row' }, letter, pages, h('button', { type: 'button', class: 'strong', onclick: openTools }, 'Edit')), brushes, body);
  let refresh = () => {};

  const use = (step, n) => { // a brush on one step
    const label = { tie: 'Tie', accent: 'Accent', chance: 'Chance', repeat: 'Repeat', length: 'Length' }[brush];
    const has = pattern()?.steps[step].notes.some(x => n === null || x.n === n);
    if (brush === 'tie') { if (!pattern()) return; const before = pattern(); edit(label, p => P.toggleTie(p, step)); if (!before.steps[step].tie && !pattern().steps[step].tie) box.say('Nothing to tie', 'The step before is empty'); return; }
    if (!has) return box.say(label, grid ? 'Tap a hit' : 'Tap a step with a note');
    edit(label, p => ({ accent: P.toggleAccent, chance: P.nextChance, repeat: P.nextRepeat, length: P.nextLength })[brush](p, step, n));
    const x = pattern().steps[step].notes.find(y => n === null || y.n === n);
    box.say(label, brush === 'accent' ? (x.a ? 'On' : 'Off') : brush === 'chance' ? `${Math.round(x.c * 100)}%` : brush === 'length' ? `${x.l || 1} step${x.l ? 's' : ''}` : x.r === 1 ? 'Off' : `${x.r} times`);
  };

  function hitGrid() {
    const n = perPage(), cells = [], nameOf = sound => { const full = rowName(box.track(i), sound); return wide.matches || full.length < 9 || type !== 'sampler' ? full : full.replace(/^(.{6}).*?( \d+)?$/, (_, a, n = '') => a.trim() + n); }; // room for the number that tells slices apart
    const grid = h('div', { class: 'drumgrid' }); grid.style.setProperty('--cols', n); grid.style.setProperty('--rows', rows);
    const names = Array.from({ length: rows }, (_, sound) => h('button', { class: 'name', type: 'button', onclick: () => { box.noteOn(i, sound); box.noteOff(i, sound); } }));
    names.forEach((name, sound) => {
      grid.append(name);
      for (let c = 0; c < n; c++) { const cell = h('button', { class: `cell${c % 4 === 0 ? ' beat' : ''}`, type: 'button', data: { sound, col: c } }, h('em')); cells.push(cell); grid.append(cell); }
    });
    // Drag to paint: the first cell decides whether this stroke adds or removes
    let adding = null, stroke = 0; const seen = new Set();
    const paint = cell => {
      const sound = +cell.dataset.sound, step = page * n + +cell.dataset.col, key = `${sound} ${step}`; if (seen.has(key) || step >= length()) return; seen.add(key);
      if (brush !== 'notes') return use(step, sound);
      const on = !!pattern()?.steps[step].notes.some(x => x.n === sound); adding ??= !on;
      if (on === adding) return;
      edit(adding ? 'Hit' : 'Remove hit', p => adding ? P.addNote(p, step, sound) : P.removeNote(p, step, sound), `paint ${stroke}`);
      if (adding && !box.live.playing) { box.noteOn(i, sound); box.noteOff(i, sound); }
    };
    grid.onpointerdown = e => { const c = e.target.closest('.cell'); if (!c) return; grid.setPointerCapture(e.pointerId); adding = null; stroke = Date.now(); seen.clear(); paint(c); };
    grid.onpointermove = e => { if (!grid.hasPointerCapture(e.pointerId) || brush !== 'notes') return; const c = document.elementFromPoint(e.clientX, e.clientY)?.closest('.cell'); if (c && grid.contains(c)) paint(c); };
    grid.onkeydown = e => { const c = e.target.closest('.cell'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); adding = null; stroke = Date.now(); seen.clear(); paint(c); } };
    body.replaceChildren(grid);
    refresh = () => { names.forEach((b, sound) => { if (b.textContent !== nameOf(sound)) b.textContent = nameOf(sound); }); cells.forEach(cell => {
      const sound = +cell.dataset.sound, step = page * n + +cell.dataset.col, x = pattern()?.steps[step]?.notes.find(y => y.n === sound);
      cell.classList.toggle('full', !!x); cell.classList.toggle('accent', !!x?.a); cell.classList.toggle('maybe', !!x && x.c < 1); cell.classList.toggle('now', box.live.steps[i] === step);
      cell.firstChild.textContent = !x ? '' : brush === 'chance' ? chanceText(x.c) : brush === 'length' ? String(x.l || 1) : x.r > 1 ? `×${x.r}` : '';
      cell.setAttribute('aria-label', `${nameOf(sound)}, step ${step + 1}${x ? ', on' : ''}`);
    }); };
  }

  function noteGrid() {
    const cells = Array.from({ length: 16 }, (_, c) => h('button', { class: `step${c % 4 === 0 ? ' beat' : ''}`, type: 'button', onclick: () => tap(page * 16 + c) }, h('b'), h('small'), h('em')));
    const reading = h('output'), holder = h('div', { class: 'holder' }), key = keyButton(openSheet), pick = type === 'poly' ? makeChordPick(i) : null; let board = null, signature = '';
    const chords = () => type === 'poly' && box.project().chord !== 'single';
    const tap = step => {
      if (brush !== 'notes') { picked = step; return use(step, null); }
      const s = pattern()?.steps[step];
      if (!s?.notes.length) edit('Note', p => P.setChord(p, step, last || notesFor(i, { glod: 45, fold: 69, poly: 57 }[type]))); // an empty step takes what was played last
      else if (picked === step) edit('Remove note', p => P.setChord(p, step, [])); // a second tap empties it
      picked = step; buzz(6); refresh();
    };
    const sound = notes => { if (box.live.playing) return; for (const n of notes) box.noteOn(i, n); setTimeout(() => { for (const n of notes) box.noteOff(i, n); }, chords() ? 450 : 180); };
    const press = n => { // the keys change the picked step: one note at a time, or a whole chord
      const now = pattern()?.steps[picked]?.notes.map(x => x.n) || [], same = a => a.length === now.length && a.every(x => now.includes(x));
      if (chords()) { const notes = notesFor(i, n); last = notes; if (same(notes)) return edit('Remove chord', p => P.setChord(p, picked, [])); edit('Chord', p => P.setChord(p, picked, notes)); box.say(chordName(notes) || 'Chord', notes.map(noteName).join(' ')); return sound(notes); }
      const has = now.includes(n); edit(has ? 'Remove note' : 'Note', p => has ? P.removeNote(p, picked, n) : P.addNote(p, picked, n, most));
      if (!has) { last = type === 'poly' ? pattern().steps[picked].notes.map(x => x.n) : [n]; sound([n]); }
    };
    const setOctave = d => { octave = Math.max(1, Math.min(6, octave + d)); keys(); refresh(); };
    const keys = () => { const { lock, key: root } = box.project(), c = (octave + 1) * 12 + (lock ? root > 6 ? root - 12 : root : 0); signature = keySignature(); key.show(); pick?.show(box.project().chord); board = makeKeyboard([[c, c + (wide.matches && !lock ? 11 : 12)]], { press, slide: false, only: lock ? allowed : null, label: keyLabel(i) }); holder.replaceChildren(board); reading.textContent = `Octave ${octave}`; };
    keys();
    body.replaceChildren(h('div', { class: 'stepgrid' }, cells), h('div', { class: 'under' }, h('div', { class: 'row' }, h('button', { type: 'button', 'aria-label': 'Octave down', onclick: () => setOctave(-1) }, '−'), reading, h('button', { type: 'button', 'aria-label': 'Octave up', onclick: () => setOctave(1) }, '+'), key), pick, holder));
    refresh = () => {
      if (signature !== keySignature()) keys();
      if (picked >= length()) picked = 0;
      cells.forEach((cell, c) => {
        const step = page * 16 + c, s = pattern()?.steps[step], x = s?.notes[0], many = (s?.notes.length || 0) > 1, chord = many && type === 'poly' ? chordName(s.notes.map(y => y.n)) : null;
        cell.classList.toggle('full', !!x); cell.classList.toggle('tied', !!s?.tie && !!x); cell.classList.toggle('accent', !!x?.a); cell.classList.toggle('maybe', !!x && x.c < 1);
        cell.classList.toggle('now', box.live.steps[i] === step); cell.classList.toggle('picked', picked === step);
        cell.children[0].textContent = !x ? '' : s.tie ? '–' : chord || noteName(Math.min(...s.notes.map(y => y.n))); cell.classList.toggle('chord', !!chord && !s.tie); cell.children[1].textContent = many && !chord && !s.tie ? `+${s.notes.length - 1}` : '';
        cell.children[2].textContent = !x ? '' : [chanceText(x.c), x.r > 1 ? `×${x.r}` : ''].filter(Boolean).join(' ');
        cell.setAttribute('aria-label', `Step ${step + 1}${x ? `, ${s.notes.map(y => noteName(y.n)).join(' ')}` : ', empty'}`);
      });
      board.light(new Set(pattern()?.steps[picked]?.notes.map(x => x.n) || []));
    };
  }

  function knobLane() {
    const names = Object.keys(controls).filter(k => canMove(controls[k]));
    const select = h('select', { 'aria-label': 'Which knob', onchange: () => { lane = select.value; refresh(); } }, names.map(k => h('option', { value: k }, fullName(controls[k]))));
    const bars = Array.from({ length: 16 }, () => h('i')), area = h('div', { class: 'lane', role: 'img', 'aria-label': 'Knob movement by step' }, bars);
    const clear = h('button', { type: 'button', onclick: () => edit('Clear movement', p => P.clearMotion(p, lane)) }, 'Clear');
    let last = null, stroke = 0;
    const draw = e => {
      const r = area.getBoundingClientRect(), c = controls[lane], x = Math.max(0, Math.min(15, Math.floor((e.clientX - r.left) / r.width * 16))), v = c.low + (c.high - c.low) * Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
      const from = last ?? { x, v }, d = Math.sign(x - from.x) || 1; // fill in the steps a fast finger jumped over
      edit('Knob movement', p => { for (let k = from.x; ; k += d) { const q = k === x ? 1 : (k - from.x) / (x - from.x); p = P.setMotion(p, lane, page * 16 + k, from.v + (v - from.v) * q); if (k === x) return p; } }, `draw ${stroke}`);
      last = { x, v }; box.say(fullName(c), c.read(v));
    };
    area.onpointerdown = e => { area.setPointerCapture(e.pointerId); last = null; stroke = Date.now(); draw(e); };
    area.onpointermove = e => { if (area.hasPointerCapture(e.pointerId)) draw(e); };
    body.replaceChildren(h('div', { class: 'row' }, select, clear), area);
    refresh = () => {
      const values = pattern()?.motion[lane], c = controls[lane], rest = box.track(i).patch[lane];
      [...select.options].forEach(o => { const t = fullName(controls[o.value]) + (pattern()?.motion[o.value] ? ' •' : ''); if (o.textContent !== t) o.textContent = t; }); select.value = lane; clear.disabled = !values;
      bars.forEach((b, k) => { const v = values?.[page * 16 + k]; b.style.height = `${((v ?? rest) - c.low) / (c.high - c.low) * 100}%`; b.classList.toggle('set', v !== null && v !== undefined); b.classList.toggle('now', box.live.steps[i] === page * 16 + k); });
    };
  }

  const showPages = () => {
    const count = Math.ceil(length() / perPage()); if (page >= count) page = 0;
    if (pages.children.length !== count) pages.replaceChildren(...Array.from({ length: count }, (_, k) => h('button', { type: 'button', 'aria-label': `Part ${k + 1}`, onclick: () => { page = k; picked = k * 16; all(); } }, String(k + 1))));
    [...pages.children].forEach((b, k) => { b.setAttribute('aria-pressed', k === page); b.classList.toggle('now', box.live.playing && Math.floor(box.live.steps[i] / perPage()) === k); });
  };
  const all = () => { if (slot !== box.slotOf(i)) slot = box.slotOf(i); letter.textContent = P.LETTERS[slot]; brushes.show(brush); showPages(); refresh(); };
  function build() { if (brush === 'move') knobLane(); else if (grid) hitGrid(); else noteGrid(); all(); }
  wide.addEventListener('change', build); build();
  return { el, show: all, update(what) { if (['step', 'slot', 'variation', 'project', 'patch', 'pads', 'clock'].includes(what)) all(); } };
}

/* The tools behind Edit: length, copying and quick changes, all on the variation that is playing */
export function makeTools(i) {
  const { name, rows } = TRACKS[box.track(i).type], edit = (label, fn) => { box.editPattern(i, label, fn); box.say(label); };
  const only = (label, fn) => () => P.isEmpty(box.patternOf(i)) ? box.say('This one is empty') : edit(label, fn);
  const bars = choices('Length in bars', [['1', '1 bar'], ['2', '2 bars'], ['4', '4 bars']], v => edit('Length', p => P.setBars(p, +v)));
  const b = (label, onclick) => h('button', { type: 'button', onclick }, label), paste = b('Paste', () => box.pastePattern(i));
  const title = h('h2');
  const el = h('div', { class: 'tools' }, title, bars,
    h('div', { class: 'toolgrid' }, b('Copy', () => { box.copyPattern(i); show(); }), paste, b('Clear', only('Clear', () => null)),
      b('Shift left', only('Shift left', p => P.shift(p, -1))), b('Shift right', only('Shift right', p => P.shift(p, 1))), b('Thin out', only('Thin out', p => P.thin(p))),
      b('Stir a little', only('Stir', p => P.stir(p, rows > 0))), b('Clear knobs', only('Clear knob movement', p => P.clearMotion(p))), b('Branch', () => { box.branch(i); show(); })));
  const show = () => { title.textContent = `Edit ${name} ${P.LETTERS[box.slotOf(i)]}`; bars.show(box.patternOf(i)?.bars || 1); paste.disabled = !box.canPaste(i); };
  show(); return { el, show };
}

/* What the hands play: variations, steps, and pads or keys. One rule holds for every instrument: the steps take what was played last. */
import * as box from '../box.js';
import { noteName, rowName, TRACKS } from '../controls.js';
import { chordName } from '../harmony.js';
import * as P from '../patterns.js';
import { buzz, h, icon, pressed } from './dom.js';
import { allowed, keyName, keySheet, keySignature, keyRows, notesFor } from './key.js';
import { makeKeyboard } from './keyboard.js';
import { makeSampling } from './sampling-sheet.js';
import { stepSheet } from './step-sheet.js';
import { makeVariations } from './variations.js';
import { drawSample } from './wave.js';

const wide = matchMedia('(orientation: landscape) and (max-height: 500px)');
const shown = { steps: true, hands: true }; // the same on every track, for as long as the app is open
const START = { glod: 45, fold: 69, poly: 57 };

/* choose() is asked when another drum or pad is struck; it says no while a knob is held, so that the knob stays put */
export function makeSurface(i, chosen, openSheet, edit, choose) {
  const { type } = box.track(i), grid = TRACKS[type].rows > 0, variations = makeVariations(i, edit); let page = 0, last = null;
  const pattern = () => box.patternOf(i), bars = () => pattern()?.bars || 1;
  const hands = (grid ? makePads : makeKeys)(i, { openSheet, strike(n) { if (n !== chosen.sound) { const was = chosen.sound; chosen.sound = n; if (choose()) showSteps(); else chosen.sound = was; } return chosen.sound; }, played(notes) { last = notes; }, chosen });

  // Steps: tap to write or erase, drag to paint, hold for length, accent, chance and repeat
  const cells = Array.from({ length: 16 }, (_, c) => h('button', { class: `step${c % 4 === 0 ? ' beat' : ''}`, type: 'button', data: { col: c } }, h('b'), h('em'))), steps = h('div', { class: 'stepgrid', role: 'group', 'aria-label': 'Steps' }, cells);
  const notesAt = step => { const s = pattern()?.steps[step]; return !s ? [] : grid ? s.notes.filter(x => x.n === chosen.sound) : s.notes; };
  const toWrite = () => last || pattern()?.steps.find(s => s.notes.length)?.notes.map(x => x.n) || notesFor(i, START[type]);
  let finger = null, from = 0, painting = false, held = false, adding = false, stroke = 0, timer = 0;
  const put = step => {
    if (notesAt(step).length > 0 === adding && (grid || !adding)) return;
    if (grid) box.editPattern(i, adding ? 'Hit' : 'Remove hit', p => adding ? P.addNote(p, step, chosen.sound) : P.removeNote(p, step, chosen.sound), `paint ${stroke}`);
    else { const notes = adding ? toWrite() : []; box.editPattern(i, adding ? 'Note' : 'Remove note', p => P.setChord(p, step, notes), `paint ${stroke}`); if (adding) box.say(`Step ${step + 1}`, chordName(notes) || notes.map(noteName).join(' ')); }
    if (adding && !box.live.playing) { const notes = grid ? [chosen.sound] : toWrite(); for (const n of notes) box.noteOn(i, n); setTimeout(() => { for (const n of notes) box.noteOff(i, n); }, 200); }
  };
  const begin = step => { adding = !notesAt(step).length; stroke = `${Date.now()} ${step}`; put(step); };
  steps.onpointerdown = e => {
    const c = e.target.closest('.step'); if (!c || finger !== null) return; finger = e.pointerId; steps.setPointerCapture(finger); from = page * 16 + +c.dataset.col; painting = held = false;
    timer = setTimeout(() => { if (notesAt(from).length) { held = true; buzz(12); openSheet(stepSheet(i, from, grid ? chosen.sound : null)); } }, 380);
  };
  steps.onpointermove = e => {
    if (e.pointerId !== finger || held) return; const c = document.elementFromPoint(e.clientX, e.clientY)?.closest('.step'); if (!c || !steps.contains(c)) return;
    const step = page * 16 + +c.dataset.col; if (!painting) { if (step === from) return; painting = true; clearTimeout(timer); begin(from); } put(step);
  };
  steps.onpointerup = steps.onpointercancel = e => { if (e.pointerId !== finger) return; finger = null; clearTimeout(timer); if (!held && !painting && e.type === 'pointerup') { begin(from); buzz(6); } };
  steps.onkeydown = e => { const c = e.target.closest('.step'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); begin(page * 16 + +c.dataset.col); } };

  const bar = h('button', { type: 'button', class: 'bar', onclick: () => { page = (page + 1) % bars(); showSteps(); } });
  const bin = h('button', { type: 'button', class: 'bin', onclick: () => box.removeVariation(i) }, icon('<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.3 10.5v5.5M13.7 10.5v5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'));
  const flip = (key, label) => { const b = h('button', { type: 'button', class: 'show', 'aria-label': `Show ${label.toLowerCase()}`, onclick: () => { shown[key] = !shown[key]; arrange(); } }, label); b.key = key; return b; };
  const flips = [flip('steps', 'Steps'), flip('hands', grid ? 'Pads' : 'Keys')], hint = h('p', { class: 'hint' }, grid ? type === 'drums' ? 'Hit a pad, then tap steps. They take the drum you hit last.' : 'Fill a pad, then tap steps. They take the pad you hit last.' : 'Play a key, then tap steps. They take what you played last.');
  const el = h('div', { class: 'surface' }, h('div', { class: 'over' }, variations.el, bin, bar, flips), hint, steps, hands.el);
  const arrange = () => { steps.hidden = !shown.steps; hands.el.hidden = !shown.hands; flips.forEach(b => pressed(b, shown[b.key])); el.classList.toggle('roomy', !shown.steps); hands.build?.(!shown.steps); show(); };

  function showSteps() {
    if (page >= bars()) page = 0; const now = box.live.steps[i];
    bar.hidden = bars() < 2 || !shown.steps; bar.textContent = `Bar ${page + 1}/${bars()}`; bar.classList.toggle('now', box.live.playing && now >= 0 && Math.floor(now / 16) !== page);
    hint.hidden = !shown.steps || !P.isEmpty(pattern()); if (!shown.steps) return;
    cells.forEach((cell, c) => {
      const step = page * 16 + c, notes = notesAt(step), x = notes[0], tied = !grid && !!x && !!pattern().steps[step].tie;
      for (const [k, on] of [['full', x], ['tied', tied], ['accent', x?.a], ['maybe', x && x.c < 1], ['now', box.live.playing && now === step]]) cell.classList.toggle(k, !!on);
      const name = !x || grid || tied ? '' : (notes.length > 1 && chordName(notes.map(y => y.n))) || noteName(Math.min(...notes.map(y => y.n)));
      const extra = !x ? '' : [x.c < 1 ? `${Math.round(x.c * 100)}%` : '', x.r > 1 ? `×${x.r}` : '', x.l ? `${x.l} long` : ''].filter(Boolean)[0] || '';
      if (cell.children[0].textContent !== name) cell.children[0].textContent = name; if (cell.children[1].textContent !== extra) cell.children[1].textContent = extra;
      cell.setAttribute('aria-label', `Step ${step + 1}${x ? grid ? ', on' : `, ${notes.map(y => noteName(y.n)).join(' ')}` : ', empty'}`);
    });
  }
  const showBin = () => { bin.hidden = !box.canRemove(i); bin.setAttribute('aria-label', `Remove variation ${P.LETTERS[box.slotOf(i)]}`); };
  const show = () => { variations.show(); showBin(); showSteps(); hands.show(); };
  arrange();
  return {
    el, quiet: hands.quiet, show: arrange,
    update(what) {
      if (what === 'step') { variations.places(); showSteps(); hands.light(); }
      else if (['slot', 'variation', 'jump', 'pads', 'patch'].includes(what)) show();
      else if (what === 'clock') hands.changed?.();
    }
  };
}

/* Drums and samples. Each pad shows where its hits are. An empty sampler pad opens the ways to fill it. */
function makePads(i, { openSheet, strike, chosen }) {
  const { type } = box.track(i), sampler = type === 'sampler', down = new Set();
  const pads = Array.from({ length: TRACKS[type].rows }, (_, n) => {
    const name = h('span'), dots = Array.from({ length: 16 }, () => h('i')), wave = sampler ? h('canvas') : null, pad = h('button', { class: 'pad', type: 'button' }, wave, name, h('div', { class: 'dots', 'aria-hidden': 'true' }, dots)); Object.assign(pad, { name_: name, dots, wave });
    let finger = null; const empty = () => sampler && !box.track(i).samples[n], select = () => { strike(n); mark(); };
    const hit = () => { down.add(n); box.noteOn(i, n); pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit'); select(); }, lift = () => { if (down.delete(n)) box.noteOff(i, n); };
    pad.onpointerdown = e => { if (empty() || finger !== null) return; finger = e.pointerId; pad.setPointerCapture(finger); hit(); };
    pad.onpointerup = pad.onpointercancel = e => { if (e.pointerId === finger) { finger = null; lift(); } };
    pad.onclick = () => { if (empty()) { select(); openSheet(makeSampling(i, n)); } };
    pad.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !empty()) { e.preventDefault(); hit(); } }; pad.onkeyup = e => { if (e.key === 'Enter' || e.key === ' ') lift(); };
    return pad;
  });
  const mark = () => pads.forEach((p, n) => pressed(p, n === chosen.sound));
  const light = () => { const now = box.live.playing && box.saved().audible(i) ? box.patternOf(i)?.steps[box.live.steps[i]] : null; pads.forEach((p, n) => p.classList.toggle('sounding', !!now?.notes.some(x => x.n === n))); };
  const show = () => { const p = box.patternOf(i); pads.forEach((pad, n) => {
    const on = !sampler || box.track(i).samples[n]; pad.name_.textContent = on ? rowName(box.track(i), n) : '+'; pad.classList.toggle('empty', !on); if (!on) pad.setAttribute('aria-label', `Fill pad ${n + 1}`); else pad.removeAttribute('aria-label');
    pad.dots.forEach((d, s) => { let has = false; for (let k = s; p && k < p.steps.length; k += 16) if (p.steps[k].notes.some(x => x.n === n)) has = true; d.classList.toggle('on', has); });
    if (sampler) drawSample(pad.wave, on?.id, box.track(i).patch, n);
  }); mark(); light(); };
  return { el: h('div', { class: `pads${sampler ? ' twelve' : ''}` }, pads), show, light, quiet() { for (const n of down) box.noteOff(i, n); down.clear(); } };
}

/* Piano keys for the synths. One finger plays a note, or a whole chord on the synth with chords. */
function makeKeys(i, { openSheet, played }) {
  const { type } = box.track(i), poly = type === 'poly', playing = new Map(), chords = new Map(); // how many fingers are on each note, and what each key started
  const start = n => { if (chords.has(n)) return; const notes = notesFor(i, n); chords.set(n, notes); for (const x of notes) { const c = playing.get(x) || 0; playing.set(x, c + 1); if (!c) box.noteOn(i, x); } if (notes.length > 1) box.say(chordName(notes) || 'Chord', notes.map(noteName).join(' ')); };
  const stop = n => { for (const x of chords.get(n) || []) { const c = playing.get(x) - 1; if (c) playing.set(x, c); else { playing.delete(x); box.noteOff(i, x); } } chords.delete(n); };
  let octave = type === 'fold' ? 4 : type === 'poly' ? 3 : 2, signature = '', latch = false, board = null, room = false, flat = false; const latched = new Set(), down = new Set();
  const light = () => { const s = box.live.playing && box.saved().audible(i) ? box.patternOf(i)?.steps[box.live.steps[i]] : null; board.light(new Set([...playing.keys(), ...(s ? s.notes.map(x => x.n) : [])])); };
  const press = n => {
    if (latch && down.size === 0) { for (const m of latched) if (m !== n) stop(m); const again = latched.has(n); latched.clear(); if (again) { stop(n); light(); return; } }
    down.add(n); start(n); played([...playing.keys()].slice(-TRACKS[type].most)); light();
  };
  const lift = n => { if (!down.delete(n)) return; if (latch) latched.add(n); else stop(n); light(); };
  const quiet = () => { for (const n of [...down, ...latched]) stop(n); down.clear(); latched.clear(); };
  const hold = h('button', { type: 'button', onclick: () => { latch = !latch; if (!latch) { for (const n of latched) stop(n); latched.clear(); } pressed(hold, latch); box.say('Hold', latch ? 'Keys keep sounding' : 'Off'); light(); } }, 'Hold'), key = h('button', { type: 'button', class: 'keyname', onclick: () => openSheet(keySheet(poly)) });
  const knob = h('i'), strip = h('div', { class: 'bend', 'aria-hidden': 'true' }, h('span', {}, 'Bend'), knob); let finger = null;
  const bendTo = x => { knob.style.transform = `translateX(${x * 50}cqw)`; box.bend(i, x); }, bendAt = e => { const r = strip.getBoundingClientRect(); bendTo(Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width * 2 - 1) * 1.1))); };
  strip.onpointerdown = e => { if (finger !== null) return; finger = e.pointerId; strip.setPointerCapture(finger); bendAt(e); }; strip.onpointermove = e => { if (e.pointerId === finger) bendAt(e); }; strip.onpointerup = strip.onpointercancel = e => { if (e.pointerId === finger) { finger = null; bendTo(0); } };
  const shiftBy = d => { octave = Math.max(1, Math.min(6, octave + d)); build(room); box.say('Octave', String(octave)); }, holder = h('div', { class: 'holder' });
  const label = n => { const { chord, lock } = box.project(), whole = poly && chord !== 'single'; return !lock ? (n % 12 ? '' : noteName(n)) : whole ? chordName(notesFor(i, n)) || noteName(n) : noteName(n); };
  function build(roomy) {
    room = roomy; flat = wide.matches; quiet(); const rows = keyRows(), two = rows === 'two' ? !flat || room || box.project().lock : rows === 'auto' && room && !flat; /* sideways, two rows of piano keys need the place of the steps */ el.classList.toggle('two', two); const { lock, key: root } = box.project(), c = (octave + 1) * 12 + (lock ? root > 6 ? root - 12 : root : 0); signature = keySignature(); key.textContent = keyName(poly);
    board = makeKeyboard(two ? [[c + 12, c + 24], [c, c + 12]] : [[c, c + 12]], { press, lift, only: lock ? allowed : null, label }); holder.replaceChildren(board); pressed(hold, latch); light();
  }
  const el = h('div', { class: 'keys' }, h('div', { class: 'row' }, h('button', { type: 'button', 'aria-label': 'Octave down', onclick: () => shiftBy(-1) }, '−'), h('button', { type: 'button', 'aria-label': 'Octave up', onclick: () => shiftBy(1) }, '+'), hold, key, strip), holder);
  build(false);
  return { el,
    build(roomy) { if (roomy !== room || flat !== wide.matches || signature !== keySignature()) build(roomy); }, show: light, light, quiet, changed() { if (signature !== keySignature()) build(room); } };
}

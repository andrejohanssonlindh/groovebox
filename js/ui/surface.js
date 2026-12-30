/* What the hands play: variations, steps, and pads or keys. One rule holds for every instrument: the steps take what was played last. */
import * as box from '../box.js';
import { mostOf, noteName, rowName, TRACKS } from '../controls.js';
import { chordName } from '../harmony.js';
import { padFrom } from '../midi.js';
import * as P from '../patterns.js';
import { buzz, h, icon, pressed } from './dom.js';
import { noteFor, padOf, pitchOf, REACH } from '../../audio/instruments/sampler.js';
import { allowed, keyName, keySheet, keySignature, keyRows, notesFor } from './key.js';
import { makeKeyboard } from './keyboard.js';
import { makeSampling } from './sampling-sheet.js';
import { stepSheet } from './step-sheet.js';
import { drawMini } from './mini.js';
import { makeVariations } from './variations.js';
import { drawSample } from './wave.js';

const wide = matchMedia('(orientation: landscape) and (max-height: 500px)');
const shown = { steps: true, hands: true, keys: false }; // keys: a sampler shows the chosen pad on keys instead of all the pads. // the same on every track, for as long as the app is open
const FEW = 4; // up to so many bars a tap leads to the next one; with more of them they are picked from a sheet
const START = { glod: 45, fold: 69, poly: 57, veck: 57 };

/* All bars of a long variation, drawn small, to go to one of them */
function barSheet(i, page, go) {
  const slot = box.slotOf(i), grid = h('div', { class: 'toolgrid bars' }), title = h('h2'); let tiles = [];
  const mark = () => { const now = box.live.playing && box.slotOf(i) === slot ? Math.floor(box.live.steps[i] / 16) : -1; tiles.forEach((t, n) => { pressed(t, n === page()); t.classList.toggle('now', n === now); }); };
  const show = () => {
    const t = box.track(i), p = t?.variations[slot]; if (!p) return; title.textContent = `Variation ${P.LETTERS[slot]}, ${p.bars} bars`;
    if (tiles.length !== p.bars) { tiles = Array.from({ length: p.bars }, (_, n) => { const art = h('canvas'); return Object.assign(h('button', { type: 'button', 'aria-label': `Bar ${n + 1}`, onclick: () => { go(n); document.dispatchEvent(new Event('close-sheet')); } }, h('b', {}, String(n + 1)), art), { art }); }); grid.replaceChildren(...tiles); }
    mark(); requestAnimationFrame(() => tiles.forEach((b, n) => drawMini(b.art, { steps: p.steps.slice(n * 16, n * 16 + 16) }, t.type, getComputedStyle(b).color)));
  };
  show(); return { el: h('div', { class: `tools hue${box.track(i).colour}` }, title, grid), show, mark };
}

/* choose() is asked when another drum or pad is struck; it says no while a knob is held, so that the knob stays put.
   While many.on(), a tap or a finger that slides chooses steps instead of writing; see many.js.
   While chosen.at is set, the knobs are about one step, and a tap on another step moves them there: setKnobs(step). */
export function makeSurface(i, chosen, openSheet, edit, choose, setKnobs, many) {
  const { type } = box.track(i), grid = TRACKS[type].rows > 0, sampler = type === 'sampler', variations = makeVariations(i, edit); let page = 0, last = null;
  const pattern = () => box.patternOf(i), bars = () => pattern()?.bars || 1;
  const strike = n => { if (sampler) last = [n]; if (n !== chosen.sound) { const was = chosen.sound; chosen.sound = n; if (choose()) showSteps(); else chosen.sound = was; checkMove(); } return chosen.sound; };
  const hands = (sampler ? makeBoth : grid ? makePads : makeKeys)(i, { openSheet, strike, played(notes) { last = notes; }, chosen });

  // Steps: tap to write or erase, drag a note to move it, drag from an empty step to paint, hold for length, accent, chance and repeat
  const cells = Array.from({ length: 16 }, (_, c) => h('button', { class: `step${c % 4 === 0 ? ' beat' : ''}`, type: 'button', data: { col: c } }, h('b'), h('em'))), drops = h('div', { class: 'drops', 'aria-hidden': 'true', hidden: true }), steps = h('div', { class: 'stepgrid', role: 'group', 'aria-label': 'Steps' }, cells, drops);
  let move = null; // the note under way: where it began and would land, how far into it the finger is, and the variation as it would become
  const seen = () => move ? move.after : pattern();
  const notesAt = step => { const s = seen()?.steps[step]; return !s ? [] : grid && !many.every() ? s.notes.filter(x => padOf(x.n) === chosen.sound) : s.notes; };
  const toWrite = () => grid ? sampler && last?.every(n => padOf(n) === chosen.sound) ? last : [chosen.sound] : last || pattern()?.steps.find(s => s.notes.length)?.notes.map(x => x.n) || notesFor(i, START[type]);
  let finger = null, from = 0, painting = false, held = false, adding = false, stroke = 0, timer = 0, down = null;
  const put = step => {
    if (notesAt(step).length > 0 === adding && (grid || !adding)) return;
    if (grid) box.editPattern(i, adding ? 'Hit' : 'Remove hit', p => adding ? toWrite().reduce((q, n) => P.addNote(q, step, n, mostOf(box.track(i))), p) : box.withoutHit(i, p, step, chosen.sound, notesAt(step).map(x => x.n)), `paint ${stroke}`);
    else { const notes = adding ? toWrite() : []; box.editPattern(i, adding ? 'Note' : 'Remove note', p => P.setChord(p, step, notes), `paint ${stroke}`); if (adding) box.say(P.stepName(step), chordName(notes) || notes.map(noteName).join(' ')); }
    if (adding && !box.live.playing) { const notes = toWrite(); for (const n of notes) box.noteOn(i, n); setTimeout(() => { for (const n of notes) box.noteOff(i, n); }, 200); }
  };
  const begin = step => { if (chosen.at) { if (notesAt(step).length) setKnobs(step); else box.say(`${P.stepName(step)} is empty`, 'Tap Done to write'); return; } adding = !notesAt(step).length; stroke = `${Date.now()} ${step}`; put(step); };
  steps.onpointerdown = e => {
    const c = e.target.closest('.step'); if (!c || finger !== null) return; finger = e.pointerId; steps.setPointerCapture(finger); from = page * 16 + +c.dataset.col; painting = held = false; down = e; if (many.on()) { held = true; many.begin(from); return; } // held: should choosing end under the finger, it does nothing more
    timer = setTimeout(() => { if (notesAt(from).length) { held = true; buzz(12); openSheet(stepSheet(i, from, grid ? chosen.sound : null, () => setKnobs(from), () => many.start([from]))); } }, 380);
  };
  steps.onpointermove = e => {
    if (e.pointerId !== finger) return; const under = document.elementFromPoint(e.clientX, e.clientY), c = under?.closest('.step');
    if (many.on()) { if (c && steps.contains(c)) many.slide(page * 16 + +c.dataset.col); return; }
    if (held || chosen.at) return;
    if (!painting && !move && notesAt(from).length) { if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 12) return; clearTimeout(timer); if (c === cells[from % 16]) return; lift(); }
    if (move) {
      const drop = under?.closest('.drop'); if (drop && drops.contains(drop)) overBar(+drop.dataset.bar); else rest(null);
      if (c && steps.contains(c)) { move.far = false; aim(page * 16 + +c.dataset.col); } return;
    }
    if (!c || !steps.contains(c)) return;
    const step = page * 16 + +c.dataset.col; if (!painting) { if (step === from) return; painting = true; clearTimeout(timer); begin(from); } put(step);
  };
  steps.onpointerup = steps.onpointercancel = e => { if (e.pointerId !== finger) return; finger = null; clearTimeout(timer); if (many.on()) return many.end(e.type === 'pointerup'); if (move) { if (e.type === 'pointerup') { if (move.rest !== null) openBar(move.rest); drop(); } else putBack(); return; } if (!held && !painting && e.timeStamp - down.timeStamp > 380 && notesAt(from).length && !chosen.at) return; /* a hold that wandered off is no tap */ if (!held && !painting && e.type === 'pointerup') { begin(from); buzz(6); } };
  steps.addEventListener('touchend', e => { if (held) e.preventDefault(); }); // or the phone taps what has just come up under the finger
  // Moving a note. Nothing changes until the finger lets go; until then the steps show how it would be, and every bar is a place to go to.
  const withMove = (p, to) => to === move.from ? p : grid ? box.withHitMoved(i, p, move.from, to, move.sound) : P.moveNote(p, move.from, to);
  function lift() {
    const p = pattern(), n = bars(), start = grid ? from : P.headOf(p, from), across = n > 8 ? n / 2 : n; buzz(12);
    move = { slot: box.slotOf(i), sound: chosen.sound, from: start, to: start, into: (from - start + p.steps.length) % p.steps.length, span: grid ? 1 : P.spanAt(p, start), home: page, after: p, far: false, rest: null, resting: 0 }; // far: the finger is in the row of bars away from the steps. rest: the bar it has to stay on to open it
    drops.hidden = n < 2; drops.style.setProperty('--across', across); drops.replaceChildren(...Array.from({ length: n }, (_, b) => h('span', { class: 'drop', data: { bar: b } }, across > 6 ? `${b + 1}` : `Bar ${b + 1}`))); showSteps();
  }
  const openBar = b => { rest(null); page = b; move.far = bars() > 8 && (wide.matches ? b >= bars() / 2 : b < bars() / 2); aim(b * 16 + from % 16); }; // the same place in that bar
  function rest(b) { if (b === move.rest) return; clearTimeout(move.resting); move.rest = b; if (b !== null) move.resting = setTimeout(() => openBar(b), 350); }
  /* On its way from the far row of bars to the steps a finger crosses the near row, which should not open another one */
  const overBar = b => { const near = wide.matches ? b < bars() / 2 : b >= bars() / 2; if (b === page) rest(null); else if (move.far && near) rest(b); else openBar(b); };
  function aim(step) {
    const p = pattern(), len = p.steps.length, to = (step - move.into + len) % len;
    if (to !== move.to) { move.to = to; move.after = withMove(p, to); box.say(P.stepName(to), to === move.from ? 'Where it was' : 'Let go to put it here'); } showSteps();
  }
  const endMove = () => { const was = move; clearTimeout(was.resting); move = null; drops.hidden = true; return was; };
  function drop() {
    if (move.to === move.from) { endMove(); return showSteps(); }
    const { slot, to, sound } = move, after = withMove(pattern(), to); endMove(); buzz(8);
    box.editPattern(i, grid ? 'Move hit' : 'Move note', () => after, null, slot); box.tryStep(i, { slot, step: to, sound: grid ? sound : null });
  }
  function putBack() { page = endMove().home; showSteps(); }
  /* The jam goes on under the finger. If the note is gone, or another variation or drum has come up, the move is off. */
  function checkMove() {
    if (!move) return; const p = pattern(), s = p?.steps[move.from];
    if (move.slot === box.slotOf(i) && move.sound === chosen.sound && move.to < (p?.steps.length || 0) && s?.notes.some(x => !grid || padOf(x.n) === move.sound) && (grid || P.headOf(p, move.from) === move.from)) { move.span = grid ? 1 : P.spanAt(p, move.from); move.after = withMove(p, move.to); return; }
    held = true; putBack();
  }
  steps.onkeydown = e => { const c = e.target.closest('.step'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const step = page * 16 + +c.dataset.col; if (many.on()) { many.begin(step); many.end(true); } else begin(step); } };

  const bar = h('button', { type: 'button', class: 'bar', onclick: () => { if (bars() > FEW) return openSheet(picker = barSheet(i, () => page, n => { page = n; showSteps(); })); page = (page + 1) % bars(); showSteps(); } }); let picker = null;
  const bin = h('button', { type: 'button', class: 'bin', onclick: () => box.removeVariation(i) }, icon('<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.3 10.5v5.5M13.7 10.5v5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'));
  const flip = (key, label) => { const b = h('button', { type: 'button', class: 'show', 'aria-label': `Show ${label.toLowerCase()}`, onclick: () => { shown[key] = !shown[key]; arrange(); } }, label); b.on = () => shown[key]; return b; };
  // On a sampler the pads and the keys take turns in the same place
  const turn = (keys, label) => { const b = h('button', { type: 'button', class: 'show', 'aria-label': `Show ${label.toLowerCase()}`, onclick: () => { shown.hands = !b.on(); shown.keys = keys; arrange(); if (keys && !box.track(i).samples[chosen.sound]) box.say('This pad is empty', 'Fill it first'); } }, label); b.on = () => shown.hands && shown.keys === keys; return b; };
  const flips = [flip('steps', 'Steps'), ...(sampler ? [turn(false, 'Pads'), turn(true, 'Keys')] : [flip('hands', grid ? 'Pads' : 'Keys')])], hint = h('p', { class: 'hint' }, grid ? type === 'drums' ? 'Hit a pad, then tap steps. They take the drum you hit last.' : 'Fill a pad, then tap steps. They take the pad or key you hit last.' : 'Play a key, then tap steps. They take what you played last.');
  const el = h('div', { class: 'surface' }, h('div', { class: 'over' }, variations.el, bin, bar, flips), hint, steps, hands.el);
  const arrange = () => { steps.hidden = !shown.steps; hands.el.hidden = !shown.hands; flips.forEach(b => pressed(b, b.on())); el.classList.toggle('roomy', !shown.steps); hands.build?.(!shown.steps); show(); };

  function showSteps() {
    if (page >= bars()) page = 0; const now = box.live.steps[i];
    bar.hidden = bars() < 2 || !shown.steps; bar.textContent = `Bar ${page + 1}/${bars()}${bars() > FEW ? ' ▾' : ''}`; picker?.mark(); bar.classList.toggle('now', box.live.playing && now >= 0 && Math.floor(now / 16) !== page);
    hint.hidden = !shown.steps || !P.isEmpty(pattern()); if (!shown.steps) return;
    if (move) [...drops.children].forEach((d, b) => d.classList.toggle('at', b === page));
    const len = bars() * 16, within = (step, start) => (step - start + len) % len < move.span;
    cells.forEach((cell, c) => {
      const step = page * 16 + c, notes = notesAt(step), x = notes[0], tied = !grid && !!x && !!seen().steps[step].tie;
      for (const [k, on] of [['full', x], ['tied', tied], ['accent', x?.a], ['maybe', x && x.c < 1], ['own', x && (many.every() ? Object.keys(seen().steps[step].k || {}) : box.locksIn(i, seen().steps[step], { sound: grid ? chosen.sound : null })).length], ['lifted', move && x && within(step, move.to)], ['left', move && !x && within(step, move.from)], ['chosen', chosen.at ? (chosen.at.steps || [chosen.at.step]).includes(step) : many.has(step)], ['now', box.live.playing && now === step]]) cell.classList.toggle(k, !!on);
      const tuned = sampler && !many.every() && notes.some(y => pitchOf(y.n)), root = tuned ? box.rootOf(i, chosen.sound) : 0, name = sampler ? tuned ? chordName(notes.map(y => root + pitchOf(y.n))) || noteName(root + Math.min(...notes.map(y => pitchOf(y.n)))) + (notes.length > 1 ? '+' : '') : '' : !x || grid || tied && c ? '' : (notes.length > 1 && chordName(notes.map(y => y.n))) || noteName(Math.min(...notes.map(y => y.n)));
      const extra = !x ? '' : [x.c < 1 ? `${Math.round(x.c * 100)}%` : '', x.r > 1 ? `×${x.r}` : '', x.l ? P.lengthName(x.l) : ''].filter(Boolean)[0] || '';
      if (cell.children[0].textContent !== name) cell.children[0].textContent = name; if (cell.children[1].textContent !== extra) cell.children[1].textContent = extra;
      cell.setAttribute('aria-label', `${P.stepName(step)}${x ? grid ? ', on' : `, ${notes.map(y => noteName(y.n)).join(' ')}` : ', empty'}${many.has(step) ? ', chosen' : ''}`);
    });
  }
  const showBin = () => { bin.hidden = !box.canRemove(i); bin.setAttribute('aria-label', `Remove variation ${P.LETTERS[box.slotOf(i)]}`); };
  const show = () => { variations.show(); showBin(); showSteps(); hands.show(); };
  arrange();
  /* A note from other gear counts as played here: the steps take it, and pads and keys mean what they show */
  const take = (n, held) => {
    if (!grid) { last = [...new Set([...held, n])].slice(-mostOf(box.track(i))); return n; }
    if (sampler && shown.keys) { last = [noteFor(chosen.sound, n - box.rootOf(i, chosen.sound))]; return last[0]; }
    const pad = padFrom(type, n, box.track(i).midi?.way); strike(pad); hands.show(); return pad;
  };
  return { take, page: () => page, steps: showSteps,
    el, quiet() { if (move) { held = true; page = endMove().home; } hands.quiet(); }, show: arrange,
    update(what) {
      if (what === 'step') { variations.places(); showSteps(); hands.light(); }
      else if (what === 'hands') hands.light();
      else if (['slot', 'variation', 'jump', 'pads', 'patch'].includes(what)) { checkMove(); show(); }
      else if (what === 'clock' || what === 'mix') hands.changed?.();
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
    pad.onclick = () => { if (empty()) { select(); openSheet(makeSampling(i, n, openSheet)); } };
    pad.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !empty()) { e.preventDefault(); hit(); } }; pad.onkeyup = e => { if (e.key === 'Enter' || e.key === ' ') lift(); };
    return pad;
  });
  const mark = () => pads.forEach((p, n) => pressed(p, n === chosen.sound));
  const light = () => { const mine = box.hands.get(box.track(i).id), now = box.live.playing && box.saved().audible(i) ? box.patternOf(i)?.steps[box.live.steps[i]] : null; pads.forEach((p, n) => p.classList.toggle('sounding', !!now?.notes.some(x => padOf(x.n) === n) || !!mine?.has(n))); };
  const show = () => { const p = box.patternOf(i); pads.forEach((pad, n) => {
    const on = !sampler || box.track(i).samples[n]; pad.name_.textContent = on ? rowName(box.track(i), n) : '+'; pad.classList.toggle('empty', !on); if (!on) pad.setAttribute('aria-label', `Fill pad ${n + 1}`); else pad.removeAttribute('aria-label');
    pad.dots.forEach((d, s) => { let has = false; for (let k = s; p && k < p.steps.length; k += 16) if (p.steps[k].notes.some(x => padOf(x.n) === n)) has = true; d.classList.toggle('on', has); });
    if (sampler) drawSample(pad.wave, on?.id, box.track(i).patch, n);
  }); mark(); light(); };
  return { el: h('div', { class: `pads${sampler ? ' twelve' : ''}` }, pads), show, light, quiet() { for (const n of down) box.noteOff(i, n); down.clear(); } };
}

/* A sampler has both: the pads, and keys that play the pad hit last */
function makeBoth(i, tools) {
  const pads = makePads(i, tools), keys = makeKeys(i, tools), el = h('div', { class: 'both' }, pads.el, keys.el), now = () => shown.keys ? keys : pads; let roomy = false;
  return { el, build(r) { roomy = r; pads.el.hidden = shown.keys; keys.el.hidden = !shown.keys; (shown.keys ? pads : keys).quiet(); if (shown.keys) keys.build(r); }, show() { if (shown.keys) keys.build(roomy); now().show(); }, light: () => now().light(), quiet() { pads.quiet(); keys.quiet(); }, changed: () => { if (shown.keys) keys.changed(); } };
}

/* Piano keys for the synths, and for one pad of a sampler. One finger plays a note or, where several can sound at once, a whole chord. */
function makeKeys(i, { openSheet, played, chosen }) {
  const { type } = box.track(i), sampler = type === 'sampler', root = () => box.rootOf(i, chosen.sound), playing = new Map(), chords = new Map(); // how many fingers are on each note, and what each key started
  // On a sampler a key is so many semitones from the note the pad has. What was sent is kept, since the pad may be tuned while the key is down.
  const sent = new Map(), numberOf = n => sampler ? noteFor(chosen.sound, n - root()) : n, sound = (n, chord) => { sent.set(n, numberOf(n)); box.noteOn(i, sent.get(n), 0, chord); };
  // What a key plays. A pad reaches so far up and no further, so the notes of a chord above that come down an octave.
  const notesOf = n => { const all = notesFor(i, n); if (!sampler || all.length < 2) return all; const top = root() + REACH; return [...new Set(all.map(x => x > top ? x - 12 * Math.ceil((x - top) / 12) : x))].sort((a, b) => a - b); };
  const start = n => { if (chords.has(n)) return; const notes = notesOf(n); chords.set(n, notes); for (const x of notes) { const c = playing.get(x) || 0; playing.set(x, c + 1); if (!c) sound(x, notes.length > 1); } if (notes.length > 1) box.say(chordName(notes) || 'Chord', notes.map(noteName).join(' ')); };
  const stop = n => { for (const x of chords.get(n) || []) { const c = playing.get(x) - 1; if (c) playing.set(x, c); else { playing.delete(x); box.noteOff(i, sent.get(x) ?? x); sent.delete(x); } } chords.delete(n); };
  let octave = type === 'fold' ? 4 : type === 'poly' || type === 'veck' ? 3 : 2, signature = '', latch = false, board = null, room = false, flat = false, pad = null; const latched = new Set(), down = new Set();
  const light = () => { const s = box.live.playing && box.saved().audible(i) ? box.patternOf(i)?.steps[box.live.steps[i]] : null; board.light(new Set([...playing.keys(), ...[...box.hands.get(box.track(i).id) || []].map(n => sampler ? root() + pitchOf(n) : n), ...(!s ? [] : sampler ? s.notes.filter(x => padOf(x.n) === chosen.sound).map(x => root() + pitchOf(x.n)) : s.notes.map(x => x.n))])); };
  const press = n => {
    if (latch && down.size === 0) { for (const m of latched) if (m !== n) stop(m); const again = latched.has(n); latched.clear(); if (again) { stop(n); light(); return; } }
    down.add(n); start(n); played([...playing.keys()].slice(-mostOf(box.track(i))).map(numberOf)); light();
  };
  const lift = n => { if (!down.delete(n)) return; if (latch) latched.add(n); else stop(n); light(); };
  const quiet = () => { for (const n of [...down, ...latched]) stop(n); down.clear(); latched.clear(); };
  const hold = h('button', { type: 'button', onclick: () => { latch = !latch; if (!latch) { for (const n of latched) stop(n); latched.clear(); } pressed(hold, latch); box.say('Hold', latch ? 'Keys keep sounding' : 'Off'); light(); } }, 'Hold'), key = h('button', { type: 'button', class: 'keyname', onclick: () => openSheet(keySheet(i, sampler ? chosen.sound : null)) });
  const knob = h('i'), strip = h('div', { class: 'bend', 'aria-hidden': 'true' }, h('span', {}, 'Bend'), knob); let finger = null;
  const bendTo = x => { knob.style.transform = `translateX(${x * 50}cqw)`; box.bend(i, x); }, bendAt = e => { const r = strip.getBoundingClientRect(); bendTo(Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width * 2 - 1) * 1.1))); };
  strip.onpointerdown = e => { if (finger !== null) return; finger = e.pointerId; strip.setPointerCapture(finger); bendAt(e); }; strip.onpointermove = e => { if (e.pointerId === finger) bendAt(e); }; strip.onpointerup = strip.onpointercancel = e => { if (e.pointerId === finger) { finger = null; bendTo(0); } };
  const place = () => `${chosen.sound} ${box.track(i).samples[chosen.sound]?.id}`, toRoot = () => { pad = place(); octave = Math.max(0, Math.min(6, Math.floor(root() / 12) - 1)); };
  const shiftBy = d => { octave = Math.max(sampler ? Math.max(0, Math.ceil(root() / 12) - 4) : 1, Math.min(sampler ? Math.min(7, Math.floor(root() / 12) + 1) : 6, octave + d)); build(room); box.say('Octave', String(octave)); }, holder = h('div', { class: 'holder' });
  const label = n => { const { lock } = box.project(); return !lock ? (n % 12 ? '' : noteName(n)) : chordName(notesOf(n)) || noteName(n); };
  const names = () => { key.textContent = keyName(i, sampler ? chosen.sound : null); board.name(label); };
  function build(roomy) {
    room = roomy; flat = wide.matches; quiet(); const rows = keyRows(), two = rows === 'two' ? !flat || room || box.project().lock : rows === 'auto' && room && !flat; /* sideways, two rows of piano keys need the place of the steps */ el.classList.toggle('two', two); const { lock, key: tonic } = box.project(), c = (octave + 1) * 12 + (lock ? tonic > 6 ? tonic - 12 : tonic : 0); signature = keySignature(); key.textContent = keyName(i, sampler ? chosen.sound : null);
    board = makeKeyboard(two ? [[c + 12, c + 24], [c, c + 12]] : [[c, c + 12]], { press, lift, only: lock ? allowed : null, label }); holder.replaceChildren(board); pressed(hold, latch); light();
  }
  const el = h('div', { class: 'keys' }, h('div', { class: 'row' }, h('button', { type: 'button', 'aria-label': 'Octave down', onclick: () => shiftBy(-1) }, '−'), h('button', { type: 'button', 'aria-label': 'Octave up', onclick: () => shiftBy(1) }, '+'), hold, key, strip), holder);
  if (sampler) toRoot(); build(false);
  return { el,
    build(roomy) { if (sampler && pad !== place()) { toRoot(); build(roomy); } else if (roomy !== room || flat !== wide.matches || signature !== keySignature()) build(roomy); }, show() { names(); light(); }, light, quiet, changed() { if (signature !== keySignature()) build(room); else names(); } };
}

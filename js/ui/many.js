/* Many steps at once: choose them on the steps themselves, then change, copy or remove them together. Everything is one undo.
   It takes the place of the knobs until Done, so the steps, the pads or keys and the variations stay at hand while the jam plays on. */
import * as box from '../box.js';
import { loudness, rowName, TRACKS } from '../controls.js';
import * as P from '../patterns.js';
import { padOf } from '../../audio/instruments/sampler.js';
import { buzz, choices, h, pressed } from './dom.js';
import { GHOST, isGhost } from './step-sheet.js';

/* page() is the bar that is seen, knobs(steps) leads to the knobs of these steps, changed() says that choosing began, ended or went on.
   chosen.many: { slot, steps, every, placing }. every: all drums or pads instead of the one hit last. placing: the next tap says where the copy goes. */
export function makeMany(i, chosen, { page, knobs, changed }) {
  const { type } = box.track(i), grid = TRACKS[type].rows > 0, hasLength = !grid || type === 'sampler';
  const pattern = () => box.patternOf(i), count = () => (pattern()?.bars || 1) * 16, state = () => chosen.many, on = () => !!chosen.many && !chosen.at, every = () => on() && chosen.many.every;
  const sound = () => !grid || state().every ? null : chosen.sound, mine = x => sound() === null || padOf(x.n) === sound();
  const whole = steps => P.wholeSteps(pattern(), [...steps].filter(k => k >= 0 && k < count()), !grid);
  /* The chosen steps where something plays, a long note by its beginning */
  const filled = () => P.withNotes(pattern(), state().steps, !grid).filter(k => pattern().steps[k].notes.some(mine));
  const hits = k => pattern().steps[k].notes.filter(mine), choose = steps => { state().placing = false; state().steps = whole(steps); changed(); show(); };
  const steps = n => `${n} step${n === 1 ? '' : 's'}`, notes = n => `${n} note${n === 1 ? '' : 's'}`;

  /* fn(pattern, step, notes) for every step where something plays; notes is null for all of them, as the brushes in patterns.js want it */
  function change(label, value, fn) {
    const at = filled(); if (!at.length) return box.say(state().steps.size ? 'Nothing plays there' : 'No steps chosen', state().steps.size ? 'Choose steps with notes' : 'Tap some first');
    box.editPattern(i, label, p => at.reduce((q, k) => fn(q, k, sound() === null ? null : hits(k).map(x => x.n)), p)); state().steps = whole(state().steps); box.say(`${label} ${value}`.trim(), (grid ? steps : notes)(at.length)); changed(); show();
  }
  const b = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label), row = (label, options, pick) => { const c = choices(label, options, pick); return Object.assign(h('div', { class: 'choice' }, h('span', {}, label), c), { pick: c.show }); };
  const nth = n => { const from = Math.min(...state().steps, count()) % count(); choose(Array.from({ length: Math.ceil((count() - from) / n) }, (_, k) => from + k * n)); };
  const picks = h('div', { class: 'quickpicks', role: 'group', 'aria-label': 'Choose' },
    b('Notes', () => choose((pattern()?.steps || []).flatMap((s, k) => s.notes.some(mine) ? [k] : [])), { 'aria-label': 'Choose all notes' }), b('Bar', () => choose(Array.from({ length: 16 }, (_, k) => page() * 16 + k)), { 'aria-label': 'Choose this whole bar' }),
    b('Every 2', () => nth(2), { 'aria-label': 'Choose every second step' }), b('Every 4', () => nth(4), { 'aria-label': 'Choose every fourth step' }), b('None', () => choose([])));
  const copy = b('Copy', () => { box.copySteps(i, state().steps, sound()); state().placing = true; buzz(8); box.say('Copied', 'Tap where it goes'); changed(); show(); });
  const paste = b('Paste', () => { state().placing = !state().placing; changed(); show(); });
  const remove = b('Remove', () => { change('Remove', '', (p, k, n) => !grid ? P.setChord(p, k, []) : n === null ? P.setStep(p, k, []) : box.withoutHit(i, p, k, chosen.sound, n)); });
  const chance = row('Chance', [[1, 'Always'], [.75, '75%'], [.5, '50%'], [.25, '25%']], v => change('Chance', +v === 1 ? 'always' : `${v * 100}%`, (p, k, n) => P.setHit(p, k, n, { c: +v }))), repeat = row('Repeats', [1, 2, 3, 4].map(n => [n, String(n)]), v => change('Repeats', v, (p, k, n) => P.setHit(p, k, n, { r: +v })));
  const long = hasLength ? row('Length', [1, 2, 3, 4, 6, 8, 12].map(n => [n, String(n)]), v => grid ? change('Length', v, (p, k, n) => P.setLength(p, k, n, +v)) : change('Length', v, (p, k) => k === filled()[0] ? P.setSpans(p, filled(), +v) : p)) : null;
  const levels = k => [...new Set(hits(k).map(x => loudness(type, grid ? padOf(x.n) : null)))], ghostly = k => levels(k).every(name => isGhost(i, pattern().steps[k], name)), hard = k => hits(k).every(x => x.a);
  const loud = (p, k) => { const names = levels(k).filter(name => isGhost(i, p.steps[k], name)); return P.clearLocks(p, k, name => names.includes(name)); };
  const accent = b('Accent', () => { const off = filled().every(hard); change('Accent', off ? 'off' : 'on', (p, k, n) => P.setHit(off ? p : loud(p, k), k, n, { a: off ? 0 : 1 })); }), ghost = b('Ghost', () => {
    const off = filled().every(ghostly); change('Ghost', off ? 'off' : 'on', (p, k, n) => off ? loud(p, k) : P.setHit(levels(k).reduce((q, name) => P.setLock(q, k, name, box.track(i).patch[name] * GHOST), p), k, n, { a: 0 }));
  });
  const turn = b('Set knobs', () => { const at = P.withNotes(pattern(), state().steps, !grid).filter(k => !grid || pattern().steps[k].notes.some(x => padOf(x.n) === chosen.sound)); if (!at.length) return box.say('Nothing plays there', 'Choose steps with notes'); state().placing = false; knobs(at); });
  const about = grid ? choices('Which', [['one', ''], ['all', type === 'drums' ? 'All drums' : 'All pads']], v => { state().every = v === 'all'; changed(); show(); }) : null;
  const title = h('b'), hint = h('small'), head = h('div', { class: 'stephead', hidden: true }, h('p', { class: 'which', role: 'status' }, title, hint), b('Done', () => stop(), { class: 'strong' }));
  const el = h('div', { class: 'knoblist many-steps', hidden: true }, about, picks, chance, h('div', { class: 'toolgrid' }, copy, paste, remove, accent, ghost, turn), repeat, long);

  function show() {
    if (!on()) return; const s = state(), at = filled(), same = read => { const all = at.flatMap(k => read(k)); return all.length && all.every(v => v === all[0]) ? all[0] : null; };
    title.textContent = s.placing ? 'Paste' : s.steps.size ? `${steps(s.steps.size)} chosen` : 'Choose steps'; hint.textContent = s.placing ? 'Tap the step where it begins' : 'Tap steps, or slide over them';
    if (about) { about.firstChild.textContent = rowName(box.track(i), chosen.sound); about.show(s.every ? 'all' : 'one'); }
    copy.disabled = !s.steps.size; paste.disabled = !box.canPut(i); pressed(paste, s.placing); for (const x of [remove, accent, ghost, turn]) x.disabled = !at.length;
    chance.pick(same(k => hits(k).map(x => x.c))); repeat.pick(same(k => hits(k).map(x => x.r))); long?.pick(same(k => grid ? hits(k).map(x => x.l || 1) : [P.spanAt(pattern(), k)])); pressed(accent, at.length && at.every(hard)); pressed(ghost, at.length && at.every(ghostly));
  }
  function start(steps) { chosen.many = { slot: box.slotOf(i), steps: new Set(), every: false, placing: false }; choose(steps); el.scrollTop = 0; }
  function stop() { if (!chosen.many) return; chosen.many = null; sweep = null; changed(); }

  // A finger on the steps. The first step says whether it chooses or gives up, and everything from there to the finger goes along.
  let sweep = null;
  const slide = step => { if (sweep.last === step) return; sweep.last = step; if (state().placing) return; const next = new Set(sweep.was), run = whole(Array.from({ length: Math.abs(step - sweep.from) + 1 }, (_, k) => Math.min(step, sweep.from) + k)); for (const k of run) next[sweep.adding ? 'add' : 'delete'](k); state().steps = next; changed(); show(); };
  return {
    el, head, on, every, start, stop, show, has: step => on() && !state().placing && state().steps.has(step),
    begin(step) { sweep = { from: step, was: state().steps, adding: !state().steps.has(step), last: null }; if (!state().placing) buzz(6); slide(step); },
    slide(step) { if (sweep) slide(step); },
    end(done) {
      if (!sweep) return; const { last, was } = sweep; sweep = null; if (!done) { state().steps = was; changed(); return show(); } if (!state().placing) return;
      const lost = box.putSteps(i, last, sound()); buzz(8); box.say(`Pasted at ${P.stepName(last).toLowerCase()}`, lost ? `${steps(lost)} did not fit` : 'Tap again for another'); show();
    },
    /* Another variation has other steps, so nothing in it is chosen yet. A copy can still be put there. */
    update(what) {
      const s = state(); if (!s || !['slot', 'variation', 'jump', 'pads', 'patch'].includes(what)) return;
      if (s.slot !== box.slotOf(i)) { s.slot = box.slotOf(i); s.steps = new Set(); sweep = null; } else if (what === 'variation') s.steps = whole(s.steps); show();
    }
  };
}

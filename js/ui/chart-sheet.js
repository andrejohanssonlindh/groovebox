/* The notes a variation really plays, box by box, to be read and keyed into other gear. The arp and chords are taken apart. */
import * as box from '../box.js';
import { chart } from '../chart.js';
import { noteName, rowName } from '../controls.js';
import { chordName, KEYS } from '../harmony.js';
import * as P from '../patterns.js';
import { pitchOf } from '../../audio/instruments/sampler.js';
import { choices, h } from './dom.js';

/* Elektron calls the middle C, note 60, C5. Here and on the K.O. II it is C4. */
const NAMES = 'hard.octaves'; let names = null;
const syntakt = () => { if (!names) try { names = localStorage.getItem(NAMES); } catch { /* not kept */ } return (names ||= 'syntakt') === 'syntakt'; };
const called = n => noteName(syntakt() ? n + 12 : n);
const PARTS = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']], partOf = x => PARTS.reduce((a, b) => Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a)[1];
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

export function chartSheet(i) {
  const { type, colour } = box.track(i), slot = box.slotOf(i), sampler = type === 'sampler', drums = type === 'drums';
  const title = h('h2'), about = h('p', { role: 'status' }), body = h('div', { class: 'tools' }); let drawn = '', boxes = [];
  const pick = drums ? null : choices('Octave numbers as on', [['syntakt', 'Octaves as on Syntakt'], ['here', 'As in Härd']], v => { names = v; try { localStorage.setItem(NAMES, v); } catch { /* it lasts until the app is closed */ } drawn = ''; show(); });
  const numbers = drums ? null : h('p', { class: 'about' }, 'To key them in on the Syntakt: press REC, hold the button of a step, and turn the NOTE knob on the TRIG page until it shows the name in the box. The Syntakt counts octaves one higher than Härd and the K.O. II: the same note is A4 there and A3 here.');

  const say = lines => lines.map(t => h('p', { class: 'about' }, t));
  function part(q, c) {
    const key = x => sampler ? box.rootOf(i, q.sound) + pitchOf(x) : x, pitched = !drums && (!sampler || q.used.some(n => pitchOf(n))), per = 16 * q.grid;
    const name = x => pitched ? called(key(x.n)) : '●', extra = x => [x.off ? `+${partOf(x.off)}` : '', x.c < 1 ? `${Math.round(x.c * 100)}%` : '', x.r > 1 ? `×${x.r}` : '', x.a ? 'hard' : ''].filter(Boolean);
    const cell = (s, k) => {
      const el = h('div', { class: `${s.on.length ? 'full' : s.held ? 'held' : ''}${k % 4 === 0 ? ' beat' : ''}`, role: 'img', 'aria-label': `Step ${k + 1}: ${s.on.length ? s.on.map(x => [pitched ? called(key(x.n)) : 'hit', ...extra(x)].join(' ')).join(', ') : s.held ? 'held' : 'empty'}` }, h('small', {}, String(k + 1)),
        [...s.on].reverse().map(x => h('b', {}, name(x))), [...new Set(s.on.flatMap(extra))].map(t => h('em', {}, t))); return el; // the highest on top, as on a keyboard turned upright
    };
    const bars = q.bars.map((b, n) => {
      if (b.like >= 0) return null; // it is drawn once, under all its numbers
      const twins = q.bars.map((x, m) => x.like === n ? m + 1 : 0).filter(Boolean), cells = b.cells.map(cell); cells.forEach((el, k) => boxes.push({ el, at: (n * per + k) / q.grid, long: 1 / q.grid, twins: twins.map(m => ((m - 1) * per + k) / q.grid) }));
      return [c.bars > 1 ? h('h3', {}, twins.length ? `Bars ${list([n + 1, ...twins])}, all the same` : `Bar ${n + 1}`) : null, h('div', { class: `boxes${per === 24 ? '' : ' wide'}` }, cells)];
    });
    const keys = q.used.map(key), chord = pitched ? chordName(keys) : null, longs = [...new Set(q.bars.flatMap(b => b.cells.flatMap(s => s.on.map(x => x.long))))], first = [], tips = [];
    if (pitched) first.push(`Notes used: ${keys.map(called).join(' ')}${chord ? `. Together they are the chord ${chord}` : ''}.`);
    if (q.loop) first.push(`Shortcut: boxes 1 to ${q.loop} go round and round. Key in only those, and make that track ${q.loop} steps long.`);
    if (q.grid !== 1) first.push(`This one is faster than the steps, so a bar has ${per} boxes. On the Syntakt, set the speed of that track to ${q.grid === 2 ? '2X' : '3/2X'}, and each box is one step.`);
    if (q.late) tips.push('Some notes fall between two boxes. +⅓ means a third of a box late. On the Syntakt that is micro timing.');
    if (q.together > 1 && pitched) tips.push(`Up to ${q.together} notes start together. Use one track for each: the top names on one, the next ones on another.`);
    if (!drums) tips.push(longs.length === 1 ? `Every note is ${longs[0]} ${longs[0] > 1 ? 'boxes' : 'box'} long.` : 'A note is held through the pale boxes after it.');
    return h('section', { class: 'notechart' }, q.sound === null ? null : h('h2', {}, rowName(box.track(i), q.sound)), say(first), bars, say(tips));
  }
  function show() {
    const t = box.track(i); if (!t) return; const p = t.variations[slot], key = JSON.stringify([p?.steps, t.arp, t.patch, t.samples, names]);
    title.textContent = `${box.titleOf(i)}, variation ${P.LETTERS[slot]}, note by note`; pick?.show(syntakt() ? 'syntakt' : 'here'); if (key === drawn) return; drawn = key; boxes = [];
    const c = chart(t, p); if (!c) { about.textContent = 'This variation is empty.'; return body.replaceChildren(); }
    about.textContent = c.random ? 'The arp picks notes at random, so it is never the same twice. This is one way it can go.' : !c.ends ? `It takes more than ${c.bars} bars to come round. These are the first ${c.bars}.` : c.rounds > 1 ? `The arp takes ${c.bars} bars to come round, then all of it repeats.` : `${c.bars} bar${c.bars > 1 ? 's' : ''}, then it repeats.`;
    body.replaceChildren(...c.parts.map(q => part(q, c))); place = c.rounds === 1 && c.ends; mark();
  }
  /* Where the music is, when once round is all there is. With an arp that takes longer, the box does not know which round it hears. */
  let place = false; const mark = () => { const now = place && box.live.playing && box.slotOf(i) === slot ? box.live.steps[i] : -1; for (const b of boxes) b.el.classList.toggle('now', now >= 0 && [b.at, ...b.twins].some(at => at < now + 1 - 1e-6 && at + b.long > now + 1e-6)); };
  show(); return { el: h('div', { class: `tools hue${colour}` }, title, about, pick, body, numbers), show, mark };
}

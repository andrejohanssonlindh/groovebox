/* Everything that can be done to a variation. Pure functions: they return a new pattern and never change the old one. */
export const SLOTS = 8, LETTERS = 'ABCDEFGH';
export const BARS = [1, 2, 3, 4, 6, 8, 12, 16], LONGEST = 256; // how long a variation can be, in bars, and a note, in steps

/* What a step and a length are called. Beyond the first bar, counting steps from the start says little. */
export const stepName = step => step < 16 ? `Step ${step + 1}` : `Bar ${Math.floor(step / 16) + 1}, step ${step % 16 + 1}`;
export const lengthName = l => l % 16 ? `${l} long` : `${l / 16} bar${l > 16 ? 's' : ''}`;

const copyStep = s => ({ tie: s.tie, notes: s.notes.map(x => ({ ...x })), ...(s.k && { k: { ...s.k } }) }); // k: knobs set for this step alone, by name
const emptyStep = () => ({ tie: 0, notes: [] });
export const hit = (n, a = 0, c = 1, r = 1) => ({ n, a, c, r }); // and l, a length in steps, on the sampler

export const blank = (bars = 1) => ({ bars, steps: Array.from({ length: bars * 16 }, emptyStep), motion: {} });
export const copy = p => ({ bars: p.bars, steps: p.steps.map(copyStep), motion: Object.fromEntries(Object.entries(p.motion).map(([k, v]) => [k, [...v]])) });
export const isEmpty = p => !p || (p.steps.every(s => !s.notes.length) && !Object.keys(p.motion).length);

// Changes one copy in place and returns it
const edit = (p, fn) => { const q = p ? copy(p) : blank(); fn(q); for (const s of q.steps) if (s.k && !s.notes.length) delete s.k; return q; }; // a step without notes has no knobs of its own

export const addNote = (p, step, n, limit = 8) => edit(p, q => {
  const s = q.steps[step]; if (!s || s.notes.some(x => x.n === n)) return;
  if (s.notes.length >= limit) s.notes.shift();
  s.notes.push(hit(n)); s.tie = 0;
});
/* n is one note or, on the sampler, all the notes that belong to a pad */
const among = (n, x) => Array.isArray(n) ? n.includes(x.n) : x.n === n;
export const removeNote = (p, step, n) => edit(p, q => { const s = q.steps[step]; s.notes = s.notes.filter(x => !among(n, x)); if (!s.notes.length) s.tie = 0; });
export const setStep = (p, step, notes, tie = 0) => edit(p, q => { q.steps[step] = { tie, notes: notes.map(x => ({ ...x })) }; });
/* The steps tied to this one, in order. A long note goes on from the last step to the first. */
const tail = (q, step) => { const out = [], len = q.steps.length; for (let k = 1; k < len && q.steps[(step + k) % len].tie; k++) out.push((step + k) % len); return out; };
/* Puts a chord in a step. Steps tied to it follow along, or are emptied when `ties` is false or the chord is. */
export const setChord = (p, step, notes, ties = true) => edit(p, q => {
  const { k } = q.steps[step]; q.steps[step] = { tie: 0, notes: notes.map(n => hit(n)), ...(k && { k }) };
  for (const i of tail(q, step)) q.steps[i] = ties && notes.length ? { tie: 1, notes: notes.map(n => hit(n)) } : emptyStep();
});

/* Holds a note over the steps that follow, up to but not including a full lap */
export const holdNote = (p, step, n, length) => edit(p, q => {
  for (let i = 1; i < Math.min(length, q.steps.length); i++) {
    const s = q.steps[(step + i) % q.steps.length];
    if (!s.tie) { s.notes = []; s.tie = 1; delete s.k; }
    if (!s.notes.some(x => x.n === n)) s.notes.push(hit(n));
  }
});

/* How many steps the note in this step is held for, and changing it, up to a full lap. Notes in the way are replaced. */
export const spanAt = (p, step) => p ? tail(p, step).length + 1 : 1;
export const setSpan = (p, step, length) => edit(p, q => {
  const s = q.steps[step]; if (!s.notes.length) return;
  const len = q.steps.length, own = q.steps.map(x => x.tie ? x.k : null);
  for (const i of tail(q, step)) q.steps[i] = emptyStep();
  for (let k = 1; k < Math.min(length, len); k++) { const i = (step + k) % len; q.steps[i] = { tie: 1, notes: s.notes.map(x => hit(x.n)), ...(own[i] && { k: own[i] }) }; }
});
/* Where the note that sounds in this step begins */
export const headOf = (p, step) => { const len = p.steps.length, at = k => p.steps[(step - k + len) % len]; let k = 0; while (k < len - 1 && at(k).tie && at(k + 1).notes.length) k++; return (step - k + len) % len; };
/* Takes the note or chord that begins in one step to another, as long as it was and with all that was set for it. What is in the way is replaced; a long note that it lands in ends there. */
export const moveNote = (p, from, to) => edit(p, q => {
  const len = q.steps.length, run = [from, ...tail(q, from)], taken = run.map(i => q.steps[i]); if (from === to || !taken[0].notes.length) return;
  for (const i of run) q.steps[i] = emptyStep();
  const last = (to + run.length - 1) % len; if (run.length < len) for (const i of tail(q, last)) q.steps[i] = emptyStep(); // the rest of a note that was cut has no beginning left
  taken.forEach((s, k) => { q.steps[(to + k) % len] = { ...s, tie: k ? 1 : 0 }; });
});
/* The same for one drum or pad, `mine(n)` saying which notes are its own and `knob(name)` which knobs go along. The others in both steps stay. */
export const moveHit = (p, from, to, mine, knob, limit = 8) => edit(p, q => {
  const a = q.steps[from], b = q.steps[to], notes = a.notes.filter(x => mine(x.n)); if (from === to || !notes.length) return;
  const own = Object.fromEntries(Object.entries(a.k || {}).filter(([name]) => knob(name)));
  a.notes = a.notes.filter(x => !mine(x.n)); for (const name in own) delete a.k[name]; if (a.k && !Object.keys(a.k).length) delete a.k;
  b.notes = [...b.notes.filter(x => !mine(x.n)), ...notes].slice(-limit); b.tie = 0;
  const k = { ...Object.fromEntries(Object.entries(b.k || {}).filter(([name]) => !knob(name))), ...own }; if (Object.keys(k).length) b.k = k; else delete b.k;
});
/* Many steps at once. On a synth a long note counts as one, chosen by any step it sounds in: `held` says so. */
const heads = (p, steps, held) => [...new Set([...steps].filter(k => k < p.steps.length).map(k => held && p.steps[k].notes.length ? headOf(p, k) : k))].sort((a, b) => a - b);
export const withNotes = (p, steps, held = false) => p ? heads(p, steps, held).filter(k => p.steps[k].notes.length) : [];
export const wholeSteps = (p, steps, held = false) => new Set(!p ? steps : !held ? [...steps].filter(k => k < p.steps.length) : heads(p, steps, held).flatMap(k => p.steps[k].notes.length ? [k, ...tail(p, k)] : [k]));
/* Holds each of these notes this long, or until the next one of them begins */
export const setSpans = (p, steps, length) => { const at = withNotes(p, steps, true), len = p.steps.length; return at.reduce((q, k, j) => setSpan(q, k, Math.min(length, (at[(j + 1) % at.length] - k + len) % len || len)), p); };
/* A copy of these steps, each with its distance from the first one. Empty ones count, so that they empty the place they are put in.
   part(step) picks what is taken out of a step, for one drum or pad. */
export const takeSteps = (p, steps, held = false, part = null) => { const at = heads(p, steps, held); return at.map(k => ({ d: k - at[0], run: (held ? [k, ...tail(p, k)] : [k]).map(j => copyStep(part ? part(p.steps[j]) : p.steps[j])) })); };
/* Puts them in from step `to` on. What is there is replaced, and what would come after the last step is left out.
   With `mine` and `knob`, as in moveHit, only that drum or pad is replaced. */
export const putSteps = (p, taken, to, limit = 8, mine = null, knob = null) => edit(p, q => {
  const len = q.steps.length;
  for (const { d, run } of taken) {
    const k = to + d; if (k >= len) break; const long = Math.min(run.length, len);
    if (mine) {
      const s = q.steps[k], own = { ...Object.fromEntries(Object.entries(s.k || {}).filter(([name]) => !knob(name))), ...run[0].k };
      s.notes = [...s.notes.filter(x => !mine(x.n)), ...copyStep(run[0]).notes].slice(-limit); s.tie = 0; if (Object.keys(own).length) s.k = own; else delete s.k; continue;
    }
    if (long < len) for (const i of tail(q, (k + long - 1) % len)) q.steps[i] = emptyStep(); // the rest of a note that was cut
    for (let j = 0; j < long; j++) { const s = copyStep(run[j]); q.steps[(k + j) % len] = { ...s, notes: s.notes.slice(-limit), tie: j ? 1 : 0 }; }
  }
});
/* Makes the variation long enough for a note of this length in this step. What was there repeats, but the note itself would
   be cut off by its own copies, so those go: drop(pattern, step) takes one out. */
export function makeRoom(p, step, length, drop) {
  const old = p.steps.length; if (length <= old) return p;
  let q = setBars(p, BARS.find(b => b * 16 >= length) || BARS.at(-1));
  for (let i = step + old; i < step + Math.min(length, q.steps.length); i += old) q = drop(q, i % q.steps.length);
  return q;
}

// Brushes: each acts on one step, for one note or for all of them when n is null
const each = (s, n, fn) => s.notes.forEach(x => { if (n === null || among(n, x)) fn(x); });
export const toggleAccent = (p, step, n = null) => edit(p, q => { const s = q.steps[step], on = s.notes.some(x => (n === null || among(n, x)) && x.a); each(s, n, x => { x.a = on ? 0 : 1; }); });
export const nextChance = (p, step, n = null) => edit(p, q => each(q.steps[step], n, x => { x.c = x.c > .75 ? .75 : x.c > .5 ? .5 : x.c > .25 ? .25 : 1; }));
export const nextRepeat = (p, step, n = null) => edit(p, q => each(q.steps[step], n, x => { x.r = x.r % 4 + 1; }));
export const setLength = (p, step, n, l) => edit(p, q => each(q.steps[step], n, x => { if (l > 1) x.l = Math.min(LONGEST, l); else delete x.l; }));
/* a accent, c chance, r repeats */
export const setHit = (p, step, n, values) => edit(p, q => each(q.steps[step], n, x => Object.assign(x, values)));
export const nextLength = (p, step, n = null) => edit(p, q => each(q.steps[step], n, x => { const l = x.l || 1; if (l >= 16) delete x.l; else x.l = l < 2 ? 2 : l < 4 ? 4 : l < 8 ? 8 : 16; }));
/* A tie joins a step to the one before it, so it takes over that step's notes */
export const toggleTie = (p, step) => edit(p, q => {
  const s = q.steps[step], before = q.steps[(step + q.steps.length - 1) % q.steps.length];
  if (s.tie) { q.steps[step] = emptyStep(); return; }
  if (before.notes.length) q.steps[step] = { tie: 1, notes: before.notes.map(x => hit(x.n)) };
});

/* Knobs for one step alone. On drums and samplers their names begin with the drum or pad they belong to. */
export const setLock = (p, step, name, value) => edit(p, q => { (q.steps[step].k ||= {})[name] = value; });
/* Gives knobs back: the ones `which` says yes to, or all of them */
export const clearLocks = (p, step, which = () => true) => edit(p, q => { const s = q.steps[step]; for (const name in s.k) if (which(name)) delete s.k[name]; if (s.k && !Object.keys(s.k).length) delete s.k; });
/* What a knob is set to in a step, or undefined. A tied step carries on with what the steps before it have. */
export const lockAt = (p, step, name) => { const len = p?.steps.length || 0; for (let k = 0; k < len; k++) { const s = p.steps[(step - k + len) % len]; if (s.k && name in s.k) return s.k[name]; if (!s.tie) return undefined; } return undefined; };

export const setMotion = (p, name, step, value) => edit(p, q => { (q.motion[name] ||= Array(q.steps.length).fill(null))[step] = value; });
export const clearMotion = (p, name) => edit(p, q => { if (name) delete q.motion[name]; else q.motion = {}; });

export const setBars = (p, bars) => edit(p, q => {
  const len = bars * 16, old = q.steps.length; // longer lengths repeat what is there
  q.steps = Array.from({ length: len }, (_, i) => copyStep(q.steps[i % old]));
  for (const k in q.motion) q.motion[k] = Array.from({ length: len }, (_, i) => q.motion[k][i % old]);
  q.bars = bars;
});
export const shift = (p, by) => edit(p, q => {
  const len = q.steps.length, from = i => ((i - by) % len + len) % len, steps = q.steps;
  q.steps = steps.map((_, i) => steps[from(i)]);
  for (const k in q.motion) { const v = q.motion[k]; q.motion[k] = v.map((_, i) => v[from(i)]); }
});
/* Drops some of the quieter hits: never an accent, rarely one on the beat */
export const thin = (p, rnd = Math.random) => edit(p, q => {
  let dropped = 0;
  q.steps.forEach((s, i) => { s.notes = s.notes.filter(x => { const keep = x.a || rnd() > (i % 4 === 0 ? .08 : .35); if (!keep) dropped++; return keep; }); if (!s.notes.length) s.tie = 0; });
  if (!dropped) { const i = q.steps.findLastIndex((s, j) => j % 4 && s.notes.length); if (i > 0) { q.steps[i].notes.pop(); if (!q.steps[i].notes.length) q.steps[i].tie = 0; } }
});
/* Changes a few steps a little. Drums gain or lose light hits; notes and chords trade places with others already in the pattern. */
export const stir = (p, drums, rnd = Math.random) => edit(p, q => {
  const len = q.steps.length, used = [...new Set(q.steps.flatMap(s => s.notes.map(x => x.n)))];
  if (!used.length) return;
  const played = q.steps.filter(s => s.notes.length).map(s => s.notes.map(x => x.n));
  const pick = a => a[Math.floor(rnd() * a.length)];
  for (let k = 0; k < 2 + q.bars; k++) {
    const i = Math.floor(rnd() * len), s = q.steps[i];
    if (drums) {
      const n = pick(used), at = s.notes.findIndex(x => x.n === n);
      if (at >= 0 && i % 4) s.notes.splice(at, 1); else if (at < 0 && n !== 0) s.notes.push(hit(n, 0, rnd() < .5 ? .5 : 1));
      else if (at >= 0) s.notes[at].r = s.notes[at].r === 1 && n > 1 ? 2 : 1;
    } else if (s.notes.length && !s.tie) { const { a, c, r } = s.notes[0]; s.notes = pick(played).map(n => hit(n, a, c, r)); const next = q.steps[(i + 1) % len]; if (next.tie) next.tie = 0; }
    else if (!s.notes.length) s.notes = pick(played).map(n => hit(n, 0, .5));
  }
});

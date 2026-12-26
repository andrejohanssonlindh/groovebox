/* The waves made in the designer, as the page knows them: their names, whether one from a file makes sense, and where they are used. */
import { FIRST, MOST_LAYERS, MOST_TIMES, SOURCES, WAYS } from '../audio/waves.js';

export const MOST_WAVES = 60, LAST = 1e9;
export const newId = () => FIRST + Math.floor(Math.random() * (LAST - FIRST)); // from anywhere in a wide range, so that waves from two phones do not mix
export const layer = (src, op = 0, much = .5, times = 1, shift = 0) => ({ src, op, much, times, shift });
export const blankWave = () => ({ id: null, name: '', layers: [layer(0, 0, 1)], fold: 0, steps: 0, smooth: 0 });

let known = new Map();
export const setKnown = list => { known = new Map(list.map(w => [w.id, w])); };
export const waveOf = id => known.get(id) || null;
export const waveName = id => known.get(id)?.name || 'Removed';

const number = (v, low, high, other) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : other, whole = (v, high, other = 0) => Math.round(number(v, 0, high, other));
export const isId = v => Number.isInteger(v) && v >= FIRST && v < LAST;
/* Builds a wave from known parts only, or gives null when there is nothing to build from */
export function cleanWave(w) {
  if (!w || !Array.isArray(w.layers)) return null;
  const layers = w.layers.filter(l => l && typeof l === 'object').slice(0, MOST_LAYERS).map(l => ({ src: whole(l.src, SOURCES.length - 1), op: whole(l.op, WAYS.length - 1), much: number(l.much, 0, 1, .5), times: Math.max(1, whole(l.times, MOST_TIMES, 1)), shift: number(l.shift, 0, 1, 0) }));
  return layers.length ? { id: isId(w.id) ? w.id : null, name: String(w.name ?? '').slice(0, 16), layers, fold: number(w.fold, 0, 1, 0), steps: number(w.steps, 0, 1, 0), smooth: number(w.smooth, 0, 1, 0) } : null;
}
export const sameSound = (a, b) => JSON.stringify([a.layers, a.fold, a.steps, a.smooth]) === JSON.stringify([b.layers, b.fold, b.steps, b.smooth]);

/* Calls visit(holder, key) for every place that says which designed wave to use. isWave(type, name) tells which knobs are about waves. */
const inValues = (values, type, isWave, visit) => { for (const k in values) if (values[k] >= FIRST && isWave(type, k)) visit(values, k); }, inLfos = (lfos, visit) => { for (const l of lfos || []) if (l.shape >= FIRST) visit(l, 'shape'); };
export function eachInPatch({ type, values, lfos }, isWave, visit) { inValues(values, type, isWave, visit); inLfos(lfos, visit); }
export function eachInTrack(t, isWave, visit) { eachInPatch({ type: t.type, values: t.patch, lfos: t.lfos }, isWave, visit); for (const p of t.variations) if (p) for (const s of p.steps) if (s.k) inValues(s.k, t.type, isWave, visit); }
export function eachWave(project, isWave, visit) { for (const t of project.tracks) eachInTrack(t, isWave, visit); inLfos(project.lfos, visit); }

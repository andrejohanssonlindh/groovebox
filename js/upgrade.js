/* Brings a saved jam up to date, one version at a time, as the format changes.
   Returns null for anything this version cannot read. */
import { PADS, TAPE } from '../audio/instruments/sampler.js';
import { chordAtFirst, defaultsFor, EFFECT_DEFAULTS, makeTrack, MIX_DEFAULTS, pipesOf, unshaped } from './patches.js';
import { madeUpName } from './names.js';
import { isEmpty, SLOTS } from './patterns.js';
import { makeId } from './sampling.js';

const fresh = type => makeTrack(type), at2 = (list, x) => [...list.slice(0, 2), x, ...list.slice(2)];
const STEPS = {
  1: p => ({ ...p, version: 2, effects: { ...EFFECT_DEFAULTS }, tracks: p.tracks.map(t => ({ ...MIX_DEFAULTS[t.type], ...(t.type === 'drums' && { drive: .25, reverb: .22 }), ...t })) }), // effects arrived
  2: p => ({ ...p, version: 3, scenes: Array(SLOTS).fill(null) }), // scenes arrived
  3: p => ({ ...p, version: 4, tracks: [...p.tracks, fresh('sampler')], scenes: p.scenes.map(s => s && { pick: [...s.pick, 0], mutes: [...s.mutes, false] }) }), // the sampler arrived
  4: p => ({ ...p, version: 5, key: 9, scale: 'minor', lock: false, chord: 'triad', tracks: at2(p.tracks, fresh('poly')), scenes: p.scenes.map(s => s && { pick: at2(s.pick, 0), mutes: at2(s.mutes, false) }) }), // chords arrived, between Glöd and the sampler
  5: p => ({ ...p, version: 6, tracks: at2(p.tracks, fresh('fold')), scenes: p.scenes.map(s => s && { pick: at2(s.pick, 0), mutes: at2(s.mutes, false) }) }), // the second mono synth arrived, after Glöd
  6: p => { // tracks can be added and removed: the ones that were never used go
    const keep = p.tracks.map((t, i) => t.variations.some(v => !isEmpty(v)) || t.samples?.some(Boolean) ? i : -1).filter(i => i >= 0), only = list => keep.map(i => list[i]);
    return { ...p, version: 7, tracks: only(p.tracks).map((t, i) => ({ ...t, id: makeId(), colour: i })), scenes: p.scenes.map(s => s && { pick: only(s.pick), mutes: only(s.mutes) }) };
  },
  // each drum got its own way through the mix, and starts with what all of them had
  7: p => ({ ...p, version: 8, effects: { ...p.effects, 'duck.length': EFFECT_DEFAULTS['duck.length'] }, tracks: p.tracks.map(t => t.type !== 'drums' ? t : { ...t, patch: { ...pipesOf({ drive: t.drive, delay: t.delay, reverb: t.reverb, duck: t.duck, pan: .5 }), ...t.patch }, drive: 0, delay: 0, reverb: 0, duck: 0 }) }),
  // pads can be played in several ways. One that was tuned goes on sounding as it did; on the others, tape and stretch are the same until a key is played
  8: p => ({ ...p, version: 9, tracks: p.tracks.map(t => {
    if (t.type !== 'sampler') return t; const patch = { ...defaultsFor('sampler'), ...t.patch };
    for (let k = 1; k <= PADS; k++) if (Math.round((patch[`pad${k}.tune`] || 0) * 24) || t.variations?.some(v => v?.motion?.[`pad${k}.tune`])) patch[`pad${k}.way`] = TAPE;
    return { ...t, patch };
  }) }),
  // drums got characters and shaping, and start without any
  9: p => ({ ...p, version: 10, tracks: p.tracks.map(t => t.type !== 'drums' ? t : { ...t, patch: { ...unshaped(), ...t.patch } }) }),
  // there can be several jams, so each is told apart
  10: p => ({ ...p, version: 11, id: makeId(), name: madeUpName(), at: Date.now() })
};
/* Goes up with everything new that a jam can hold, also when nothing needs converting: an older Härd then says that it cannot open the file, instead of dropping what it does not know.
   tests/format.test.js notices when that was forgotten. */
export const LATEST = 11;
export const isNewer = saved => saved?.project?.version > LATEST;

export function upgrade(saved) {
  let project = saved?.project;
  while (project && project.version !== LATEST) project = STEPS[project.version]?.(project);
  if (project?.tracks?.some(t => t && !t.lfos)) project = { ...project, tracks: project.tracks.map(t => t && { lfos: [], ...t }) }; // jams from before LFOs simply have none
  // Settings that came later without changing the format start where they do nothing
  if (project?.tracks?.some(t => t?.own?.length)) project = { ...project, tracks: project.tracks.map(t => t?.own?.length ? { ...t, fx: { ...Object.fromEntries(Object.entries(EFFECT_DEFAULTS).filter(([k]) => t.own.includes(k.split('.')[0]))), ...t.fx } } : t) };
  if (project?.effects) project = { ...project, effects: { ...EFFECT_DEFAULTS, ...project.effects } };
  if (project?.tracks?.some(t => t && (t.glitch === undefined || t.filter === undefined))) project = { ...project, tracks: project.tracks.map(t => t && { glitch: 0, filter: 0, chorus: 0, ...t }) };
  if (project?.tracks?.some(t => t?.type === 'fold' && t.patch && t.patch.wav === undefined)) project = { ...project, tracks: project.tracks.map(t => t?.type === 'fold' ? { ...t, patch: { wav: 0, ...t.patch } } : t) };
  // What one finger plays was one setting for the whole jam, and only Kör heeded it. Now each track has its own.
  if (project?.tracks?.some(t => t && !t.chord && chordAtFirst(t.type))) project = { ...project, tracks: project.tracks.map(t => t && !t.chord && chordAtFirst(t.type) ? { ...t, chord: t.type === 'poly' && project.chord || chordAtFirst(t.type) } : t) };
  if (project && 'chord' in project) { const { chord, ...rest } = project; project = rest; }
  return project ? { ...saved, project } : null;
}

/* Brings a saved jam up to date, one version at a time, as the format changes.
   Returns null for anything this version cannot read. */
import { EFFECT_DEFAULTS, MIX_DEFAULTS, newProject } from './patches.js';
import { SLOTS } from './patterns.js';

const fresh = type => newProject().tracks.find(t => t.type === type), at2 = (list, x) => [...list.slice(0, 2), x, ...list.slice(2)];
const STEPS = {
  1: p => ({ ...p, version: 2, effects: { ...EFFECT_DEFAULTS }, tracks: p.tracks.map(t => ({ ...MIX_DEFAULTS[t.type], ...t })) }), // effects arrived
  2: p => ({ ...p, version: 3, scenes: Array(SLOTS).fill(null) }), // scenes arrived
  3: p => ({ ...p, version: 4, tracks: [...p.tracks, fresh('sampler')], scenes: p.scenes.map(s => s && { pick: [...s.pick, 0], mutes: [...s.mutes, false] }) }), // the sampler arrived
  4: p => ({ ...p, version: 5, key: 9, scale: 'minor', lock: false, chord: 'triad', tracks: at2(p.tracks, fresh('poly')), scenes: p.scenes.map(s => s && { pick: at2(s.pick, 0), mutes: at2(s.mutes, false) }) }), // chords arrived, between Glöd and the sampler
  5: p => ({ ...p, version: 6, tracks: at2(p.tracks, fresh('fold')), scenes: p.scenes.map(s => s && { pick: at2(s.pick, 0), mutes: at2(s.mutes, false) }) }) // the second mono synth arrived, after Glöd
};
export const LATEST = 6;

export function upgrade(saved) {
  let project = saved?.project;
  while (project && project.version !== LATEST) project = STEPS[project.version]?.(project);
  return project ? { ...saved, project } : null;
}

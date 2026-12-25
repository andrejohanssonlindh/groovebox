/* Brings a saved jam up to date, one version at a time, as the format changes.
   Returns null for anything this version cannot read. */
import { EFFECT_DEFAULTS, MIX_DEFAULTS, newProject } from './patches.js';
import { SLOTS } from './patterns.js';

const STEPS = {
  1: p => ({ ...p, version: 2, effects: { ...EFFECT_DEFAULTS }, tracks: p.tracks.map(t => ({ ...MIX_DEFAULTS[t.type], ...t })) }), // effects arrived
  2: p => ({ ...p, version: 3, scenes: Array(SLOTS).fill(null) }), // scenes arrived
  3: p => ({ ...p, version: 4, tracks: [...p.tracks, newProject().tracks[2]], scenes: p.scenes.map(s => s && { pick: [...s.pick, 0], mutes: [...s.mutes, false] }) }) // the sampler arrived
};
export const LATEST = 4;

export function upgrade(saved) {
  let project = saved?.project;
  while (project && project.version !== LATEST) project = STEPS[project.version]?.(project);
  return project ? { ...saved, project } : null;
}

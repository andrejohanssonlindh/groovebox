/* Brings a saved jam up to date, one version at a time, as the format changes.
   Returns null for anything this version cannot read. */
import { EFFECT_DEFAULTS, MIX_DEFAULTS } from './patches.js';

const STEPS = {
  1: p => ({ ...p, version: 2, effects: { ...EFFECT_DEFAULTS }, tracks: p.tracks.map(t => ({ ...MIX_DEFAULTS[t.type], ...t })) }) // effects arrived
};
const LATEST = 2;

export function upgrade(saved) {
  let project = saved?.project;
  while (project && project.version !== LATEST) project = STEPS[project.version]?.(project);
  return project ? { ...saved, project } : null;
}

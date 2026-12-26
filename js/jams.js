/* All jams on this phone except the one that is open, which saving.js looks after until it is left.
   Each is kept twice: whole, and as the few lines that the list needs, so that showing the list does not read every jam. */
import { isWave } from './controls.js';
import { table } from './database.js';
import { upgrade } from './upgrade.js';
import { eachWave } from './waves.js';

const saved = table('hard', 'saved'), WHOLE = 'jam-', ABOUT = 'about-', MONTH = 30 * 864e5;
const waiting = new Map(); // those the phone could not store yet

export const soundsOf = project => [...new Set(project.tracks.flatMap(t => (t.samples || []).filter(Boolean).map(s => s.id)))];
/* A jam takes the designed waves it uses along, as they are now, so that it sounds the same when it is opened again */
export function wavesOf(project, waves) { const used = new Set(); eachWave(project, isWave, (at, k) => used.add(at[k])); return waves.filter(w => used.has(w.id)); }
export const aboutOf = p => ({ id: p.id, name: p.name, at: p.at, bpm: p.bpm, colours: p.tracks.map(t => t.colour), sounds: soundsOf(p) });

// One thing after another, so that a jam is never read before it has been written
let line = Promise.resolve();
const inTurn = fn => { const done = line.then(fn); line = done.catch(() => {}); return done; };
const write = jam => saved.change({ [WHOLE + jam.project.id]: jam, [ABOUT + jam.project.id]: aboutOf(jam.project) });

/* Resolves to false if the phone could not store it. It is then tried again, and can be opened all the same. */
export function keepJam(project, waves) {
  const jam = { project, waves: wavesOf(project, waves) }; waiting.set(project.id, jam);
  return inTurn(async () => { try { await write(jam); if (waiting.get(project.id) === jam) waiting.delete(project.id); return true; } catch { return false; } });
}
/* The same for a jam that is being left, unless nothing was ever in it */
export const leaveJam = async (project, waves) => project.tracks.length || await saved.get(ABOUT + project.id).catch(() => null) ? keepJam(project, waves) : true;
export const isWaiting = () => waiting.size > 0;
export const tryAgain = () => inTurn(async () => { for (const [id, jam] of waiting) { await write(jam); if (waiting.get(id) === jam) waiting.delete(id); } });

/* What there is to know about each jam, the last changed first. Removed ones have a time under `removed`. */
export const listJams = () => inTurn(async () => {
  const all = new Map((await saved.list(ABOUT)).map(a => [a.id, a])); for (const [id, jam] of waiting) all.set(id, aboutOf(jam.project));
  return [...all.values()].sort((a, b) => b.at - a.at);
});
/* { project, waves }, brought up to date, or null if this version cannot read it */
export const readJam = id => inTurn(async () => { const jam = waiting.get(id) || await saved.get(WHOLE + id); if (!jam) throw new Error('not there'); return upgrade(structuredClone(jam)); });
export const renameJam = (id, name) => inTurn(async () => {
  const jam = waiting.get(id) || await saved.get(WHOLE + id), about = await saved.get(ABOUT + id); if (!jam) return;
  jam.project.name = name; await saved.change({ [WHOLE + id]: jam, [ABOUT + id]: { ...(about || aboutOf(jam.project)), name } });
});
/* A removed jam can be put back for a month */
const mark = (id, removed) => inTurn(async () => { const { removed: _, ...about } = await saved.get(ABOUT + id); await saved.change({ [ABOUT + id]: removed ? { ...about, removed } : about }); });
export const removeJam = id => mark(id, Date.now()), putBackJam = id => mark(id, null);

/* At the start: those removed more than a month ago go. Returns the sounds that all others need. */
export async function sweepJams() {
  const needed = [];
  for (const a of await saved.list(ABOUT)) if (a.removed && Date.now() - a.removed > MONTH) await saved.change({ [WHOLE + a.id]: undefined, [ABOUT + a.id]: undefined }); else needed.push(...a.sounds);
  return needed;
}

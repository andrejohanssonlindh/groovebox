/* Keeps the open jam and the saved sounds in the phone's database. While something has changed it saves
   at a steady interval, never postponed by the next change, and once more when the app is left.
   A jam that makes way for another one joins the others in jams.js at that moment, however that came about. */
import { table } from './database.js';
import { isWaiting, leaveJam, sweepJams, tryAgain } from './jams.js';
import { upgrade } from './upgrade.js';

const EVERY = 2000, saved = table('hard', 'saved');

const KEPT = 'before-update-', UNREAD = 'unread-', MONTH = 30 * 864e5;

export async function loadSaved() {
  const found = await saved.get('current'), was = found?.project?.version, ready = upgrade(found);
  // Never write over something this version cannot read
  if (found && !ready) await saved.put(`${UNREAD}${Date.now()}`, found);
  // What an older version saved is kept beside the brought-up-to-date one for a month
  else if (found && was !== ready.project.version) await saved.put(`${KEPT}${Date.now()}`, found);
  for (const key of await saved.keys()) if (String(key).startsWith(KEPT) && Date.now() - +key.slice(KEPT.length) > MONTH) await saved.remove(key);
  const needed = await sweepJams(), unsure = (await saved.keys()).some(k => String(k).startsWith(KEPT) || String(k).startsWith(UNREAD));
  return { ...ready, needed: unsure ? null : needed }; // the sounds that other jams need, or null when nobody can tell
}

export function startSaving(store, problem) {
  let busy = false, open = store.project;
  const save = async () => {
    if ((!store.dirty && !isWaiting()) || busy) return;
    busy = true; const changed = store.dirty; store.dirty = false;
    try { if (changed) await saved.put('current', { project: store.project, userPatches: store.userPatches, waves: store.waves }); if (isWaiting()) await tryAgain(); problem(false); }
    catch { store.dirty = true; problem(true); }
    busy = false;
  };
  store.on(kind => {
    if (kind !== 'project') return; const left = open; open = store.project;
    if (left.id !== open.id) leaveJam(left, store.waves).then(ok => { if (!ok) problem(true); }); save();
  });
  setInterval(save, EVERY);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  addEventListener('pagehide', save);
  navigator.storage?.persist?.().catch(() => {});
}

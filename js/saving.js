/* Keeps the project and saved sounds in the phone's database. While something has changed it saves
   at a steady interval, never postponed by the next change, and once more when the app is left. */
import { table } from './database.js';
import { upgrade } from './upgrade.js';

const EVERY = 2000, saved = table('hard', 'saved');

const KEPT = 'before-update-', MONTH = 30 * 864e5;

export async function loadSaved() {
  const found = await saved.get('current'), was = found?.project?.version, ready = upgrade(found);
  // Never write over something this version cannot read
  if (found && !ready) await saved.put(`unread-${Date.now()}`, found);
  // What an older version saved is kept beside the brought-up-to-date one for a month
  else if (found && was !== ready.project.version) await saved.put(`${KEPT}${Date.now()}`, found);
  for (const key of await saved.keys()) if (String(key).startsWith(KEPT) && Date.now() - +key.slice(KEPT.length) > MONTH) await saved.remove(key);
  return ready && { ...ready, tidy: (await saved.keys()).length === 1 }; // sounds are only cleared out when nothing else may need them
}

export function startSaving(store, problem) {
  let busy = false;
  const save = async () => {
    if (!store.dirty || busy) return;
    busy = true; store.dirty = false;
    try { await saved.put('current', { project: store.project, userPatches: store.userPatches, waves: store.waves }); problem(false); }
    catch { store.dirty = true; problem(true); }
    busy = false;
  };
  setInterval(save, EVERY);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  addEventListener('pagehide', save);
  navigator.storage?.persist?.().catch(() => {});
}

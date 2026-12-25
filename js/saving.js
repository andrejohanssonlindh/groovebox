/* Keeps the project and saved sounds in the phone's database. While something has changed it saves
   at a steady interval, never postponed by the next change, and once more when the app is left. */
import { table } from './database.js';
import { upgrade } from './upgrade.js';

const EVERY = 2000, saved = table('hard', 'saved');

export async function loadSaved() {
  const found = await saved.get('current'), ready = upgrade(found);
  // Never write over something this version cannot read
  if (found && !ready) await saved.put(`unread-${Date.now()}`, found);
  return ready && { ...ready, tidy: (await saved.keys()).length === 1 };
}

export function startSaving(store, problem) {
  let busy = false;
  const save = async () => {
    if (!store.dirty || busy) return;
    busy = true; store.dirty = false;
    try { await saved.put('current', { project: store.project, userPatches: store.userPatches }); problem(false); }
    catch { store.dirty = true; problem(true); }
    busy = false;
  };
  setInterval(save, EVERY);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  addEventListener('pagehide', save);
  navigator.storage?.persist?.().catch(() => {});
}

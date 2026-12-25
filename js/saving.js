/* Keeps the project and saved sounds in the phone's database. While something has changed it saves
   at a steady interval, never postponed by the next change, and once more when the app is left. */
const DATABASE = 'hard', TABLE = 'saved', EVERY = 2000, VERSION = 1;

const open = () => new Promise((done, fail) => {
  const r = indexedDB.open(DATABASE, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
  r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error);
});
let base = null;
const run = async (mode, fn) => {
  base ||= await open();
  return new Promise((done, fail) => { const t = base.transaction(TABLE, mode), r = fn(t.objectStore(TABLE)); t.oncomplete = () => done(r.result); t.onerror = t.onabort = () => fail(t.error); });
};

/* Older versions are brought up to date here, one step at a time, as the format changes */
function upgrade(saved) { return saved && saved.project?.version === VERSION ? saved : null; }

export async function loadSaved() {
  const saved = await run('readonly', s => s.get('current')), ready = upgrade(saved);
  // Never write over something this version cannot read
  if (saved && !ready) await run('readwrite', s => s.put(saved, `unread-${Date.now()}`));
  return ready;
}

export function startSaving(store, problem) {
  let busy = false;
  const save = async () => {
    if (!store.dirty || busy) return;
    busy = true; store.dirty = false;
    try { await run('readwrite', s => s.put({ project: store.project, userPatches: store.userPatches }, 'current')); problem(false); }
    catch { store.dirty = true; problem(true); }
    busy = false;
  };
  setInterval(save, EVERY);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  addEventListener('pagehide', save);
  navigator.storage?.persist?.().catch(() => {});
}

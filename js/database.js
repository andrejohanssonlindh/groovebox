/* A table of values in the phone's database. */
export function table(database, name) {
  let base = null;
  const open = () => new Promise((done, fail) => {
    const r = indexedDB.open(database, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(name);
    r.onsuccess = () => { r.result.onclose = () => { base = null; }; done(r.result); }; r.onerror = () => fail(r.error);
  });
  const run = async (mode, fn) => {
    base ||= await open();
    return new Promise((done, fail) => { const t = base.transaction(name, mode), r = fn(t.objectStore(name)); t.oncomplete = () => done(r?.result); t.onerror = t.onabort = () => fail(t.error); });
  };
  return {
    get: k => run('readonly', s => s.get(k)), keys: () => run('readonly', s => s.getAllKeys()), put: (k, v) => run('readwrite', s => s.put(v, k)), remove: k => run('readwrite', s => s.delete(k)),
    /* Everything whose key starts like this */
    list: start => run('readonly', s => s.getAll(IDBKeyRange.bound(start, `${start}\uffff`))),
    /* Several changes at once: either all of them happen or none. A value of undefined removes. */
    change: values => run('readwrite', s => { for (const [k, v] of Object.entries(values)) if (v === undefined) s.delete(k); else s.put(v, k); })
  };
}

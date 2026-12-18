// Small promise wrapper around IndexedDB. Stores: people, schedule, meta.
const DB = (() => {
  const NAME = 'return-visits', VER = 1;
  let dbp;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('people')) db.createObjectStore('people', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('schedule')) db.createObjectStore('schedule', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then(v => { out = v; });
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return {
    all: store => tx(store, 'readonly', s => req(s.getAll())),
    put: (store, obj) => tx(store, 'readwrite', s => { obj.lastEditedAt = new Date().toISOString(); s.put(obj); }),
    putMany: (store, arr) => tx(store, 'readwrite', s => { arr.forEach(o => s.put(o)); }),
    del: (store, id) => tx(store, 'readwrite', s => { s.delete(id); }),
    clear: store => tx(store, 'readwrite', s => { s.clear(); }),
    getMeta: async key => { const v = await tx('meta', 'readonly', s => req(s.get(key))); return v ? v.value : undefined; },
    setMeta: (key, value) => tx('meta', 'readwrite', s => { s.put({ key, value }); }),
  };
})();

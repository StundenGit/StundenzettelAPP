/* Speicher: Artefakt-Datenbank, sonst IndexedDB nur auf diesem Gerät. */
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function localStore() {
  const opened = new Promise((ok, no) => {
    const r = indexedDB.open('stundenzettel', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const run = async (mode, fn) => {
    const s = (await opened).transaction('kv', mode).objectStore('kv');
    return new Promise((ok, no) => { const r = fn(s); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  };
  const watchers = {};
  const all = async col => {
    const range = IDBKeyRange.bound(col + '/', col + '/\uffff');
    const [k, v] = [await run('readonly', s => s.getAllKeys(range)), await run('readonly', s => s.getAll(range))];
    return v.map((d, i) => ({ ...d, id: k[i].slice(col.length + 1) }));
  };
  const tell = async col => watchers[col] && watchers[col](await all(col));
  return {
    cloud: false,
    watch(col, next, fail) { watchers[col] = next; tell(col).catch(fail); },
    async put(col, id, d) { await run('readwrite', s => s.put(d, col + '/' + id)); await tell(col); },
    async del(col, id) { await run('readwrite', s => s.delete(col + '/' + id)); await tell(col); },
    async upload(bytes) { const id = newId(); await run('readwrite', s => s.put(bytes, 'blob/' + id)); return id; },
    async read(id) { const b = await run('readonly', s => s.get('blob/' + id)); if (!b) throw Error('fehlt'); return b.slice(); },
    delBlob: id => run('readwrite', s => s.delete('blob/' + id)),
    async save(name, bytes) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(bytes instanceof Blob ? bytes : new Blob([bytes], { type: 'application/pdf' })); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
  };
}

function cloudStore(db, assets, downloads) {
  return {
    cloud: true,
    watch(col, next, fail) {
      db.collection(col).onSnapshot(s => next(s.docs.map(d => ({ ...structuredClone(d.data()), id: d.id })), s.metadata.fromCache), fail);
    },
    put: (col, id, d) => db.collection(col).doc(id).set(d),
    del: (col, id) => db.collection(col).doc(id).delete(),
    upload: async bytes => (await assets.upload(new Blob([bytes], { type: 'application/pdf' }))).id,
    async read(id) { const r = await fetch('/_blob/' + id); if (!r.ok) throw Error('HTTP ' + r.status); return new Uint8Array(await r.arrayBuffer()); },
    delBlob: id => assets.delete(id),
    async save(name, bytes) {
      if (!downloads) throw { code: 'unavailable' };
      await downloads.save({ filename: name, data: bytes instanceof Blob ? bytes : new Blob([bytes], { type: 'application/pdf' }) });
    }
  };
}

async function openStore() {
  if (!window.claude?.use) return localStore();
  const [db, assets, downloads] = await Promise.all(['db', 'assets', 'downloads'].map(n => claude.use(n)));
  return db && assets ? cloudStore(db, assets, downloads) : localStore();
}

'use strict';
// Commit itinerary, sync checkpoint and recovery snapshots together.
globalThis.JRMStore = (() => {
  let connection;
  const pending = new Map();
  function open() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const req = indexedDB.open('jrm-itineraries', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('records');
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(Error('Database blocked'));
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        resolve(db);
      };
    }).catch(e => { connection = null; throw e; });
    return connection;
  }

  async function transaction(key, update) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('records', update ? 'readwrite' : 'readonly');
      const records = tx.objectStore('records');
      let value;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error || Error('Storage aborted'));
      const req = records.get(key);
      req.onsuccess = () => {
        value = req.result;
        if (!update) return;
        value = update(value);
        if (value === undefined) records.delete(key);
        else records.put(value, key);
      };
    });
  }
  function queue(key, task) {
    const job = (pending.get(key) || Promise.resolve()).catch(() => {}).then(task);
    pending.set(key, job);
    const done = () => { if (pending.get(key) === job) pending.delete(key); };
    job.then(done, done);
    return job;
  }
  async function read(key) {
    await pending.get(key);
    const stored = await transaction(key);
    if (stored) return stored;
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const value = JSON.parse(raw);
    // Keep the original until the transaction has completed, including on quota errors.
    let record;
    try { record = await transaction(key, old => old || { value, at: Date.now() }); }
    catch { return { value }; } // still readable from the legacy store if migration is out of space
    try { if (localStorage.getItem(key) === raw) localStorage.removeItem(key); } catch {}
    return record;
  }
  function save(key, value, checkpoint, cacheKey, force = false) {
    const snapshot = structuredClone({ value, checkpoint });
    return queue(key, async () => {
      const commit = () => transaction(key, old => {
        const at = Date.now();
        let history = old?.history || [];
        if (old && (force || !history.length || at - history[0].at >= 60000)) {
          history = [{ value: old.value, at: old.at }, ...history].slice(0, 5);
        }
        return { ...snapshot, at, history };
      });
      try { return await commit(); }
      catch (err) {
        if (!cacheKey) throw err;
        await queue(cacheKey, () => transaction(cacheKey, () => undefined));
        return commit();
      }
    });
  }
  function cache(key, value) {
    return queue(key, () => transaction(key, () => ({ value })));
  }
  return { read, save, cache };
})();

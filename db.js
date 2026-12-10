/* =========================================================
   db.js — التخزين على الجهاز (IndexedDB)
   الجداول: clinics, patients, visits, images, appts (المواعيد)
   meta = إعدادات داخلية، tombs = سجل المحذوفات (للمزامنة)
   ========================================================= */
const DB = (() => {
  const NAME = 'clinics-app', VER = 2;
  let db;

  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = e => {
        const d = r.result;
        if (e.oldVersion < 1) {
          d.createObjectStore('clinics', { keyPath: 'id' });
          d.createObjectStore('patients', { keyPath: 'id' }).createIndex('clinicId', 'clinicId');
          d.createObjectStore('visits', { keyPath: 'id' }).createIndex('patientId', 'patientId');
          d.createObjectStore('images', { keyPath: 'id' }).createIndex('ownerId', 'ownerId');
        }
        if (e.oldVersion < 2) {
          d.createObjectStore('appts', { keyPath: 'id' }).createIndex('patientId', 'patientId');
          d.createObjectStore('meta', { keyPath: 'k' });
          d.createObjectStore('tombs', { keyPath: 'id' });
        }
      };
      r.onsuccess = () => { db = r.result; res(db); };
      r.onerror = () => rej(r.error);
    });
  }
  const wrap = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const store = (s, mode = 'readonly') => db.transaction(s, mode).objectStore(s);
  const put = (s, obj) => wrap(store(s, 'readwrite').put(obj));
  const del = (s, id) => wrap(store(s, 'readwrite').delete(id));

  const api = {
    open,
    SYNCED: ['clinics', 'patients', 'appts', 'visits', 'images'],
    all: s => wrap(store(s).getAll()),
    get: (s, id) => wrap(store(s).get(id)),
    by: (s, index, val) => wrap(store(s).index(index).getAll(val)),
    put, del,                       // كتابة خام (بدون مزامنة)
    clear: s => wrap(store(s, 'readwrite').clear()),
    uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    onChange: null,

    /* حفظ مع تعليم "لازم ينبعت للسيرفر" */
    async save(s, obj) {
      obj.updatedAt = Date.now(); obj._dirty = 1;
      await put(s, obj); api.onChange?.();
      return obj;
    },
    /* حذف مع تسجيله لينحذف من السيرفر كمان */
    async remove(s, id) {
      await del(s, id);
      await put('tombs', { id: s + ':' + id, store: s, rid: id, ts: Date.now() });
      api.onChange?.();
    },
    async metaGet(k) { return (await wrap(store('meta').get(k)))?.v; },
    metaSet: (k, v) => put('meta', { k, v }),
  };
  return api;
})();

// Biblioteca persistente en IndexedDB: documentos, fragmentos y sus vectores siguen ahí al recargar.

const DB_NAME = "pregunta-docs";
const VERSION = 1;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("docs", { keyPath: "id" });
      const chunks = db.createObjectStore("chunks", { keyPath: "id", autoIncrement: true });
      chunks.createIndex("docId", "docId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function all(store) {
  return new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDocument(doc, chunks) {
  const db = await open();
  const tx = db.transaction(["docs", "chunks"], "readwrite");
  tx.objectStore("docs").put(doc);
  const store = tx.objectStore("chunks");
  for (const c of chunks) store.add({ ...c, docId: doc.id });
  await done(tx);
  db.close();
}

export async function loadLibrary() {
  const db = await open();
  const tx = db.transaction(["docs", "chunks"], "readonly");
  const [docs, chunks] = await Promise.all([all(tx.objectStore("docs")), all(tx.objectStore("chunks"))]);
  db.close();
  docs.sort((a, b) => a.addedAt - b.addedAt);
  return { docs, chunks };
}

export async function deleteDocument(id) {
  const db = await open();
  const tx = db.transaction(["docs", "chunks"], "readwrite");
  tx.objectStore("docs").delete(id);
  const index = tx.objectStore("chunks").index("docId");
  const req = index.openCursor(IDBKeyRange.only(id));
  req.onsuccess = () => {
    const cursor = req.result;
    if (cursor) { cursor.delete(); cursor.continue(); }
  };
  await done(tx);
  db.close();
}

export async function clearLibrary() {
  const db = await open();
  const tx = db.transaction(["docs", "chunks"], "readwrite");
  tx.objectStore("docs").clear();
  tx.objectStore("chunks").clear();
  await done(tx);
  db.close();
}

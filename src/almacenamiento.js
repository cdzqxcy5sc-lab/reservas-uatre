// Persistencia local con IndexedDB. Si IndexedDB no está disponible, se usa memoria (y se avisa).
const NOMBRE = 'reservas-uatre';
const VERSION_DB = 1;
let dbPromesa = null;
let memoria = null;

function abrir() {
  if (memoria) return Promise.resolve(null);
  if (!dbPromesa) {
    dbPromesa = new Promise((resolve, reject) => {
      if (!('indexedDB' in globalThis)) return reject(new Error('IndexedDB no disponible'));
      const rq = indexedDB.open(NOMBRE, VERSION_DB);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('reservas')) db.createObjectStore('reservas', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'clave' });
      };
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => reject(rq.error);
      rq.onblocked = () => reject(new Error('Base de datos bloqueada por otra pestaña'));
    }).catch((e) => {
      console.warn('Almacenamiento en memoria:', e.message);
      memoria = { reservas: new Map(), kv: new Map() };
      return null;
    });
  }
  return dbPromesa;
}

function req(rq) {
  return new Promise((resolve, reject) => {
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}

async function store(nombre, modo = 'readonly') {
  const db = await abrir();
  if (!db) return null;
  return db.transaction(nombre, modo).objectStore(nombre);
}

export function enMemoria() {
  return !!memoria;
}

export async function leerKV(clave) {
  const s = await store('kv');
  if (!s) return memoria.kv.get(clave) ?? null;
  const r = await req(s.get(clave));
  return r ? r.valor : null;
}

export async function guardarKV(clave, valor) {
  const s = await store('kv', 'readwrite');
  if (!s) return void memoria.kv.set(clave, structuredClone(valor));
  await req(s.put({ clave, valor }));
}

export async function listarReservas() {
  const s = await store('reservas');
  if (!s) return [...memoria.reservas.values()];
  return req(s.getAll());
}

export async function guardarReserva(reg) {
  const s = await store('reservas', 'readwrite');
  if (!s) return void memoria.reservas.set(reg.id, structuredClone(reg));
  await req(s.put(reg));
}

export async function borrarReserva(id) {
  const s = await store('reservas', 'readwrite');
  if (!s) return void memoria.reservas.delete(id);
  await req(s.delete(id));
}

export async function reemplazarReservas(lista) {
  const db = await abrir();
  if (!db) {
    memoria.reservas = new Map(lista.map((r) => [r.id, r]));
    return;
  }
  await new Promise((resolve, reject) => {
    const tx = db.transaction('reservas', 'readwrite');
    const s = tx.objectStore('reservas');
    s.clear();
    for (const r of lista) s.put(r);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

export async function borrarTodo() {
  const db = await abrir();
  if (!db) {
    memoria = { reservas: new Map(), kv: new Map() };
    return;
  }
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['reservas', 'kv'], 'readwrite');
    tx.objectStore('reservas').clear();
    tx.objectStore('kv').clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/** Pide al navegador almacenamiento persistente. Devuelve true/false/null (no soportado). */
export async function solicitarPersistencia() {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export async function estadoAlmacenamiento() {
  const out = { persistente: null, usado: null, cuota: null };
  try {
    if (navigator.storage?.persisted) out.persistente = await navigator.storage.persisted();
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      out.usado = e.usage ?? null;
      out.cuota = e.quota ?? null;
    }
  } catch { /* no soportado */ }
  return out;
}

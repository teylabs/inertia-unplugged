/**
 * Where the offline features keep things on the device: IndexedDB, behind
 * the smallest interface the rest needs, so tests and odd environments can
 * hand in another one.
 *
 * One database per store (`inertia-unplugged:pages`, `inertia-unplugged:saves`)
 * with one object store each. Separate databases keep each feature's
 * clearing rules independent: wiping stored pages on sign-out can never
 * touch a queued save.
 *
 * ⚠ IndexedDB is not guaranteed. Firefox private windows and some embedded
 * browsers refuse it, and Safari evicts a site's storage after about a week
 * without a visit unless the site is installed to the home screen. Where
 * opening fails, the store falls back to memory and says so in `durable`, so
 * the app can tell the person that a queued save won't survive a reload.
 */
/** A store in memory. For tests, and the fallback where IndexedDB is missing. */
export function memoryStore() {
    const items = new Map();
    return {
        durable: false,
        get: async (key) => clone(items.get(key)),
        put: async (key, value) => void items.set(key, clone(value)),
        delete: async (key) => void items.delete(key),
        all: async () => [...items.values()].map((value) => clone(value)),
        clear: async () => items.clear(),
    };
}
/**
 * A store in IndexedDB, opened on first use. Values are structured-cloned
 * by IndexedDB itself, so they must be plain data: no functions, no class
 * instances, no Vue proxies (pass `toRaw()` or a JSON copy).
 */
export function deviceStore(name, factory = globalThis.indexedDB) {
    let fallback = null;
    let opening = null;
    const open = () => {
        opening ??= new Promise((resolve) => {
            if (factory === undefined) {
                resolve(null);
                return;
            }
            try {
                const request = factory.open(name, 1);
                request.onupgradeneeded = () => {
                    request.result.createObjectStore('items');
                };
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => resolve(null);
                request.onblocked = () => resolve(null);
            }
            catch {
                resolve(null);
            }
        });
        return opening;
    };
    const run = async (mode, body, memory) => {
        const db = await open();
        if (db === null) {
            fallback ??= memoryStore();
            return memory(fallback);
        }
        return new Promise((resolve, reject) => {
            const transaction = db.transaction('items', mode);
            const request = body(transaction.objectStore('items'));
            transaction.oncomplete = () => resolve(request?.result);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    };
    return {
        get durable() {
            return fallback === null && factory !== undefined;
        },
        get: (key) => run('readonly', (store) => store.get(key), (memory) => memory.get(key)),
        put: (key, value) => run('readwrite', (store) => void store.put(value, key), (memory) => memory.put(key, value)),
        delete: (key) => run('readwrite', (store) => void store.delete(key), (memory) => memory.delete(key)),
        all: () => run('readonly', (store) => store.getAll(), (memory) => memory.all()),
        clear: () => run('readwrite', (store) => void store.clear(), (memory) => memory.clear()),
    };
}
function clone(value) {
    return value === undefined ? value : structuredClone(value);
}

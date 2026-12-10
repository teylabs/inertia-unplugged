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
export interface DeviceStore<T> {
    /** False when IndexedDB was unavailable and this is memory only. */
    readonly durable: boolean;
    get(key: string): Promise<T | undefined>;
    put(key: string, value: T): Promise<void>;
    delete(key: string): Promise<void>;
    all(): Promise<T[]>;
    clear(): Promise<void>;
}
/** A store in memory. For tests, and the fallback where IndexedDB is missing. */
export declare function memoryStore<T>(): DeviceStore<T>;
/**
 * A store in IndexedDB, opened on first use. Values are structured-cloned
 * by IndexedDB itself, so they must be plain data: no functions, no class
 * instances, no Vue proxies (pass `toRaw()` or a JSON copy).
 */
export declare function deviceStore<T>(name: string, factory?: IDBFactory | undefined): DeviceStore<T>;

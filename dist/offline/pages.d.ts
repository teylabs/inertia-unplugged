import type { InertiaPage } from '../local-pages/types.js';
import { type HttpClientLike } from './http.js';
import { type DeviceStore } from './storage.js';
/**
 * Offline reads of pages already visited: the last copy of each opted-in
 * page, served when the network fails, and marked stale.
 *
 * This is NOT the shell service worker, and it doesn't run in one. It wraps
 * the HTTP client Inertia uses, in the page, so it sees each page object
 * after Inertia asked for it and keeps the ones you named. The service
 * worker still never caches an Inertia response.
 *
 * ## What is kept
 *
 * - Only pages whose component you listed in `keep`, and only after a real
 *   visit returned them: never a prefetch, never a page carrying validation
 *   errors.
 * - One copy per URL (path and query), replaced by each newer visit.
 *   Deferred props that load after the visit are folded into that copy.
 * - At most `maxEntries` copies (default 50), oldest dropped first, and none
 *   older than `maxAge` (default 7 days).
 *
 * ## When it is cleared
 *
 * - **Sign-out or a different person.** `scope(page)` names whose data a
 *   page holds, usually the signed-in user's id. When a page comes back with
 *   another scope, every copy goes; when it comes back with none (signed
 *   out), every copy goes and nothing is kept. Call `clear()` on sign-out
 *   as well, so nothing waits for the next page.
 * - **A new deploy.** When a page comes back with another asset version,
 *   every copy goes, because the new pages may expect other props.
 *
 * ## What "stale" means
 *
 * A copy served from here is whatever the server sent on the last visit.
 * `stale` (and `useStalePage()` in Vue) says the page on screen is one, and
 * since when, so the page can say so. It stays marked when you come back
 * to it through the history, and clears once a visit fetches it again.
 */
export interface StoredPagesOptions {
    /** The components to keep, by name (`'Notes/Show'`) or pattern, or a test. */
    keep: (string | RegExp)[] | ((page: InertiaPage) => boolean);
    /**
     * Whose data a page holds, such as `page.props.auth?.user?.id`. `null`
     * or `undefined` means signed out: nothing is kept. Leave it out only in
     * an app with no sign-in.
     */
    scope?: (page: InertiaPage) => string | number | null | undefined;
    /** How long a copy may be served, in milliseconds. Default 7 days. */
    maxAge?: number;
    /** How many copies to keep. Default 50. */
    maxEntries?: number;
    /** Where copies live. Default IndexedDB, `inertia-unplugged:pages`. */
    store?: DeviceStore<StoredPage>;
    /** The clock. A parameter for tests. */
    now?: () => number;
}
export interface StoredPage {
    /** Path and query. */
    key: string;
    page: InertiaPage;
    /** When the server sent it, as an ISO string. */
    savedAt: string;
    scope: string | null;
    version: string | null;
}
/** The page on screen, when it came from the device rather than the server. */
export interface StalePage {
    url: string;
    savedAt: string;
}
export interface StoredPages {
    /** Wrap the HTTP client Inertia uses, so pages are kept and served. */
    wrap(client: HttpClientLike): HttpClientLike;
    /** The page on screen, when it is a stored copy; otherwise `null`. */
    readonly stale: StalePage | null;
    /** Call `listener` whenever `stale` may have changed. */
    subscribe(listener: (stale: StalePage | null) => void): () => void;
    /** Every copy kept, for a "available offline" list or a test. */
    list(): Promise<StoredPage[]>;
    /** Forget every copy. Call it on sign-out. */
    clear(): Promise<void>;
}
export declare function storedPages(options: StoredPagesOptions): StoredPages;

import type { InertiaPage } from '../local-pages/types.js';
import { watchCurrentPage } from './current-page.js';
import type { HttpClientLike } from './http.js';
import { storedPages, type StoredPages, type StoredPagesOptions } from './pages.js';
import { saveQueue, type SaveQueue, type SaveQueueOptions } from './queue.js';

export { memoryStore, deviceStore, type DeviceStore } from './storage.js';
export { currentPage, notePage, onPage, watchCurrentPage, type PageArrival } from './current-page.js';
export type { HttpClientLike, HttpRequestLike, HttpResponseLike } from './http.js';
export { storedPages, type StalePage, type StoredPage, type StoredPages, type StoredPagesOptions } from './pages.js';
export {
    defaultConflictRule,
    saveQueue,
    type ConflictRule,
    type NetworkStatus,
    type QueuedSave,
    type QueueSnapshot,
    type RebaseRule,
    type SaveInput,
    type SaveMethod,
    type SaveProblem,
    type SaveQueue,
    type SaveQueueOptions,
    type SaveState,
    type Settled,
} from './queue.js';

export interface OfflineOptions {
    /**
     * Whose data a page holds, usually the signed-in user's id. Stored pages
     * are wiped when it changes and nothing is kept while it is empty;
     * queued saves are only sent while it matches the person who made them.
     * Leave it out only in an app with no sign-in.
     */
    scope?: (page: InertiaPage) => string | number | null | undefined;
    /** Turn on offline reads of visited pages. Leave out to keep none. */
    pages?: Omit<StoredPagesOptions, 'scope'>;
    /** Options for the save queue. */
    saves?: Omit<SaveQueueOptions, 'scope' | 'client'>;
}

export interface Offline {
    /** Stored pages, or `null` when `pages` was not given. */
    readonly pages: StoredPages | null;
    readonly saves: SaveQueue;
    /**
     * Wrap the HTTP client Inertia uses. Pass the result to
     * `createInertiaApp({ http })`. Queued saves are replayed through it too,
     * so they get the same XSRF header and interceptors as a visit.
     */
    wrap<C extends HttpClientLike>(client: C): C;
    /** Forget stored pages. Call it on sign-out. Queued saves stay, waiting for the same person. */
    signOut(): Promise<void>;
}

/**
 * Offline reads and queued saves, set up once in the app's entry file,
 * before `createInertiaApp()`.
 *
 * ```ts
 * import { createOffline } from '@teylabs/inertia-unplugged'
 * import { xhrHttpClient } from '@inertiajs/core'
 *
 * export const offline = createOffline({
 *     scope: (page) => page.props.auth?.user?.id,
 *     pages: { keep: ['Notes/Index', 'Notes/Show'] },
 * })
 *
 * await createInertiaApp({ http: offline.wrap(xhrHttpClient), ... })
 * ```
 */
export function createOffline(options: OfflineOptions = {}): Offline {
    watchCurrentPage();

    let client: HttpClientLike | null = null;
    const scope = options.scope === undefined ? {} : { scope: options.scope };
    const pages = options.pages === undefined ? null : storedPages({ ...options.pages, ...scope });
    const saves = saveQueue({ ...options.saves, ...scope, client: () => client });

    return {
        pages,
        saves,
        wrap<C extends HttpClientLike>(inner: C): C {
            client = pages === null ? inner : pages.wrap(inner);
            void saves.flush();

            return client as C;
        },
        signOut: async () => {
            await pages?.clear();
        },
    };
}

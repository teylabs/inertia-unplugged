import { watchCurrentPage } from './current-page.js';
import { storedPages } from './pages.js';
import { saveQueue } from './queue.js';
export { memoryStore, deviceStore } from './storage.js';
export { currentPage, notePage, onPage, watchCurrentPage } from './current-page.js';
export { storedPages } from './pages.js';
export { defaultConflictRule, saveQueue, } from './queue.js';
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
export function createOffline(options = {}) {
    watchCurrentPage();
    let client = null;
    const scope = options.scope === undefined ? {} : { scope: options.scope };
    const pages = options.pages === undefined ? null : storedPages({ ...options.pages, ...scope });
    const saves = saveQueue({ ...options.saves, ...scope, client: () => client });
    return {
        pages,
        saves,
        wrap(inner) {
            client = pages === null ? inner : pages.wrap(inner);
            void saves.flush();
            return client;
        },
        signOut: async () => {
            await pages?.clear();
        },
    };
}

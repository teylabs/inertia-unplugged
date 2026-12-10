import type { InertiaPage } from '../local-pages/types.js';

/**
 * The page on screen, as Inertia last reported it through its
 * `inertia:navigate` event, which also fires for the first page. Stored
 * pages read it to tell which page is stale; the save queue reads it for
 * the asset version (`X-Inertia-Version`) and the scope of a replay.
 *
 * ⚠ The listener must be in place before `createInertiaApp()` runs, or the
 * first page goes unseen until the next visit. `createOffline()` installs it.
 */
let current: InertiaPage | null = null;
let watching = false;
/** `initial` for the first page of a tab, `visit` for a page a request brought, `history` for back and forward. */
export type PageArrival = 'initial' | 'visit' | 'history';

const listeners = new Set<(page: InertiaPage, arrival: PageArrival) => void>();

export function watchCurrentPage(): void {
    if (watching || typeof document === 'undefined') {
        return;
    }

    watching = true;
    document.addEventListener('inertia:navigate', (event) => {
        const detail = (event as CustomEvent<{ page?: InertiaPage; type?: PageArrival }>).detail;

        if (detail?.page !== undefined) {
            notePage(detail.page, detail.type ?? 'visit');
        }
    });
}

/** Record the page on screen. `watchCurrentPage()` calls this; tests call it directly. */
export function notePage(page: InertiaPage, arrival: PageArrival = 'visit'): void {
    current = page;

    for (const listener of listeners) {
        listener(page, arrival);
    }
}

export function currentPage(): InertiaPage | null {
    return current;
}

/** Call `listener` each time a page is shown. Returns the unsubscribe function. */
export function onPage(listener: (page: InertiaPage, arrival: PageArrival) => void): () => void {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

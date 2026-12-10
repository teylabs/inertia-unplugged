/**
 * The page on screen, as Inertia last reported it through its
 * `inertia:navigate` event, which also fires for the first page. Stored
 * pages read it to tell which page is stale; the save queue reads it for
 * the asset version (`X-Inertia-Version`) and the scope of a replay.
 *
 * ⚠ The listener must be in place before `createInertiaApp()` runs, or the
 * first page goes unseen until the next visit. `createOffline()` installs it.
 */
let current = null;
let watching = false;
const listeners = new Set();
export function watchCurrentPage() {
    if (watching || typeof document === 'undefined') {
        return;
    }
    watching = true;
    document.addEventListener('inertia:navigate', (event) => {
        const detail = event.detail;
        if (detail?.page !== undefined) {
            notePage(detail.page, detail.type ?? 'visit');
        }
    });
}
/** Record the page on screen. `watchCurrentPage()` calls this; tests call it directly. */
export function notePage(page, arrival = 'visit') {
    current = page;
    for (const listener of listeners) {
        listener(page, arrival);
    }
}
export function currentPage() {
    return current;
}
/** Call `listener` each time a page is shown. Returns the unsubscribe function. */
export function onPage(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

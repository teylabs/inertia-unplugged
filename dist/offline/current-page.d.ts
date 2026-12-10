import type { InertiaPage } from '../local-pages/types.js';
/** `initial` for the first page of a tab, `visit` for a page a request brought, `history` for back and forward. */
export type PageArrival = 'initial' | 'visit' | 'history';
export declare function watchCurrentPage(): void;
/** Record the page on screen. `watchCurrentPage()` calls this; tests call it directly. */
export declare function notePage(page: InertiaPage, arrival?: PageArrival): void;
export declare function currentPage(): InertiaPage | null;
/** Call `listener` each time a page is shown. Returns the unsubscribe function. */
export declare function onPage(listener: (page: InertiaPage, arrival: PageArrival) => void): () => void;

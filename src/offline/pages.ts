import type { InertiaPage } from '../local-pages/types.js';
import { currentPage, onPage } from './current-page.js';
import {
    isNetworkError,
    pageKey,
    pageOf,
    requestHeader,
    type HttpClientLike,
    type HttpRequestLike,
    type HttpResponseLike,
} from './http.js';
import { deviceStore, type DeviceStore } from './storage.js';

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

const DAY = 24 * 60 * 60 * 1000;

export function storedPages(options: StoredPagesOptions): StoredPages {
    const store = options.store ?? deviceStore<StoredPage>('inertia-unplugged:pages');
    const now = options.now ?? Date.now;
    const maxAge = options.maxAge ?? 7 * DAY;
    const maxEntries = options.maxEntries ?? 50;
    const listeners = new Set<(stale: StalePage | null) => void>();
    /** URLs whose copy on screen came from the device, with when it was saved. */
    const served = new Map<string, string>();
    /** The scope and version of what is kept; `undefined` until first read. */
    let known: { scope: string | null; version: string | null } | undefined;
    /** Writes run one after another, so a clear can't race a put. */
    let writing: Promise<unknown> = Promise.resolve();

    const wanted = (page: InertiaPage): boolean =>
        typeof options.keep === 'function'
            ? options.keep(page)
            : options.keep.some((rule) =>
                  typeof rule === 'string' ? rule === page.component : rule.test(page.component),
              );

    const scopeOf = (page: InertiaPage): string | null => {
        if (options.scope === undefined) {
            return '';
        }

        const scope = options.scope(page);

        return scope === null || scope === undefined ? null : String(scope);
    };

    const notify = (): void => {
        const stale = state();

        for (const listener of listeners) {
            listener(stale);
        }
    };

    const state = (): StalePage | null => {
        const page = currentPage();
        const savedAt = page === null ? undefined : served.get(pageKey(page.url));

        return page === null || savedAt === undefined ? null : { url: page.url, savedAt };
    };

    onPage((page, arrival) => {
        // The first page of a tab never passes through the HTTP client: a
        // server rendered it into the HTML. Keep it from here instead.
        if (arrival === 'initial') {
            void remember(page, false).catch(() => undefined);
        }

        notify();
    });

    const serial = <T>(work: () => Promise<T>): Promise<T> => {
        const next = writing.then(work, work);

        writing = next.catch(() => undefined);

        return next;
    };

    const wipe = async (): Promise<void> => {
        await store.clear();
        served.clear();
        known = undefined;
    };

    /** Keep `page` if it is wanted, after clearing what a new scope or version invalidates. */
    const remember = (page: InertiaPage, partial: boolean): Promise<void> =>
        serial(async () => {
            const scope = scopeOf(page);
            const version = page.version ?? null;

            if (known === undefined) {
                const kept = await store.all();

                known = kept.length === 0 ? { scope, version } : { scope: kept[0]!.scope, version: kept[0]!.version };
            }

            if (known.scope !== scope || known.version !== version) {
                await wipe();
                known = { scope, version };
            }

            if (scope === null || !wanted(page) || hasErrors(page)) {
                return;
            }

            const key = pageKey(page.url);

            if (partial) {
                // A deferred prop or a partial reload: fold it into the copy
                // of the same page. Merge props carry a slice, not the whole
                // list, so those keep the copy's own value.
                const kept = await store.get(key);

                if (kept === undefined || kept.page.component !== page.component) {
                    return;
                }

                const sliced = new Set([
                    ...(page.mergeProps ?? []),
                    ...(page.prependProps ?? []),
                    ...(page.deepMergeProps ?? []),
                ]);
                const props = Object.fromEntries(
                    Object.entries(page.props).filter(([name]) => name !== 'errors' && !sliced.has(name)),
                );

                await store.put(key, { ...kept, page: { ...kept.page, props: { ...kept.page.props, ...props } } });

                return;
            }

            await store.put(key, {
                key,
                page: plain(page),
                savedAt: new Date(now()).toISOString(),
                scope,
                version,
            });
            await trim();
        });

    const trim = async (): Promise<void> => {
        const kept = await store.all();
        const oldest = kept
            .filter((entry) => now() - Date.parse(entry.savedAt) <= maxAge)
            .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
            .slice(maxEntries);
        const expired = kept.filter((entry) => now() - Date.parse(entry.savedAt) > maxAge);

        for (const entry of [...oldest, ...expired]) {
            await store.delete(entry.key);
        }
    };

    const lookup = async (url: string): Promise<StoredPage | undefined> => {
        const kept = await store.get(pageKey(url));

        if (kept === undefined) {
            return undefined;
        }

        if (now() - Date.parse(kept.savedAt) > maxAge) {
            await serial(() => store.delete(kept.key));

            return undefined;
        }

        return kept;
    };

    return {
        get stale() {
            return state();
        },

        subscribe(listener) {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },

        list: () => store.all(),

        async clear() {
            await serial(wipe);
            notify();
        },

        wrap(client) {
            return {
                async request(config: HttpRequestLike): Promise<HttpResponseLike> {
                    const get = config.method.toUpperCase() === 'GET';
                    const inertia = requestHeader(config, 'X-Inertia') !== undefined;
                    const prefetch = requestHeader(config, 'Purpose') === 'prefetch';
                    const partial = requestHeader(config, 'X-Inertia-Partial-Component') !== undefined;

                    if (!inertia) {
                        return client.request(config);
                    }

                    let response: HttpResponseLike;

                    try {
                        response = await client.request(config);
                    } catch (error) {
                        if (!get || prefetch || !isNetworkError(error)) {
                            throw error;
                        }

                        const kept = await lookup(config.url).catch(() => undefined);

                        if (kept === undefined) {
                            throw error;
                        }

                        served.set(kept.key, kept.savedAt);

                        return {
                            status: 200,
                            headers: {
                                'x-inertia': 'true',
                                'content-type': 'application/json',
                                'x-inertia-unplugged-stale': kept.savedAt,
                            },
                            data: JSON.stringify(servable(kept.page)),
                        };
                    }

                    const page = prefetch ? null : pageOf(response);

                    if (page !== null) {
                        if (!partial) {
                            served.delete(pageKey(page.url));
                        }

                        // Keeping a copy must never fail the visit.
                        await remember(page, partial).catch(() => undefined);
                    }

                    return response;
                },
            };
        },
    };
}

function hasErrors(page: InertiaPage): boolean {
    const errors = page.props.errors;

    return typeof errors === 'object' && errors !== null && Object.keys(errors).length > 0;
}

/** A JSON copy: IndexedDB refuses functions and Vue proxies. */
function plain(page: InertiaPage): InertiaPage {
    return JSON.parse(JSON.stringify(page)) as InertiaPage;
}

/**
 * The copy as a visit should see it: complete as it stands. Deferred props
 * were folded in when they arrived, so announcing them again would send
 * requests that can only fail; merge props would append the copy to itself.
 */
function servable(page: InertiaPage): InertiaPage {
    const {
        deferredProps: _deferred,
        mergeProps: _merge,
        prependProps: _prepend,
        deepMergeProps: _deep,
        matchPropsOn: _match,
        ...rest
    } = page;

    return { ...rest, props: { ...rest.props, errors: {} } };
}

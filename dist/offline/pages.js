import { currentPage, onPage } from './current-page.js';
import { isNetworkError, pageKey, pageOf, requestHeader, } from './http.js';
import { deviceStore } from './storage.js';
const DAY = 24 * 60 * 60 * 1000;
export function storedPages(options) {
    const store = options.store ?? deviceStore('inertia-unplugged:pages');
    const now = options.now ?? Date.now;
    const maxAge = options.maxAge ?? 7 * DAY;
    const maxEntries = options.maxEntries ?? 50;
    const listeners = new Set();
    /** URLs whose copy on screen came from the device, with when it was saved. */
    const served = new Map();
    /** The scope and version of what is kept; `undefined` until first read. */
    let known;
    /** Writes run one after another, so a clear can't race a put. */
    let writing = Promise.resolve();
    const wanted = (page) => typeof options.keep === 'function'
        ? options.keep(page)
        : options.keep.some((rule) => typeof rule === 'string' ? rule === page.component : rule.test(page.component));
    const scopeOf = (page) => {
        if (options.scope === undefined) {
            return '';
        }
        const scope = options.scope(page);
        return scope === null || scope === undefined ? null : String(scope);
    };
    const notify = () => {
        const stale = state();
        for (const listener of listeners) {
            listener(stale);
        }
    };
    const state = () => {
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
    const serial = (work) => {
        const next = writing.then(work, work);
        writing = next.catch(() => undefined);
        return next;
    };
    const wipe = async () => {
        await store.clear();
        served.clear();
        known = undefined;
    };
    /** Keep `page` if it is wanted, after clearing what a new scope or version invalidates. */
    const remember = (page, partial) => serial(async () => {
        const scope = scopeOf(page);
        const version = page.version ?? null;
        if (known === undefined) {
            const kept = await store.all();
            known = kept.length === 0 ? { scope, version } : { scope: kept[0].scope, version: kept[0].version };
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
            const props = Object.fromEntries(Object.entries(page.props).filter(([name]) => name !== 'errors' && !sliced.has(name)));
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
    const trim = async () => {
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
    const lookup = async (url) => {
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
                async request(config) {
                    const get = config.method.toUpperCase() === 'GET';
                    const inertia = requestHeader(config, 'X-Inertia') !== undefined;
                    const prefetch = requestHeader(config, 'Purpose') === 'prefetch';
                    const partial = requestHeader(config, 'X-Inertia-Partial-Component') !== undefined;
                    if (!inertia) {
                        return client.request(config);
                    }
                    let response;
                    try {
                        response = await client.request(config);
                    }
                    catch (error) {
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
function hasErrors(page) {
    const errors = page.props.errors;
    return typeof errors === 'object' && errors !== null && Object.keys(errors).length > 0;
}
/** A JSON copy: IndexedDB refuses functions and Vue proxies. */
function plain(page) {
    return JSON.parse(JSON.stringify(page));
}
/**
 * The copy as a visit should see it: complete as it stands. Deferred props
 * were folded in when they arrived, so announcing them again would send
 * requests that can only fail; merge props would append the copy to itself.
 */
function servable(page) {
    const { deferredProps: _deferred, mergeProps: _merge, prependProps: _prepend, deepMergeProps: _deep, matchPropsOn: _match, ...rest } = page;
    return { ...rest, props: { ...rest.props, errors: {} } };
}

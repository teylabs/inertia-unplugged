/**
 * A minimal service worker for an Inertia app's SHELL: the HTML that boots
 * it, and the JS and CSS that HTML loads. Nothing more, deliberately.
 *
 * ```ts
 * // sw.ts, bundled to /sw.js
 * import { serveAppShell } from '@teylabs/inertia-unplugged/service-worker'
 *
 * serveAppShell(self, { version: import.meta.env.VITE_BUILD_ID })
 * ```
 *
 * ## What it caches
 *
 * - The shell (`/` by default) on install, and every same-origin script,
 *   stylesheet, module preload, icon and manifest that shell's HTML links.
 *   Reading the links out of the shell is what makes this zero-config for a
 *   Vite build: the hashed file names are already in the HTML, so there is
 *   no build manifest to wire in.
 * - Anything under an `assets` prefix, the first time it is fetched. Content
 *   hashed files never change under the same name, so they are served from
 *   the cache first. That also picks up lazily loaded page chunks, which are
 *   not in the shell's HTML, once a page has been visited online.
 *
 * ## What it deliberately does NOT cache
 *
 * - **Inertia requests** (anything with an `X-Inertia` header). Those carry
 *   one person's data, and serving a stale copy without saying so is how an
 *   offline layer loses trust. Offline reads of visited pages are their own
 *   feature, with their own rules about staleness and sign-out.
 * - **Server-rendered navigations.** A navigation goes to the network first.
 *   Only when the network fails does it fall back to the cached copy of that
 *   exact URL if it is the shell, then to the shell itself. For an app on
 *   local pages the shell IS the app, so this is a full offline boot. For a
 *   server-rendered app, point `shell` at a page that boots without server
 *   data, such as an `/offline` page.
 * - **Other static files** (images, fonts, the manifest) are not cached as
 *   they load. They go to the network, and answer from the cache only when
 *   the network fails and install already cached them, which is how the
 *   shell's own icon still shows offline.
 * - **Anything not GET, or cross-origin.** Passed straight through.
 *
 * ## Updating
 *
 * Bump `version` on every deploy. The new worker installs alongside the old
 * one and waits; once every tab of the old version has closed it activates
 * and deletes the caches of earlier versions. It does not `skipWaiting()`:
 * taking over a running tab would delete the hashed chunks that tab may
 * still lazily load.
 */

export interface AppShellOptions {
    /** Names this deploy's cache. Change it whenever the assets change. */
    version: string;
    /** The URL that boots the app with no server data. Default `/`. */
    shell?: string;
    /** Extra same-origin URLs to cache on install, such as an icon. */
    precache?: string[];
    /**
     * Path prefixes (or patterns) of immutable, content-hashed files to serve
     * cache-first. Default: Vite's `/assets/` and Laravel Vite's
     * `/build/assets/`.
     */
    assets?: (string | RegExp)[];
    /** Prefix of every cache this worker owns. Default `inertia-unplugged`. */
    cacheName?: string;
}

/**
 * The parts of `ServiceWorkerGlobalScope` this uses. A parameter, rather
 * than the global `self`, so the strategy is testable in node.
 */
export interface ShellScope {
    location: { origin: string };
    caches: CacheStorage;
    fetch(request: Request | string): Promise<Response>;
    clients?: { claim(): Promise<void> };
    addEventListener(type: string, listener: (event: Event) => void): void;
}

interface ExtendableEventLike {
    waitUntil(promise: Promise<unknown>): void;
}

interface FetchEventLike extends ExtendableEventLike {
    request: Request;
    respondWith(response: Promise<Response>): void;
}

const DEFAULT_ASSETS = ['/assets/', '/build/assets/'];

const STATIC_DESTINATIONS = new Set([
    'image',
    'style',
    'script',
    'font',
    'manifest',
]);

/** Install the shell strategy on a service worker scope (normally `self`). */
export function serveAppShell(scope: ShellScope, options: AppShellOptions): void {
    const shell = appShell(scope, options);

    scope.addEventListener('install', (event) => {
        (event as unknown as ExtendableEventLike).waitUntil(shell.install());
    });

    scope.addEventListener('activate', (event) => {
        (event as unknown as ExtendableEventLike).waitUntil(shell.activate());
    });

    scope.addEventListener('fetch', (raw) => {
        const event = raw as unknown as FetchEventLike;
        const response = shell.respond(event.request);

        if (response !== null) {
            event.respondWith(response);
        }
    });
}

/** The strategy itself, without the event wiring. */
export interface AppShell {
    /** This deploy's cache name. */
    readonly cacheName: string;
    install(): Promise<void>;
    activate(): Promise<void>;
    /** A response for `request`, or `null` to let the browser handle it. */
    respond(request: Request): Promise<Response> | null;
}

export function appShell(scope: ShellScope, options: AppShellOptions): AppShell {
    const prefix = options.cacheName ?? 'inertia-unplugged';
    const cacheName = `${prefix}-${options.version}`;
    const origin = scope.location.origin;
    const shellUrl = new URL(options.shell ?? '/', origin).href;
    const precache = (options.precache ?? []).map(
        (url) => new URL(url, origin).href,
    );
    const assets = options.assets ?? DEFAULT_ASSETS;

    const isAsset = (url: URL): boolean =>
        precache.includes(url.href) ||
        assets.some((asset) =>
            typeof asset === 'string'
                ? url.pathname.startsWith(asset)
                : asset.test(url.pathname),
        );

    async function cacheFirst(request: Request): Promise<Response> {
        const cache = await scope.caches.open(cacheName);
        const cached = await cache.match(request);

        if (cached !== undefined) {
            return cached;
        }

        const response = await scope.fetch(request);

        if (response.ok) {
            await cache.put(request, response.clone());
        }

        return response;
    }

    async function networkThenCache(request: Request): Promise<Response> {
        try {
            return await scope.fetch(request);
        } catch (error) {
            const cached = await (await scope.caches.open(cacheName)).match(request);

            if (cached !== undefined) {
                return cached;
            }

            throw error;
        }
    }

    async function navigate(request: Request): Promise<Response> {
        const cache = await scope.caches.open(cacheName);

        try {
            const response = await scope.fetch(request);

            // Keep the cached shell as fresh as the last online visit to it.
            if (response.ok && stripSearch(request.url) === shellUrl) {
                await cache.put(shellUrl, response.clone());
            }

            return response;
        } catch (error) {
            const fallback = await cache.match(shellUrl);

            if (fallback !== undefined) {
                return fallback;
            }

            throw error;
        }
    }

    return {
        cacheName,

        async install() {
            const cache = await scope.caches.open(cacheName);
            const response = await scope.fetch(shellUrl);

            if (!response.ok) {
                throw new Error(
                    `inertia-unplugged: the shell ${shellUrl} answered ${String(response.status)}, so there is nothing to boot offline`,
                );
            }

            const html = await response.clone().text();

            await cache.put(shellUrl, response);
            await cache.addAll(
                unique([...shellAssetUrls(html, shellUrl, origin), ...precache]),
            );
        },

        async activate() {
            for (const key of await scope.caches.keys()) {
                if (key.startsWith(`${prefix}-`) && key !== cacheName) {
                    await scope.caches.delete(key);
                }
            }

            await scope.clients?.claim();
        },

        respond(request) {
            if (request.method !== 'GET') {
                return null;
            }

            const url = new URL(request.url);

            if (url.origin !== origin || request.headers.has('X-Inertia')) {
                return null;
            }

            if (request.mode === 'navigate') {
                return navigate(request);
            }

            if (isAsset(url)) {
                return cacheFirst(request);
            }

            /*
             * Any other static file the page loads (the shell's icon, an
             * image, a font) goes to the network as usual, but answers from
             * the cache when the network fails and install cached it. This
             * never ADDS to the cache, so it cannot serve stale data it was
             * not told to keep.
             */
            return STATIC_DESTINATIONS.has(request.destination)
                ? networkThenCache(request)
                : null;
        },
    };
}

/**
 * The same-origin files a shell's HTML loads: script `src`s, and the `href`s
 * of stylesheets, module preloads, preloads, icons and the manifest.
 *
 * A regular expression over HTML, on purpose: a service worker has no
 * `DOMParser`, and the input is a page the app's own build wrote, not
 * arbitrary markup. Anything it misses is still cached on first use if it is
 * under an `assets` prefix.
 */
export function shellAssetUrls(
    html: string,
    shellUrl: string,
    origin: string,
): string[] {
    const urls: string[] = [];

    for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
        const isScript = /^<script/i.test(tag);
        const rel = attribute(tag, 'rel')?.toLowerCase() ?? '';
        const target = isScript ? attribute(tag, 'src') : attribute(tag, 'href');

        if (target === undefined) {
            continue;
        }

        if (
            !isScript &&
            !/\b(stylesheet|modulepreload|preload|icon|apple-touch-icon|manifest)\b/.test(
                rel,
            )
        ) {
            continue;
        }

        const url = new URL(target, shellUrl);

        if (url.origin === origin) {
            urls.push(url.href);
        }
    }

    return unique(urls);
}

function attribute(tag: string, name: string): string | undefined {
    const match = new RegExp(
        `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
        'i',
    ).exec(tag);

    return match === null ? undefined : (match[1] ?? match[2] ?? match[3]);
}

function stripSearch(url: string): string {
    const parsed = new URL(url);

    parsed.search = '';
    parsed.hash = '';

    return parsed.href;
}

function unique(values: string[]): string[] {
    return [...new Set(values)];
}

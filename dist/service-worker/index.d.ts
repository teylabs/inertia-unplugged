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
    location: {
        origin: string;
    };
    caches: CacheStorage;
    fetch(request: Request | string): Promise<Response>;
    clients?: {
        claim(): Promise<void>;
    };
    addEventListener(type: string, listener: (event: Event) => void): void;
}
/** Install the shell strategy on a service worker scope (normally `self`). */
export declare function serveAppShell(scope: ShellScope, options: AppShellOptions): void;
/** The strategy itself, without the event wiring. */
export interface AppShell {
    /** This deploy's cache name. */
    readonly cacheName: string;
    install(): Promise<void>;
    activate(): Promise<void>;
    /** A response for `request`, or `null` to let the browser handle it. */
    respond(request: Request): Promise<Response> | null;
}
export declare function appShell(scope: ShellScope, options: AppShellOptions): AppShell;
/**
 * The same-origin files a shell's HTML loads: script `src`s, and the `href`s
 * of stylesheets, module preloads, preloads, icons and the manifest.
 *
 * A regular expression over HTML, on purpose: a service worker has no
 * `DOMParser`, and the input is a page the app's own build wrote, not
 * arbitrary markup. Anything it misses is still cached on first use if it is
 * under an `assets` prefix.
 */
export declare function shellAssetUrls(html: string, shellUrl: string, origin: string): string[];

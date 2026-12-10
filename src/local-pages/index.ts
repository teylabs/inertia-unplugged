/**
 * Local pages — the Inertia SERVER protocol, implemented in the browser.
 *
 * Every community Inertia adapter (Rails, Django, Go, Symfony, WordPress…)
 * implements this protocol on a server. This one implements it on the client,
 * over a local store, so an Inertia app can run with no backend at all — not
 * a cached copy of one, and not a mock. The pages, the props and the links
 * are the real thing.
 *
 * ```ts
 * import { createInertiaApp } from '@inertiajs/vue3'
 * import { LocalRouter, LocalHttpClient, asHttpClient, initialPage, pages, redirect } from '@teylabs/inertia-unplugged'
 *
 * const page = pages<AppPages>()   // AppPages is GENERATED — see `codegen.ts`
 *
 * const routes = new LocalRouter()
 *     .get('/app/posts', async () => page('App/Posts/Index', await postIndex()))
 *     .post('/app/posts', async ({ body }) => {
 *         const post = await createPost(body)
 *         return redirect(`/app/posts/${post.id}/edit`)
 *     })
 *
 * const client = new LocalHttpClient({ router: routes, version: BUILD_ID })
 *
 * await createInertiaApp({
 *     // The cold load: the initial page, fetched locally before anything mounts.
 *     page: await initialPage(client, location.pathname + location.search),
 *     http: asHttpClient(client),
 *     resolve: …,
 * })
 * ```
 *
 * `asHttpClient()` and `initialPage()` are the whole of the `@inertiajs/core`
 * seam, and they live in `core.ts` with the reasoning — a consumer should
 * never need a cast of its own to install this client.
 *
 * ⚠ The props a handler returns MUST match the page's declared prop type. A
 * malformed payload does not degrade — it throws inside the page, and Vue
 * then cannot unmount the broken tree, so every subsequent navigation fails
 * until a reload. In a local-first app that is someone's data sitting in a
 * dead tab.
 *
 * That is now a COMPILE error rather than a convention: `pages<TPages>()`
 * binds `page()` to a generated component-to-props map, so a handler cannot
 * name one page and send another's props. See `pages.ts` for the map and
 * `codegen.ts` for where it comes from.
 *
 * Underneath it is a runtime envelope guard: a handler that returns nothing,
 * throws, or produces a page object with no component fails the VISIT with a
 * `LocalProtocolError` rather than rendering garbage — see `error.ts` for
 * what it does and does not catch. It is a floor, not a type checker, and it
 * is still what catches the one caller the map cannot reach (`onMiss`).
 *
 * Which v3 prop features this speaks, and which it deliberately does not,
 * is written down on `LocalHttpClient` in `client.ts`.
 *
 * Status: experimental. It began inside a production app's offline tier and
 * was extracted here unchanged in behaviour.
 */

export {
    LocalHttpClient,
    headerValue,
    type LocalClientOptions,
} from './client.js';
export { asHttpClient, initialPage, toCorePage } from './core.js';
export {
    LocalProtocolError,
    assertLocalResult,
    assertPageEnvelope,
} from './error.js';
export {
    LocalProp,
    deepMerge,
    defer,
    merge,
    noMetadata,
    type PropMetadata,
    type PropValue,
} from './props.js';
export {
    pages,
    type ComponentProps,
    type PageFactory,
    type PageMap,
    type PageProps,
} from './pages.js';
export { LocalRouter, matchPattern } from './router.js';
export type {
    InertiaPage,
    LocalContext,
    LocalHandler,
    LocalRequestConfig,
    LocalResponse,
    LocalResult,
    LocalRoute,
} from './types.js';

import type { LocalResult } from './types.js';

/*
 * ## Closed: `page()` is keyed on a GENERATED page map
 *
 * The seam that used to sit here — `page(component, props)` taking
 * `Record<string, unknown>`, so nothing linked a handler to the component it
 * named — is closed, on the one condition that makes closing it worth
 * anything: the map is generated from the page components, not written by
 * hand.
 *
 * A hand-written map would have been a THIRD declaration of the same shape,
 * free to drift from both the page's `defineProps` and the view model. The
 * generated one states no shapes at all. It maps a name to
 * `ComponentProps<typeof ThatComponent>` and lets the compiler read the rest
 * off the component, so the only thing it can be wrong about is which files
 * exist — and a test re-runs the generator to catch that.
 *
 * `pages()` and the map types live in `pages.ts`; the generator in
 * `codegen.ts`. There is no unkeyed `page()` any more, deliberately: leaving
 * one exported would let every new handler opt out by importing the other
 * name, which is the same seam with a longer identifier.
 */

/** Redirect, as a server would after a write. The client follows it. */
export function redirect(url: string): LocalResult {
    return { kind: 'redirect', url };
}

/**
 * Fail validation: back to where the request came from, carrying `errors`.
 * `back` defaults to the `Referer` the request was made with.
 */
export function errors(
    errors: Record<string, string>,
    back: string | null = null,
): LocalResult {
    return { kind: 'errors', errors, back };
}

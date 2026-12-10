import type { LocalRouter } from './router.js';
import type { LocalRequestConfig, LocalResponse, LocalResult } from './types.js';
export interface LocalClientOptions {
    router: LocalRouter;
    /**
     * The asset version. Inertia compares this to the version it booted with
     * and hard-reloads on a mismatch — which for a local tier means the app
     * was redeployed under a running tab. Keep it stable across a session.
     */
    version?: string | null;
    /** Where a request lands when nothing matches. Defaults to throwing. */
    onMiss?: (config: LocalRequestConfig) => LocalResult | null;
}
/**
 * An Inertia HTTP client that never makes an HTTP request.
 *
 * ## What this is
 *
 * `@inertiajs/core` exposes `http.setClient()`, which accepts any object with
 * a `request` method and uses it for EVERY Inertia request. So `<Link>`,
 * `useForm` and `router.post/put/delete` all funnel through here, and the
 * pages themselves need no changes at all — they cannot tell the difference.
 *
 * This is a server-side Inertia adapter whose runtime happens to be a
 * browser. Every community adapter — Rails, Django, Go, Symfony — implements
 * the same protocol on a server; this one implements it on the client, over
 * a local store.
 *
 * ## ⚠ ONE COPY OF @inertiajs/core, OR THIS SILENTLY DOES NOTHING
 *
 * `setClient()` assigns a MODULE-LEVEL variable inside the core package. If
 * this code resolves a different copy of `@inertiajs/core` than the app does
 * — easy to do with `npm link` or a `file:` dependency — the client is
 * installed on the wrong instance, every request goes over the network, and
 * nothing errors. Declare `@inertiajs/core` as a peer dependency and dedupe
 * it in the bundler.
 *
 * ## What IS implemented
 *
 * Page responses, redirects (followed internally, as a browser follows a
 * 303), validation errors, asset versioning, partial reloads, **deferred
 * props** and **merge props**. See `props.ts` for how a handler declares
 * the last two.
 *
 * ## What is NOT implemented, and why
 *
 * These are judgement calls, not gaps waiting to be filled. Read the reason
 * before implementing one — the reason is the deliverable.
 *
 * - **Once props.** Their purpose is to avoid re-sending data that is
 *   expensive or large *over the wire*. There is no wire. A handler that
 *   wants to avoid recomputing something memoises it, in-process, with no
 *   `onceProps` bookkeeping and no cross-page forget-and-refetch rule to
 *   reason about. Implementing them here would buy a cache the local tier
 *   already has, plus an invalidation problem it does not.
 *
 * - **Infinite scroll.** It needs `scrollProps` — a paginator cursor —
 *   and the local store has no paginator to describe. Inventing one would
 *   be inventing the query layer's API from the wrong side of it. A local
 *   store usually holds one person's own data on one device, so the case
 *   for it is speculative; the merge props it builds on ARE here, so the day a
 *   local paginator exists this is a small addition rather than a rewrite.
 *
 * - **Optional props** (`Inertia::optional()`). Deferred props minus the
 *   announcement; the same machinery, left out to keep this change one
 *   reviewable thing. Cheap to add when a handler wants one.
 *
 * - **Rescued deferred props** (`rescue: true`, `rescuedProps`). A local
 *   resolver that throws currently fails the whole follow-up request, which
 *   is loud and recoverable but coarser than the spec's per-prop rescue.
 *
 * ⚠ Note that pages using `<Deferred>` work here whether or not a handler
 * defers anything: the component renders its children as soon as the props
 * are defined, so an eagerly resolved prop simply never shows the fallback.
 * Deferring locally is a perceived-performance choice over a slow IndexedDB
 * read, not a compatibility requirement.
 */
export declare class LocalHttpClient {
    private readonly options;
    constructor(options: LocalClientOptions);
    /**
     * The asset version this client answers with. Public because the cold
     * load in `core.ts` sends it as `X-Inertia-Version`, exactly as a later
     * navigation does.
     */
    get version(): string | null;
    request(config: LocalRequestConfig): Promise<LocalResponse>;
    /**
     * Turn a handler's result into the response shape the core expects:
     * `{ status, data, headers }`, where `data` may be the page OBJECT —
     * `getDataFromResponse()` passes a non-string straight through, so there
     * is no reason to serialise and immediately reparse.
     */
    private toResponse;
    /**
     * Select, resolve and label the props for one page response.
     *
     * Order matters and follows the spec's prop evaluation model: the
     * partial-reload filter decides WHICH props are eligible, and only then
     * is anything resolved. Filtering afterwards would run the very work a
     * partial reload exists to avoid.
     */
    private resolveProps;
    /**
     * Partial reloads, honoured rather than ignored.
     *
     * `router.reload({ only: [...] })` sends `X-Inertia-Partial-Data`, and
     * `{ except: [...] }` sends `X-Inertia-Partial-Except`; both come with
     * `X-Inertia-Partial-Component`. Returning every prop anyway would still
     * RENDER correctly, which is exactly why ignoring this would go
     * unnoticed — and would quietly discard the reason anyone reached for a
     * partial reload.
     *
     * The component guard matters: a partial is only valid against the
     * component it was requested for, and honouring it blindly would strip
     * props a different page needs.
     */
    private partialSelection;
    /**
     * Run a handler or a prop resolver, and re-throw anything it throws as a
     * named error that says which route and which prop produced it.
     *
     * The rejection itself is the recovery: Inertia treats a failed request
     * as a failed visit, leaving the current page mounted and usable. What
     * is added here is only diagnosability — the original error rides along
     * as `cause`.
     */
    private guard;
}
/**
 * One header, read as a header.
 *
 * `LocalRequestConfig.headers` is `Record<string, unknown>` because the core's
 * is — see the note on that type. Every header this client reads is compared
 * against a string, so a primitive is coerced the way a wire protocol would
 * coerce it (`false` becomes `'false'`) rather than being trusted to be a
 * string already.
 *
 * Everything else reads as ABSENT: `null` and `undefined` because a header set
 * to nothing was not sent, and an object or array because `'[object Object]'`
 * is not a header value anyone meant — it could only ever fail a comparison,
 * and failing it as "not sent" is the same answer with a clearer shape.
 *
 * ⚠ Names are matched EXACTLY, not case-insensitively, which is what the core
 * does when it sets them. A handler inventing its own casing will not match.
 */
export declare function headerValue(config: LocalRequestConfig, name: string): string | undefined;

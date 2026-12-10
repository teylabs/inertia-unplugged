import {
    LocalProtocolError,
    assertLocalResult,
    assertPageEnvelope,
} from './error.js';
import { LocalProp, noMetadata, type PropMetadata } from './props.js';
import type { LocalRouter } from './router.js';
import type {
    InertiaPage,
    LocalContext,
    LocalRequestConfig,
    LocalResponse,
    LocalResult,
} from './types.js';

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

/** The partial-reload selection a request asked for, if any. */
interface PartialSelection {
    active: boolean;
    keep: string[];
    drop: string[];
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
export class LocalHttpClient {
    constructor(private readonly options: LocalClientOptions) {}

    /**
     * The asset version this client answers with. Public because the cold
     * load in `core.ts` sends it as `X-Inertia-Version`, exactly as a later
     * navigation does.
     */
    get version(): string | null {
        return this.options.version ?? null;
    }

    async request(config: LocalRequestConfig): Promise<LocalResponse> {
        const url = new URL(config.url, 'http://local');

        /*
         * Asset-version mismatch. The spec answers this with a 409 carrying
         * `X-Inertia-Location` and NO `X-Inertia` header — it instructs the
         * client to navigate rather than render. Locally that means the app
         * was redeployed under a running tab, which is exactly when stale
         * handlers start returning shapes the new pages cannot read.
         *
         * ⚠ GET only. A non-GET never receives a mismatch 409, because
         * answering a write with "go and reload" would discard the write.
         * The GET redirect that follows one still may.
         */
        const claimed = headerValue(config, 'X-Inertia-Version');
        const current = this.version;

        if (
            config.method.toUpperCase() === 'GET' &&
            claimed !== undefined &&
            current !== null &&
            claimed !== current
        ) {
            return {
                status: 409,
                headers: {
                    'x-inertia-location': config.url,
                    'x-inertia-version': current,
                },
                data: '',
            };
        }

        const match = this.options.router.match(config.method, url.pathname);

        if (match === null) {
            const fallback = this.options.onMiss?.(config) ?? null;

            if (fallback === null) {
                throw new LocalProtocolError(
                    `no handler for ${config.method.toUpperCase()} ${url.pathname}`,
                    { method: config.method.toUpperCase(), url: config.url },
                );
            }

            assertLocalResult(fallback, config);

            return this.toResponse(fallback, config, url);
        }

        const context: LocalContext = {
            params: match.params,
            query: url.searchParams,
            body: normaliseBody(config.data),
            url: config.url,
            method: config.method.toUpperCase(),
        };

        const result = await this.guard(
            () => match.handler(context),
            `the handler for ${context.method} ${config.url} threw`,
            config,
        );

        /*
         * A handler that forgot to `return` hands back `undefined`, which
         * would otherwise surface much further along with no mention of the
         * route responsible for it.
         */
        assertLocalResult(result, config);

        return this.toResponse(result, config, url);
    }

    /**
     * Turn a handler's result into the response shape the core expects:
     * `{ status, data, headers }`, where `data` may be the page OBJECT —
     * `getDataFromResponse()` passes a non-string straight through, so there
     * is no reason to serialise and immediately reparse.
     */
    private async toResponse(
        result: LocalResult,
        config: LocalRequestConfig,
        url: URL,
    ): Promise<LocalResponse> {
        if (result.kind === 'redirect') {
            // A real server answers a write with 303 and the browser follows
            // it transparently, so Inertia only ever sees the destination.
            // Following it here keeps that true and means handlers can be
            // written exactly as their server counterparts are.
            return this.request({
                method: 'GET',
                url: result.url,
                headers: config.headers,
            });
        }

        if (result.kind === 'errors') {
            // Validation failures are the destination page again, carrying
            // `errors` — which is what Laravel's redirect-back-with-errors
            // produces by the time Inertia sees it.
            const back =
                result.back ?? headerValue(config, 'Referer') ?? config.url;
            const response = await this.request({
                method: 'GET',
                url: back,
                headers: config.headers,
            });

            // The page back may itself be a control response — a 409 after
            // the version moved under a write. Pass it through untouched
            // rather than casting a header-only answer into a page.
            if (typeof response.data === 'string') {
                return response;
            }

            return {
                ...response,
                data: {
                    ...response.data,
                    props: { ...response.data.props, errors: result.errors },
                },
            };
        }

        const { props, metadata } = await this.resolveProps(result, config);

        const page: InertiaPage = {
            component: result.component,
            // ⚠ `errors` DEFAULTS TO `{}` — the page object spec says so
            // explicitly. Omitting it hands pages `undefined` where they
            // expect an object, which breaks on first read rather than
            // on first error.
            props: { errors: {}, ...props },
            url: url.pathname + url.search,
            version: this.options.version ?? null,
            ...emit(metadata),
        };

        // The last thing that happens before Inertia is allowed to render:
        // a bad envelope must fail the VISIT, not the page tree.
        assertPageEnvelope(page, config);

        return {
            status: 200,
            headers: {
                'x-inertia': 'true',
                'content-type': 'application/json',
                // Spec: lets a cache tell an HTML response from a JSON one.
                vary: 'X-Inertia',
            },
            data: page,
        };
    }

    /**
     * Select, resolve and label the props for one page response.
     *
     * Order matters and follows the spec's prop evaluation model: the
     * partial-reload filter decides WHICH props are eligible, and only then
     * is anything resolved. Filtering afterwards would run the very work a
     * partial reload exists to avoid.
     */
    private async resolveProps(
        result: Extract<LocalResult, { kind: 'page' }>,
        config: LocalRequestConfig,
    ): Promise<{ props: Record<string, unknown>; metadata: PropMetadata }> {
        const metadata = noMetadata();
        const partial = this.partialSelection(result.component, config);

        const selected = Object.entries(result.props).filter(([key]) =>
            includes(partial, key),
        );

        const resolved = await Promise.all(
            selected.map(async ([key, value]) => {
                if (!(value instanceof LocalProp)) {
                    return [key, value] as const;
                }

                /*
                 * A deferred prop is announced, not resolved, on a full
                 * visit. On a partial reload it has been explicitly asked
                 * for, so it resolves and announces nothing — `deferredProps`
                 * is a full-visit field, and re-announcing it would leave
                 * the client waiting for a request it already made.
                 */
                if (value.isDeferred() && !partial.active) {
                    const group = value.group();

                    metadata.deferredProps[group] =
                        metadata.deferredProps[group] ?? [];
                    metadata.deferredProps[group].push(key);

                    return null;
                }

                value.contribute(key, metadata);

                return [
                    key,
                    await this.guard(
                        () => value.resolve(),
                        `resolving the prop "${key}" for ${result.component} threw`,
                        config,
                    ),
                ] as const;
            }),
        );

        return {
            props: Object.fromEntries(
                resolved.filter((entry) => entry !== null),
            ),
            metadata,
        };
    }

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
    private partialSelection(
        component: string,
        config: LocalRequestConfig,
    ): PartialSelection {
        const only = headerValue(config, 'X-Inertia-Partial-Data');
        const except = headerValue(config, 'X-Inertia-Partial-Except');
        const forComponent = headerValue(config, 'X-Inertia-Partial-Component');

        if ((!only && !except) || forComponent !== component) {
            return { active: false, keep: [], drop: [] };
        }

        return { active: true, keep: list(only), drop: list(except) };
    }

    /**
     * Run a handler or a prop resolver, and re-throw anything it throws as a
     * named error that says which route and which prop produced it.
     *
     * The rejection itself is the recovery: Inertia treats a failed request
     * as a failed visit, leaving the current page mounted and usable. What
     * is added here is only diagnosability — the original error rides along
     * as `cause`.
     */
    private async guard<T>(
        run: () => T | Promise<T>,
        message: string,
        config: LocalRequestConfig,
    ): Promise<T> {
        try {
            return await run();
        } catch (cause) {
            if (cause instanceof LocalProtocolError) {
                throw cause;
            }

            throw new LocalProtocolError(
                message,
                {
                    method: config.method.toUpperCase(),
                    url: config.url,
                },
                { cause },
            );
        }
    }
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
export function headerValue(
    config: LocalRequestConfig,
    name: string,
): string | undefined {
    const value = config.headers?.[name];

    if (typeof value === 'string') {
        return value;
    }

    if (
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        typeof value === 'bigint'
    ) {
        return String(value);
    }

    return undefined;
}

/**
 * `X-Inertia-Partial-Data` narrows first, then `X-Inertia-Partial-Except`
 * is removed from what is left, so a prop named in both is excluded.
 *
 * `errors` is an ALWAYS prop and is added after this filter runs, which is
 * what keeps it immune to both lists.
 */
function includes(partial: PartialSelection, key: string): boolean {
    if (!partial.active) {
        return true;
    }

    if (partial.keep.length > 0 && !partial.keep.includes(key)) {
        return false;
    }

    return !partial.drop.includes(key);
}

/** Emit only the metadata fields that carry something. */
function emit(metadata: PropMetadata): Partial<InertiaPage> {
    const page: Partial<InertiaPage> = {};

    if (Object.keys(metadata.deferredProps).length > 0) {
        page.deferredProps = metadata.deferredProps;
    }

    if (metadata.mergeProps.length > 0) {
        page.mergeProps = metadata.mergeProps;
    }

    if (metadata.prependProps.length > 0) {
        page.prependProps = metadata.prependProps;
    }

    if (metadata.deepMergeProps.length > 0) {
        page.deepMergeProps = metadata.deepMergeProps;
    }

    if (metadata.matchPropsOn.length > 0) {
        page.matchPropsOn = metadata.matchPropsOn;
    }

    return page;
}

function list(value: string | undefined): string[] {
    return (value ?? '')
        .split(',')
        .map((key) => key.trim())
        .filter(Boolean);
}

function normaliseBody(data: unknown): Record<string, unknown> {
    if (data === null || data === undefined) {
        return {};
    }

    if (data instanceof FormData) {
        return Object.fromEntries(data.entries());
    }

    if (typeof data === 'string') {
        try {
            return JSON.parse(data) as Record<string, unknown>;
        } catch {
            return {};
        }
    }

    return typeof data === 'object' ? (data as Record<string, unknown>) : {};
}

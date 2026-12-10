/**
 * The Inertia protocol, as seen from inside the browser.
 *
 * These mirror what `@inertiajs/core` actually passes to and expects back
 * from an HTTP client. The core DOES export its own `HttpRequestConfig` and
 * `HttpResponse` (`export * from './types'`), so this is a choice, not a
 * workaround: writing the contract down is how the package stays honest
 * about which parts of it are protocol and which are one version's
 * declarations. `core.ts` is the single place that imports the core's types
 * and reconciles the two.
 *
 * Where they differ, they differ deliberately — see `LocalResponse.data`.
 */
/**
 * What `http.setClient()` hands to `request()`.
 *
 * ⚠ `headers` is `Record<string, unknown>`, matching the core's
 * `HttpRequestHeaders` exactly. It is tempting to narrow it to
 * `Record<string, string>`, and that is unsound: a parameter type is
 * contravariant, so a client that declares the narrower type is promising
 * to accept less than the core promises to send. The core really does send
 * non-strings — its own axios adapter sets `Content-Type: false` for a
 * binary body — and `visit({ headers })` passes user values through
 * untouched. Read header values with `headerValue()` in `client.ts` rather
 * than indexing this directly.
 */
export interface LocalRequestConfig {
    method: string;
    url: string;
    params?: Record<string, unknown>;
    data?: unknown;
    headers?: Record<string, unknown>;
    signal?: AbortSignal;
}
/**
 * What `request()` must resolve with.
 *
 * ⚠ `data` may be a STRING or an OBJECT. `getDataFromResponse()` in the core
 * parses a string and passes an object straight through, so a local client
 * skips the JSON round-trip and returns the page object directly.
 *
 * This is the one place the local type is WIDER than the core's, and the
 * core's `HttpResponse.data: string` is the side that is wrong — it
 * contradicts `getDataFromResponse()` in the same package. `asHttpClient()`
 * in `core.ts` owns the resulting cast, once.
 */
export interface LocalResponse {
    status: number;
    data: InertiaPage | string;
    headers: Record<string, string>;
}
/** The page object — the entire payload of the Inertia protocol. */
export interface InertiaPage {
    component: string;
    props: Record<string, unknown>;
    url: string;
    version: string | null;
    clearHistory?: boolean;
    encryptHistory?: boolean;
    /** Deferred prop keys, grouped by the request that will fetch them. */
    deferredProps?: Record<string, string[]>;
    /** Prop paths the client appends to rather than replaces. */
    mergeProps?: string[];
    /** Prop paths the client prepends to. */
    prependProps?: string[];
    /** Prop keys the client deep merges. */
    deepMergeProps?: string[];
    /** `'<propPath>.<keyField>'` entries identifying items while merging. */
    matchPropsOn?: string[];
}
/** What a handler is given. */
export interface LocalContext<TParams = Record<string, string>> {
    /** Path parameters, e.g. `{ post: '12' }` from `/posts/{post}`. */
    params: TParams;
    /** Query string parameters. */
    query: URLSearchParams;
    /** The parsed request body for POST/PUT/PATCH/DELETE. */
    body: Record<string, unknown>;
    /** The full requested URL, path and query. */
    url: string;
    method: string;
}
/**
 * What a handler returns. Deliberately a small closed set — every one of
 * these maps onto something the real server does.
 */
export type LocalResult = {
    kind: 'page';
    component: string;
    props: Record<string, unknown>;
} | {
    kind: 'redirect';
    url: string;
} | {
    kind: 'errors';
    errors: Record<string, string>;
    back: string | null;
};
export type LocalHandler<TParams = Record<string, string>> = (context: LocalContext<TParams>) => LocalResult | Promise<LocalResult>;
export interface LocalRoute {
    method: string;
    pattern: string;
    handler: LocalHandler;
}

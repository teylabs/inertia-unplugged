import type { InertiaPage } from '../local-pages/types.js';
/**
 * The HTTP client contract `@inertiajs/core` uses (`http.setClient()`),
 * written down here so the offline features stay testable without the core.
 * `data` is `unknown` on both sides: the core's XHR client answers with a
 * JSON string, a local client with the page object, and the core accepts both.
 */
export interface HttpClientLike {
    request(config: HttpRequestLike): Promise<HttpResponseLike>;
}
export interface HttpRequestLike {
    method: string;
    url: string;
    data?: unknown;
    params?: Record<string, unknown>;
    headers?: Record<string, unknown>;
    signal?: AbortSignal;
}
export interface HttpResponseLike {
    status: number;
    headers: Record<string, string>;
    data: unknown;
}
/** A header from a request config, matched without regard to case. */
export declare function requestHeader(config: HttpRequestLike, name: string): string | undefined;
/** A response header; the core's clients lower-case their names. */
export declare function responseHeader(response: HttpResponseLike, name: string): string | undefined;
/** The page object a response carries, or `null` when it carries none. */
export declare function pageOf(response: HttpResponseLike): InertiaPage | null;
/** A response body as data: JSON strings parsed, anything else as it is. */
export declare function parse(data: unknown): unknown;
export declare function isPage(value: unknown): value is InertiaPage;
/**
 * Whether an error means "the request never got an answer": the core's
 * `HttpNetworkError`, or the `TypeError` a bare `fetch` throws. Matched by
 * name rather than `instanceof`, so a second copy of the core can't hide it.
 * A response error (`HttpResponseError`, which carries `response`) is not one.
 */
export declare function isNetworkError(error: unknown): boolean;
/** Whether an error is a request the app itself cancelled. */
export declare function isCancelled(error: unknown): boolean;
/** The response an `HttpResponseError` carries, if `error` is one. */
export declare function responseOf(error: unknown): HttpResponseLike | null;
/** Path and query, the identity of a page: `https://a.test/notes/1?x=2#y` → `/notes/1?x=2`. */
export declare function pageKey(url: string): string;

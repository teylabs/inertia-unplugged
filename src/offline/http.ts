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
export function requestHeader(
    config: HttpRequestLike,
    name: string,
): string | undefined {
    const wanted = name.toLowerCase();

    for (const [key, value] of Object.entries(config.headers ?? {})) {
        if (key.toLowerCase() === wanted && value !== null && value !== undefined && typeof value !== 'object') {
            return String(value);
        }
    }

    return undefined;
}

/** A response header; the core's clients lower-case their names. */
export function responseHeader(
    response: HttpResponseLike,
    name: string,
): string | undefined {
    const wanted = name.toLowerCase();

    for (const [key, value] of Object.entries(response.headers)) {
        if (key.toLowerCase() === wanted) {
            return value;
        }
    }

    return undefined;
}

/** The page object a response carries, or `null` when it carries none. */
export function pageOf(response: HttpResponseLike): InertiaPage | null {
    if (responseHeader(response, 'x-inertia') === undefined) {
        return null;
    }

    const data = parse(response.data);

    return isPage(data) ? data : null;
}

/** A response body as data: JSON strings parsed, anything else as it is. */
export function parse(data: unknown): unknown {
    if (typeof data !== 'string') {
        return data;
    }

    try {
        return JSON.parse(data) as unknown;
    } catch {
        return data;
    }
}

export function isPage(value: unknown): value is InertiaPage {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as InertiaPage).component === 'string' &&
        typeof (value as InertiaPage).props === 'object' &&
        typeof (value as InertiaPage).url === 'string'
    );
}

/**
 * Whether an error means "the request never got an answer": the core's
 * `HttpNetworkError`, or the `TypeError` a bare `fetch` throws. Matched by
 * name rather than `instanceof`, so a second copy of the core can't hide it.
 * A response error (`HttpResponseError`, which carries `response`) is not one.
 */
export function isNetworkError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
        return false;
    }

    const name = (error as Error).name;

    return name === 'HttpNetworkError' || error instanceof TypeError;
}

/** Whether an error is a request the app itself cancelled. */
export function isCancelled(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as Error).name === 'HttpCancelledError';
}

/** The response an `HttpResponseError` carries, if `error` is one. */
export function responseOf(error: unknown): HttpResponseLike | null {
    if (typeof error === 'object' && error !== null && 'response' in error) {
        const response = (error as { response: unknown }).response;

        if (typeof response === 'object' && response !== null && 'status' in response) {
            return response as HttpResponseLike;
        }
    }

    return null;
}

/** Path and query, the identity of a page: `https://a.test/notes/1?x=2#y` → `/notes/1?x=2`. */
export function pageKey(url: string): string {
    const parsed = new URL(url, 'http://unplugged.invalid');

    return parsed.pathname + parsed.search;
}

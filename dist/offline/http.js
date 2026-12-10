/** A header from a request config, matched without regard to case. */
export function requestHeader(config, name) {
    const wanted = name.toLowerCase();
    for (const [key, value] of Object.entries(config.headers ?? {})) {
        if (key.toLowerCase() === wanted && value !== null && value !== undefined && typeof value !== 'object') {
            return String(value);
        }
    }
    return undefined;
}
/** A response header; the core's clients lower-case their names. */
export function responseHeader(response, name) {
    const wanted = name.toLowerCase();
    for (const [key, value] of Object.entries(response.headers)) {
        if (key.toLowerCase() === wanted) {
            return value;
        }
    }
    return undefined;
}
/** The page object a response carries, or `null` when it carries none. */
export function pageOf(response) {
    if (responseHeader(response, 'x-inertia') === undefined) {
        return null;
    }
    const data = parse(response.data);
    return isPage(data) ? data : null;
}
/** A response body as data: JSON strings parsed, anything else as it is. */
export function parse(data) {
    if (typeof data !== 'string') {
        return data;
    }
    try {
        return JSON.parse(data);
    }
    catch {
        return data;
    }
}
export function isPage(value) {
    return (typeof value === 'object' &&
        value !== null &&
        typeof value.component === 'string' &&
        typeof value.props === 'object' &&
        typeof value.url === 'string');
}
/**
 * Whether an error means "the request never got an answer": the core's
 * `HttpNetworkError`, or the `TypeError` a bare `fetch` throws. Matched by
 * name rather than `instanceof`, so a second copy of the core can't hide it.
 * A response error (`HttpResponseError`, which carries `response`) is not one.
 */
export function isNetworkError(error) {
    if (typeof error !== 'object' || error === null) {
        return false;
    }
    const name = error.name;
    return name === 'HttpNetworkError' || error instanceof TypeError;
}
/** Whether an error is a request the app itself cancelled. */
export function isCancelled(error) {
    return typeof error === 'object' && error !== null && error.name === 'HttpCancelledError';
}
/** The response an `HttpResponseError` carries, if `error` is one. */
export function responseOf(error) {
    if (typeof error === 'object' && error !== null && 'response' in error) {
        const response = error.response;
        if (typeof response === 'object' && response !== null && 'status' in response) {
            return response;
        }
    }
    return null;
}
/** Path and query, the identity of a page: `https://a.test/notes/1?x=2#y` → `/notes/1?x=2`. */
export function pageKey(url) {
    const parsed = new URL(url, 'http://unplugged.invalid');
    return parsed.pathname + parsed.search;
}

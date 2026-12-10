/**
 * Everything that touches `@inertiajs/core`'s OWN types, in one file.
 *
 * The rest of the package writes the protocol down for itself (`types.ts`)
 * and never imports the core. That is what makes it testable in node with no
 * Inertia app around it, and it is also what leaves two seams where the
 * local types and the core's declarations disagree. Both seams are resolved
 * here, once, with the reasoning at the resolution — not in every consumer.
 *
 * ⚠ `@inertiajs/core` is a PEER dependency, and one copy only. See the note
 * on `LocalHttpClient` about `http.setClient()` assigning a module-level
 * variable.
 */

import type { HttpClient, Page } from '@inertiajs/core';
import { LocalHttpClient } from './client.js';
import { LocalProtocolError } from './error.js';
import type { InertiaPage } from './types.js';

/**
 * The client, typed as `createInertiaApp({ http })` and `http.setClient()`
 * want it.
 *
 * ⚠ THIS IS A CAST, AND IT CANNOT BE ANYTHING ELSE. `HttpResponse.data` is
 * declared `string`, but the core's own `getDataFromResponse()` parses a
 * string and passes a non-string straight through — so an object is not
 * merely tolerated there, it is the documented path, and it is precisely
 * what lets a local client skip serialising a page object and immediately
 * reparsing it. The declaration contradicts the implementation in the same
 * package; `LocalResponse.data` describes what actually happens.
 *
 * Note what this is NOT covering any more. The request side used to need a
 * cast too, because `LocalRequestConfig.headers` was narrower than the
 * core's `HttpRequestHeaders`. That one was a real unsoundness on OUR side
 * and was fixed by widening the type, not papered over here. What is left
 * is a union narrowing — `InertiaPage | string` down to `string` — which is
 * why this asserts directly rather than going through `unknown`.
 *
 * ⚠ Report upstream: `HttpResponse.data: string` vs `getDataFromResponse()`.
 * Any custom HTTP client hits this, not just a local one.
 */
export function asHttpClient(client: LocalHttpClient): HttpClient {
    return client as HttpClient;
}

/**
 * An `InertiaPage` — what a HANDLER produces — as the core's `Page`.
 *
 * `Page` requires three fields no handler has any business returning:
 * `rescuedProps` and `flash` come from a server, and `rememberedState` is
 * the client's own. The core defaults all three at runtime, so this only
 * bites where the type is actually checked: the initial page on a cold load.
 *
 * FILLING beats casting here, deliberately. A cast would also hide the next
 * field the protocol grows; filling means the day `Page` gains a fourth
 * required field, this function stops compiling and someone decides what a
 * local tier should put there.
 *
 * `errors` defaults to `{}` for the same reason the client does it: the page
 * object spec says so, and pages read it before anything has ever failed.
 */
export function toCorePage(page: InertiaPage): Page {
    return {
        ...page,
        props: { errors: {}, ...page.props },
        rescuedProps: [],
        flash: {},
        rememberedState: {},
    };
}

/**
 * The initial page, fetched from the local client before anything mounts.
 *
 * This is the cold load, and it is the reason the package owns it rather
 * than each app rewriting it: Inertia normally takes its initial page from
 * the `data-page` attribute a SERVER rendered, and a local tier has no
 * server-rendered page object at all. `createInertiaApp({ page })` replaces
 * that DOM lookup entirely, so the first paint is already the right screen —
 * no synthesised `data-page` script tag, no mount-then-`router.push()`, and
 * therefore no flash, because nothing is mounted until this resolves.
 *
 * ⚠ The first request goes through `client.request()` — the SAME public path
 * as every later navigation. If the initial page came from a private code
 * path, a handler could be correct on navigation and wrong on load, and only
 * ever fail on someone's bookmark.
 *
 * `url` is taken whole, path AND query, because a local screen's filters
 * live in the query string exactly as a hosted one's do. It is a required
 * argument rather than read from `window.location` so the package stays
 * free of the DOM and testable outside a browser.
 */
export async function initialPage(
    client: LocalHttpClient,
    url: string,
): Promise<Page> {
    const response = await client.request({
        method: 'GET',
        url,
        headers: {
            'X-Inertia': 'true',
            ...(client.version === null
                ? {}
                : { 'X-Inertia-Version': client.version }),
        },
    });

    if (typeof response.data !== 'string') {
        return toCorePage(response.data);
    }

    /*
     * A string is still a legitimate answer from `request()`: a serialising
     * client sends JSON, and a control response — the 409 an asset-version
     * mismatch produces — carries an empty body and no page at all. The
     * second case has nowhere to fall back to here, because there is no
     * mounted app yet to fail the visit for, so it is named rather than
     * left to surface as a `JSON.parse` error on `''`.
     */
    if (response.data === '') {
        throw new LocalProtocolError(
            `the initial request answered ${response.status} with no page body — the cold load has no mounted app to fail the visit for`,
            { method: 'GET', url },
        );
    }

    return toCorePage(JSON.parse(response.data) as InertiaPage);
}

import type { InertiaPage, LocalRequestConfig, LocalResult } from './types.js';

/**
 * A payload the local adapter refuses to hand to Inertia.
 *
 * ## Why this exists — the wedge
 *
 * Verified the hard way: a handler returning a malformed payload does not
 * degrade. It throws inside the page component, Vue then cannot unmount the
 * half-rendered tree — `Cannot destructure property 'type' of 'vnode' as it
 * is null` — and EVERY subsequent navigation fails until a reload. In a
 * local-first app that is someone's data sitting in a dead tab.
 *
 * A rejected `request()` promise is the opposite: Inertia already handles a
 * failed request as a failed VISIT. The current page stays mounted, the
 * error surfaces, and the next navigation works. So the guard's whole job
 * is to turn "would render garbage" into "this visit failed", BEFORE the
 * page object reaches the core.
 *
 * ## What it does and does not catch
 *
 * It validates the ENVELOPE — that a handler returned a result at all, that
 * `component` is a non-empty string, `props` an object, `url` present. It
 * cannot validate prop SHAPES, because it has no idea what a given page
 * expects. That half of the problem belongs to the generated page map
 * (`pages.ts`), which guards the handlers at compile time.
 *
 * So this is not a type checker and must not be mistaken for one. It is the
 * floor: the gross failures — a handler that forgot to `return`, one that
 * threw, one that built a page object by hand — fail loudly and
 * recoverably instead of silently and terminally.
 */
export class LocalProtocolError extends Error {
    readonly name: string = 'LocalProtocolError';

    constructor(
        message: string,
        readonly request: { method: string; url: string },
        options?: { cause?: unknown },
    ) {
        super(`inertia-unplugged: ${message}`, options);
    }
}

/** How a request is named in an error message. */
function describe(config: LocalRequestConfig): {
    method: string;
    url: string;
} {
    return { method: config.method.toUpperCase(), url: config.url };
}

/** A one-line description of a value, for an error a human has to read. */
function typeOf(value: unknown): string {
    if (value === null) {
        return 'null';
    }

    if (Array.isArray(value)) {
        return 'an array';
    }

    return `${typeof value}`;
}

/**
 * Check that a handler returned something this adapter can act on.
 *
 * The overwhelmingly likely failure is a handler that forgot to `return`,
 * which hands back `undefined` and would otherwise blow up somewhere much
 * further along with no mention of the route responsible.
 */
export function assertLocalResult(
    result: unknown,
    config: LocalRequestConfig,
): asserts result is LocalResult {
    const where = describe(config);
    const kinds = ['page', 'redirect', 'errors'];

    if (typeof result !== 'object' || result === null) {
        throw new LocalProtocolError(
            `the handler for ${where.method} ${where.url} returned ${typeOf(result)} — handlers must return page(), redirect() or errors()`,
            where,
        );
    }

    const kind = (result as { kind?: unknown }).kind;

    if (typeof kind !== 'string' || !kinds.includes(kind)) {
        throw new LocalProtocolError(
            `the handler for ${where.method} ${where.url} returned an unknown result kind ${JSON.stringify(kind)} — expected one of ${kinds.join(', ')}`,
            where,
        );
    }

    if (kind === 'page') {
        const props = (result as { props?: unknown }).props;

        // Caught here rather than on the assembled page object, because
        // spreading an array into the props literal would quietly turn it
        // into `{ 0: …, 1: … }` and render as an empty page.
        if (
            typeof props !== 'object' ||
            props === null ||
            Array.isArray(props)
        ) {
            throw new LocalProtocolError(
                `the handler for ${where.method} ${where.url} returned props that are ${typeOf(props)}, not an object`,
                where,
            );
        }
    }
}

/**
 * Check the assembled page object before Inertia is allowed to render it.
 *
 * Deliberately the LAST thing that happens to a page object, so it also
 * covers the paths this adapter assembles itself — the redirect it follows
 * and the validation-errors page it rebuilds.
 */
export function assertPageEnvelope(
    page: InertiaPage,
    config: LocalRequestConfig,
): void {
    const where = describe(config);

    if (typeof page.component !== 'string' || page.component === '') {
        throw new LocalProtocolError(
            `${where.method} ${where.url} produced a page with no component (${typeOf(page.component)}) — Inertia cannot resolve a page to render`,
            where,
        );
    }

    if (
        typeof page.props !== 'object' ||
        page.props === null ||
        Array.isArray(page.props)
    ) {
        throw new LocalProtocolError(
            `${where.method} ${where.url} produced props that are ${typeOf(page.props)}, not an object — the page object spec requires an object`,
            where,
        );
    }

    if (typeof page.url !== 'string' || page.url === '') {
        throw new LocalProtocolError(
            `${where.method} ${where.url} produced a page with no url — history state would be written against the wrong entry`,
            where,
        );
    }
}

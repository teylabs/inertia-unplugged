import type { LocalHandler, LocalRoute } from './types.js';

/**
 * The route table, and the smallest matcher that can serve it.
 *
 * Patterns use Laravel's own brace syntax — `/app/posts/{post}` — so a
 * handler table can be read next to `routes/web.php` and checked by eye.
 * That matters more than matcher sophistication: the whole risk of a local
 * tier is the two implementations drifting apart, and the cheapest defence
 * is making them look alike.
 *
 * Deliberately NOT a general router. No optional segments, no regex
 * constraints, no route names — Wayfinder already generates URLs for the
 * app, so nothing here needs to build one.
 */
export class LocalRouter {
    private routes: LocalRoute[] = [];

    add(method: string, pattern: string, handler: LocalHandler): this {
        this.routes.push({ method: method.toUpperCase(), pattern, handler });

        return this;
    }

    get(pattern: string, handler: LocalHandler): this {
        return this.add('GET', pattern, handler);
    }

    post(pattern: string, handler: LocalHandler): this {
        return this.add('POST', pattern, handler);
    }

    put(pattern: string, handler: LocalHandler): this {
        return this.add('PUT', pattern, handler);
    }

    patch(pattern: string, handler: LocalHandler): this {
        return this.add('PATCH', pattern, handler);
    }

    delete(pattern: string, handler: LocalHandler): this {
        return this.add('DELETE', pattern, handler);
    }

    /**
     * First match wins, in registration order — the same rule Laravel uses,
     * so a table ported across behaves the same way.
     */
    match(
        method: string,
        path: string,
    ): { handler: LocalHandler; params: Record<string, string> } | null {
        for (const route of this.routes) {
            if (route.method !== method.toUpperCase()) {
                continue;
            }

            const params = matchPattern(route.pattern, path);

            if (params !== null) {
                return { handler: route.handler, params };
            }
        }

        return null;
    }

    /** Every registered route, for diagnostics and for the conformance test. */
    all(): readonly LocalRoute[] {
        return this.routes;
    }
}

/**
 * Match one pattern against one path, returning its parameters or null.
 *
 * Segment-by-segment rather than a compiled regex: a path segment can
 * legitimately contain regex metacharacters (a slug, a version
 * number like `v1.2`), and escaping them correctly is more code than comparing strings.
 */
export function matchPattern(
    pattern: string,
    path: string,
): Record<string, string> | null {
    const patternParts = trim(pattern).split('/');
    const pathParts = trim(path).split('/');

    if (patternParts.length !== pathParts.length) {
        return null;
    }

    const params: Record<string, string> = {};

    for (let i = 0; i < patternParts.length; i++) {
        const expected = patternParts[i];
        const actual = pathParts[i];

        if (expected.startsWith('{') && expected.endsWith('}')) {
            // An empty segment is not a parameter value — `/posts//edit`
            // must not match `/posts/{post}/edit`.
            if (actual === '') {
                return null;
            }

            params[expected.slice(1, -1)] = decodeURIComponent(actual);

            continue;
        }

        if (expected !== actual) {
            return null;
        }
    }

    return params;
}

function trim(value: string): string {
    return value.replace(/^\/+|\/+$/g, '');
}

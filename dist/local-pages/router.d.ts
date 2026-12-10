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
export declare class LocalRouter {
    private routes;
    add(method: string, pattern: string, handler: LocalHandler): this;
    get(pattern: string, handler: LocalHandler): this;
    post(pattern: string, handler: LocalHandler): this;
    put(pattern: string, handler: LocalHandler): this;
    patch(pattern: string, handler: LocalHandler): this;
    delete(pattern: string, handler: LocalHandler): this;
    /**
     * First match wins, in registration order — the same rule Laravel uses,
     * so a table ported across behaves the same way.
     */
    match(method: string, path: string): {
        handler: LocalHandler;
        params: Record<string, string>;
    } | null;
    /** Every registered route, for diagnostics and for the conformance test. */
    all(): readonly LocalRoute[];
}
/**
 * Match one pattern against one path, returning its parameters or null.
 *
 * Segment-by-segment rather than a compiled regex: a path segment can
 * legitimately contain regex metacharacters (a slug, a version
 * number like `v1.2`), and escaping them correctly is more code than comparing strings.
 */
export declare function matchPattern(pattern: string, path: string): Record<string, string> | null;

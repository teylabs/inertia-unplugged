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
export declare class LocalProtocolError extends Error {
    readonly request: {
        method: string;
        url: string;
    };
    readonly name: string;
    constructor(message: string, request: {
        method: string;
        url: string;
    }, options?: {
        cause?: unknown;
    });
}
/**
 * Check that a handler returned something this adapter can act on.
 *
 * The overwhelmingly likely failure is a handler that forgot to `return`,
 * which hands back `undefined` and would otherwise blow up somewhere much
 * further along with no mention of the route responsible.
 */
export declare function assertLocalResult(result: unknown, config: LocalRequestConfig): asserts result is LocalResult;
/**
 * Check the assembled page object before Inertia is allowed to render it.
 *
 * Deliberately the LAST thing that happens to a page object, so it also
 * covers the paths this adapter assembles itself — the redirect it follows
 * and the validation-errors page it rebuilds.
 */
export declare function assertPageEnvelope(page: InertiaPage, config: LocalRequestConfig): void;

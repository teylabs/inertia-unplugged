/**
 * Prop markers — the local equivalents of `Inertia::defer()` and
 * `Inertia::merge()`.
 *
 * A handler declares behaviour by wrapping a prop VALUE, exactly as the
 * Laravel adapter does:
 *
 * ```ts
 * page('App/Posts/Index', {
 *     posts: await postRows(),
 *     totals: defer(() => computeTotals()),
 *     feed: merge(await pageOf(1)).append('data', 'id'),
 * })
 * ```
 *
 * Keeping the shape identical to the PHP is the whole point: the risk of a
 * local tier is the two implementations drifting, and a handler table that
 * reads like `routes/web.php` is the cheapest defence there is.
 *
 * ⚠ A value that is a FUNCTION is treated as a resolver, the way Laravel
 * treats a closure. A prop whose value is genuinely a function must be
 * wrapped: `merge(() => fn)`.
 */
/**
 * The metadata a resolved set of props contributes to the page object.
 *
 * Every field is emitted only when non-empty — the spec says an absent
 * field and an explicitly empty one are equivalent, and omitting keeps the
 * page object readable in a test failure.
 */
export interface PropMetadata {
    deferredProps: Record<string, string[]>;
    mergeProps: string[];
    prependProps: string[];
    deepMergeProps: string[];
    matchPropsOn: string[];
}
/** A prop value carrying protocol behaviour. Built by `defer()`/`merge()`. */
export declare class LocalProp<T = unknown> {
    private readonly resolver;
    private deferGroup;
    private appendTargets;
    private prependTargets;
    private deep;
    private deepMatchers;
    /**
     * True while the merge target is the one `merge()` implied rather than
     * one the caller asked for, so the first explicit `append()` replaces
     * it instead of adding to it — `Inertia::merge($x)->append('data')`
     * targets `data` only.
     */
    private rootIsImplicit;
    constructor(resolver: () => T | Promise<T>);
    /** Defer resolution to a follow-up request, in the named group. */
    defer(group?: string): this;
    /** Append at the prop's root, or at `path` within it. */
    append(path?: string, matchOn?: string | null): this;
    /** Prepend at the prop's root, or at `path` within it. */
    prepend(path?: string, matchOn?: string | null): this;
    /** Deep merge the whole structure, rather than naming paths. */
    deepMerge(): this;
    /**
     * Identify items for a deep merge, as `'messages.id'` — the path to the
     * array, then the field keying it.
     */
    matchOn(...matchers: string[]): this;
    /** @internal */
    isDeferred(): boolean;
    /** @internal */
    group(): string;
    /** @internal */
    resolve(): Promise<T>;
    /**
     * The page-object metadata this prop contributes under `key`.
     *
     * Paths are made absolute here, because the client reads them against
     * the whole props object: a target of `data` on the prop `posts` is
     * `posts.data`, and its matcher is `posts.data.id`.
     *
     * @internal
     */
    contribute(key: string, into: PropMetadata): void;
    private takeRoot;
    /** @internal — only `merge()` may plant the implicit root target. */
    static appendingAtRoot<T>(prop: LocalProp<T>): LocalProp<T>;
}
/** A value, or a resolver for one — Laravel accepts a closure the same way. */
export type PropValue<T> = T | (() => T | Promise<T>);
/**
 * Defer a prop: skipped on the full visit, announced under `deferredProps`,
 * and fetched by the client in a follow-up partial reload per group.
 */
export declare function defer<T>(resolver: () => T | Promise<T>, group?: string): LocalProp<T>;
/** Merge rather than replace on a partial reload. Appends at the root. */
export declare function merge<T>(value: PropValue<T>): LocalProp<T>;
/** Deep merge the whole structure rather than naming paths. */
export declare function deepMerge<T>(value: PropValue<T>): LocalProp<T>;
/** An empty metadata set, for a response that declares nothing. */
export declare function noMetadata(): PropMetadata;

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

/** Where inside a prop a merge applies, and what identifies its items. */
interface MergeTarget {
    /** Path relative to the prop. `''` is the prop's own root. */
    path: string;
    /** The field that identifies an item, for match-and-replace. */
    matchOn: string | null;
}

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
export class LocalProp<T = unknown> {
    private deferGroup: string | null = null;

    private appendTargets: MergeTarget[] = [];

    private prependTargets: MergeTarget[] = [];

    private deep = false;

    private deepMatchers: string[] = [];

    /**
     * True while the merge target is the one `merge()` implied rather than
     * one the caller asked for, so the first explicit `append()` replaces
     * it instead of adding to it — `Inertia::merge($x)->append('data')`
     * targets `data` only.
     */
    private rootIsImplicit = false;

    constructor(private readonly resolver: () => T | Promise<T>) {}

    /** Defer resolution to a follow-up request, in the named group. */
    defer(group: string = 'default'): this {
        this.deferGroup = group;

        return this;
    }

    /** Append at the prop's root, or at `path` within it. */
    append(path: string = '', matchOn: string | null = null): this {
        this.takeRoot();
        this.appendTargets.push({ path, matchOn });

        return this;
    }

    /** Prepend at the prop's root, or at `path` within it. */
    prepend(path: string = '', matchOn: string | null = null): this {
        this.takeRoot();
        this.prependTargets.push({ path, matchOn });

        return this;
    }

    /** Deep merge the whole structure, rather than naming paths. */
    deepMerge(): this {
        this.takeRoot();
        this.deep = true;

        return this;
    }

    /**
     * Identify items for a deep merge, as `'messages.id'` — the path to the
     * array, then the field keying it.
     */
    matchOn(...matchers: string[]): this {
        this.deepMatchers.push(...matchers);

        return this;
    }

    /** @internal */
    isDeferred(): boolean {
        return this.deferGroup !== null;
    }

    /** @internal */
    group(): string {
        return this.deferGroup ?? 'default';
    }

    /** @internal */
    async resolve(): Promise<T> {
        return await this.resolver();
    }

    /**
     * The page-object metadata this prop contributes under `key`.
     *
     * Paths are made absolute here, because the client reads them against
     * the whole props object: a target of `data` on the prop `posts` is
     * `posts.data`, and its matcher is `posts.data.id`.
     *
     * @internal
     */
    contribute(key: string, into: PropMetadata): void {
        for (const target of this.appendTargets) {
            into.mergeProps.push(join(key, target.path));

            if (target.matchOn !== null) {
                into.matchPropsOn.push(join(key, target.path, target.matchOn));
            }
        }

        for (const target of this.prependTargets) {
            into.prependProps.push(join(key, target.path));

            if (target.matchOn !== null) {
                into.matchPropsOn.push(join(key, target.path, target.matchOn));
            }
        }

        if (this.deep) {
            into.deepMergeProps.push(key);
        }

        for (const matcher of this.deepMatchers) {
            into.matchPropsOn.push(join(key, matcher));
        }
    }

    private takeRoot(): void {
        if (this.rootIsImplicit) {
            this.appendTargets = [];
            this.rootIsImplicit = false;
        }
    }

    /** @internal — only `merge()` may plant the implicit root target. */
    static appendingAtRoot<T>(prop: LocalProp<T>): LocalProp<T> {
        prop.appendTargets = [{ path: '', matchOn: null }];
        prop.rootIsImplicit = true;

        return prop;
    }
}

/** A value, or a resolver for one — Laravel accepts a closure the same way. */
export type PropValue<T> = T | (() => T | Promise<T>);

function resolverFor<T>(value: PropValue<T>): () => T | Promise<T> {
    return typeof value === 'function'
        ? (value as () => T | Promise<T>)
        : () => value;
}

/**
 * Defer a prop: skipped on the full visit, announced under `deferredProps`,
 * and fetched by the client in a follow-up partial reload per group.
 */
export function defer<T>(
    resolver: () => T | Promise<T>,
    group: string = 'default',
): LocalProp<T> {
    return new LocalProp(resolver).defer(group);
}

/** Merge rather than replace on a partial reload. Appends at the root. */
export function merge<T>(value: PropValue<T>): LocalProp<T> {
    return LocalProp.appendingAtRoot(new LocalProp(resolverFor(value)));
}

/** Deep merge the whole structure rather than naming paths. */
export function deepMerge<T>(value: PropValue<T>): LocalProp<T> {
    return new LocalProp(resolverFor(value)).deepMerge();
}

/** An empty metadata set, for a response that declares nothing. */
export function noMetadata(): PropMetadata {
    return {
        deferredProps: {},
        mergeProps: [],
        prependProps: [],
        deepMergeProps: [],
        matchPropsOn: [],
    };
}

function join(...parts: string[]): string {
    return parts.filter((part) => part !== '').join('.');
}

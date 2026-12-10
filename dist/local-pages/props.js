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
/** A prop value carrying protocol behaviour. Built by `defer()`/`merge()`. */
export class LocalProp {
    resolver;
    deferGroup = null;
    appendTargets = [];
    prependTargets = [];
    deep = false;
    deepMatchers = [];
    /**
     * True while the merge target is the one `merge()` implied rather than
     * one the caller asked for, so the first explicit `append()` replaces
     * it instead of adding to it — `Inertia::merge($x)->append('data')`
     * targets `data` only.
     */
    rootIsImplicit = false;
    constructor(resolver) {
        this.resolver = resolver;
    }
    /** Defer resolution to a follow-up request, in the named group. */
    defer(group = 'default') {
        this.deferGroup = group;
        return this;
    }
    /** Append at the prop's root, or at `path` within it. */
    append(path = '', matchOn = null) {
        this.takeRoot();
        this.appendTargets.push({ path, matchOn });
        return this;
    }
    /** Prepend at the prop's root, or at `path` within it. */
    prepend(path = '', matchOn = null) {
        this.takeRoot();
        this.prependTargets.push({ path, matchOn });
        return this;
    }
    /** Deep merge the whole structure, rather than naming paths. */
    deepMerge() {
        this.takeRoot();
        this.deep = true;
        return this;
    }
    /**
     * Identify items for a deep merge, as `'messages.id'` — the path to the
     * array, then the field keying it.
     */
    matchOn(...matchers) {
        this.deepMatchers.push(...matchers);
        return this;
    }
    /** @internal */
    isDeferred() {
        return this.deferGroup !== null;
    }
    /** @internal */
    group() {
        return this.deferGroup ?? 'default';
    }
    /** @internal */
    async resolve() {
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
    contribute(key, into) {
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
    takeRoot() {
        if (this.rootIsImplicit) {
            this.appendTargets = [];
            this.rootIsImplicit = false;
        }
    }
    /** @internal — only `merge()` may plant the implicit root target. */
    static appendingAtRoot(prop) {
        prop.appendTargets = [{ path: '', matchOn: null }];
        prop.rootIsImplicit = true;
        return prop;
    }
}
function resolverFor(value) {
    return typeof value === 'function'
        ? value
        : () => value;
}
/**
 * Defer a prop: skipped on the full visit, announced under `deferredProps`,
 * and fetched by the client in a follow-up partial reload per group.
 */
export function defer(resolver, group = 'default') {
    return new LocalProp(resolver).defer(group);
}
/** Merge rather than replace on a partial reload. Appends at the root. */
export function merge(value) {
    return LocalProp.appendingAtRoot(new LocalProp(resolverFor(value)));
}
/** Deep merge the whole structure rather than naming paths. */
export function deepMerge(value) {
    return new LocalProp(resolverFor(value)).deepMerge();
}
/** An empty metadata set, for a response that declares nothing. */
export function noMetadata() {
    return {
        deferredProps: {},
        mergeProps: [],
        prependProps: [],
        deepMergeProps: [],
        matchPropsOn: [],
    };
}
function join(...parts) {
    return parts.filter((part) => part !== '').join('.');
}

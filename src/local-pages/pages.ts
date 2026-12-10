/**
 * The typed `page()` — a component-to-props map, and a factory keyed on it.
 *
 * `page(component, props)` used to take `Record<string, unknown>`, which
 * meant NOTHING connected a handler's output to the component it named. A
 * view model could be perfectly correct and still be handed to a page that
 * throws on it, and per `index.ts` that is the terminal failure mode: Vue
 * cannot unmount a tree that threw, so every later navigation in the tab
 * fails until a reload.
 *
 * ## The map is GENERATED, and that is the whole design
 *
 * ```ts
 * type AppPages = {
 *     Dashboard: ComponentProps<typeof DashboardPage>
 *     'App/Posts/Index': ComponentProps<typeof PostsIndexPage>
 * }
 *
 * const page = pages<AppPages>()
 * page('Dashboard', { userName, drafts })   // checked
 * page('Dashboard', { usrName: name })      // compile error
 * ```
 *
 * ⚠ A HAND-WRITTEN map would be a THIRD declaration of the same shape, free
 * to drift from both the page's `defineProps` and the view model — which is
 * exactly the drift this exists to stop. So the map never
 * restates a shape: every entry is `ComponentProps<typeof SomePage>`, read
 * off the component itself, and `codegen.ts` writes the file from whatever
 * `.vue` files are in the page directory. The names come from the
 * filesystem, the shapes come from the components, and nothing is authored
 * twice.
 *
 * ## What it does NOT check
 *
 * The pairing, and only the pairing. A handler returning a raw
 * `{ kind: 'page', … }` object literal — `LocalClientOptions.onMiss` is the
 * one place in this package that still does — bypasses this entirely, and
 * `LocalResult`'s envelope guard remains the floor underneath it.
 */

import type { LocalProp } from './props.js';
import type { LocalResult } from './types.js';

/**
 * The props a component declares, read off the component itself.
 *
 * ⚠ Structural on purpose — this package does not import Vue, and must not.
 * A Vue SFC's type is constructor-like with a `$props` member, so `infer`
 * over that shape reaches the declared props without a framework dependency.
 * The same conditional is what `vue-component-type-helpers` does; restating
 * it here is four lines against a dependency this package cannot take.
 *
 * `$props` carries Vue's own `VNodeProps & AllowedComponentProps` alongside
 * the declared ones, so `key`, `ref`, `class` and `style` are permitted
 * extras. That is the standard behaviour and it costs nothing here: a
 * required prop is still required and a misspelt one is still an error.
 */
export type ComponentProps<TComponent> = TComponent extends new (
    ...args: never[]
) => { $props: infer TProps }
    ? NonNullable<TProps>
    : TComponent extends (props: infer TProps, ...args: never[]) => unknown
      ? TProps
      : never;

/**
 * A consumer's component-to-props map.
 *
 * ⚠ Declare it as a TYPE ALIAS, never an `interface`. Only an alias gets an
 * implicit index signature, so an interface does not satisfy this constraint
 * and the error it produces says nothing useful. `codegen.ts` emits an alias.
 */
export type PageMap = Record<string, object>;

/**
 * A page's props as a HANDLER may supply them.
 *
 * Each prop may be the value itself, a `LocalProp` from `defer()`/`merge()`,
 * or a bare resolver — the three things `client.ts` knows how to resolve.
 * Without this, wrapping one prop in `defer()` would fail to type-check
 * against the component's declaration, and the protocol's prop features
 * would be unusable through the typed `page()`.
 */
export type PageProps<TProps> = {
    [TKey in keyof TProps]:
        | TProps[TKey]
        | LocalProp<TProps[TKey]>
        | (() => TProps[TKey] | Promise<TProps[TKey]>);
};

/**
 * `props` is optional only for a page that requires none — an empty object
 * satisfying the declaration is the test, so a page with nothing but
 * optional props may also be called bare.
 */
type PageArgs<TProps> =
    Record<PropertyKey, never> extends TProps
        ? [props?: PageProps<TProps>]
        : [props: PageProps<TProps>];

/** What `pages()` hands back: the `Inertia::render()` of this adapter. */
export type PageFactory<TPages extends PageMap> = <
    TComponent extends keyof TPages & string,
>(
    component: TComponent,
    ...args: PageArgs<TPages[TComponent]>
) => LocalResult;

/**
 * Bind `page()` to a page map.
 *
 * ⚠ There is deliberately no unkeyed `page()` any more. One existed, it was
 * the seam this closes, and leaving it exported would mean every new handler
 * could opt out of the check by importing the wrong name. A consumer that
 * genuinely wants no checking asks for it in writing:
 * `pages<Record<string, Record<string, unknown>>>()`.
 */
export function pages<TPages extends PageMap>(): PageFactory<TPages> {
    return (component, ...[props]) => ({
        kind: 'page',
        component,
        /*
         * The one cast in this file, and it is structural rather than a
         * claim: a page's props are an object with known keys, and
         * `InertiaPage.props` is the wire shape. TypeScript will not give an
         * object type an index signature unless it is an alias, so a map
         * entry read off a component cannot be assigned directly.
         */
        props: (props ?? {}) as Record<string, unknown>,
    });
}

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
/**
 * Bind `page()` to a page map.
 *
 * ⚠ There is deliberately no unkeyed `page()` any more. One existed, it was
 * the seam this closes, and leaving it exported would mean every new handler
 * could opt out of the check by importing the wrong name. A consumer that
 * genuinely wants no checking asks for it in writing:
 * `pages<Record<string, Record<string, unknown>>>()`.
 */
export function pages() {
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
        props: (props ?? {}),
    });
}

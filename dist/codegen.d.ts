#!/usr/bin/env node
/**
 * Generate a component-to-props map from a directory of page components.
 *
 * The counterpart of `spatie/laravel-typescript-transformer`, pointed the
 * other way: that reads PHP and emits TypeScript for the props a page
 * RECEIVES, this reads the page components and emits TypeScript for the
 * props a page DECLARES. Between them a handler's payload is checked from
 * the database to the render tree with nothing hand-written in the middle.
 *
 * ## What it emits, and what it deliberately does not
 *
 * Names, and only names. Every entry's TYPE is `ComponentProps<typeof X>`,
 * so the shape is read off the component by the compiler and never appears
 * in the generated file. That is the point: a generator that parsed
 * `defineProps` and re-emitted its fields would be a third declaration of
 * the same shape wearing a different hat, which is exactly what
 * the generated map exists not to build. This one cannot drift, because it says nothing about shape.
 *
 * ⚠ So it does not parse Vue. It reads a directory listing. A file in the
 * page directory is a page, exactly as the Inertia resolver globbing that
 * directory already decides — one rule, one source of truth, and a screen
 * cannot exist for the resolver but not for the map.
 *
 * ## Running it
 *
 * ```
 * npx inertia-unplugged-codegen <pages-dir> <out-file> <MapName> [package-name]
 * ```
 *
 * The package ships this as plain JavaScript (`dist/codegen.js`), so it runs
 * on any supported Node without a TypeScript loader and from inside
 * `node_modules`, where Node refuses to strip types.
 *
 * Pair it with a test that re-runs `pageMapSource()` and compares the result
 * with the checked-in file, so a stale map fails the suite. Adding a page
 * without regenerating is then a red suite, not a surprise at runtime.
 */
/** How a generated map is named and where its imports point. */
export interface PageMapOptions {
    /** The exported type alias, e.g. `AppPages`. */
    mapName: string;
    /** Import prefix for a page, e.g. `./pages` — no trailing slash. */
    importPrefix: string;
    /** Where `ComponentProps` is imported from. */
    packageName: string;
}
/**
 * Every page under `directory`, as the Inertia resolver spells it —
 * `App/Posts/Index`, not a path and not an extension.
 *
 * Sorted, so the generated file is a function of the directory's contents
 * rather than of the order the filesystem happened to hand them over.
 */
export declare function pageComponentNames(directory: string): string[];
/**
 * The import identifier for a component name.
 *
 * `App/Posts/Index` becomes `AppPostsIndexPage`. Non-identifier
 * characters are dropped rather than escaped, so two names could in
 * principle collide; {@link pageMapSource} resolves that rather than
 * pretending it cannot happen.
 */
export declare function pageIdentifier(name: string): string;
/** The generated file, as text. Pure — this is what the test re-runs. */
export declare function pageMapSource(names: string[], options: PageMapOptions): string;
/** Read the page directory and write the map, returning what it wrote. */
export declare function writePageMap(directory: string, outFile: string, mapName: string, packageName: string): string;
/**
 * `./pages`, given the generated file's directory and the page directory.
 * A prefix that does not already start with `.` gets one, because a bare
 * `pages/Foo.vue` is a package specifier to a bundler, not a sibling.
 */
export declare function toImportPrefix(fromDirectory: string, directory: string): string;
/** Read a generated map back, for the staleness test. */
export declare function readPageMap(outFile: string): string;

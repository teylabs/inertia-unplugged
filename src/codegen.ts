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

import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
export function pageComponentNames(directory: string): string[] {
    const names: string[] = [];

    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            names.push(
                ...pageComponentNames(join(directory, entry.name)).map(
                    (name) => `${entry.name}/${name}`,
                ),
            );

            continue;
        }

        if (entry.name.endsWith('.vue')) {
            names.push(entry.name.slice(0, -'.vue'.length));
        }
    }

    return names.sort();
}

/**
 * The import identifier for a component name.
 *
 * `App/Posts/Index` becomes `AppPostsIndexPage`. Non-identifier
 * characters are dropped rather than escaped, so two names could in
 * principle collide; {@link pageMapSource} resolves that rather than
 * pretending it cannot happen.
 */
export function pageIdentifier(name: string): string {
    const base = name
        .split('/')
        .map((segment) => segment.replace(/[^A-Za-z0-9]/g, ''))
        .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
        .join('');

    return `${base}Page`;
}

/** The generated file, as text. Pure — this is what the test re-runs. */
export function pageMapSource(
    names: string[],
    options: PageMapOptions,
): string {
    const identifiers = uniqueIdentifiers(names);

    const imports = names.map(
        (name) =>
            `import type ${identifiers.get(name) ?? ''} from '${options.importPrefix}/${name}.vue';`,
    );

    const entries = names.map(
        (name) =>
            `    ${propertyKey(name)}: ComponentProps<typeof ${identifiers.get(name) ?? ''}>;`,
    );

    return [
        header(options),
        '',
        `import type { ComponentProps } from '${options.packageName}';`,
        ...imports,
        '',
        `export type ${options.mapName} = {`,
        ...entries,
        '};',
        '',
    ].join('\n');
}

/** Read the page directory and write the map, returning what it wrote. */
export function writePageMap(
    directory: string,
    outFile: string,
    mapName: string,
    packageName: string,
): string {
    const importPrefix = toImportPrefix(dirname(outFile), directory);
    const source = pageMapSource(pageComponentNames(directory), {
        mapName,
        importPrefix,
        packageName,
    });

    writeFileSync(outFile, source);

    return source;
}

/**
 * `./pages`, given the generated file's directory and the page directory.
 * A prefix that does not already start with `.` gets one, because a bare
 * `pages/Foo.vue` is a package specifier to a bundler, not a sibling.
 */
export function toImportPrefix(
    fromDirectory: string,
    directory: string,
): string {
    const path = relative(fromDirectory, directory).split('\\').join('/');

    return path.startsWith('.') ? path : `./${path}`;
}

/** A quoted key only where TypeScript needs one — `App/Posts/Index` does. */
function propertyKey(name: string): string {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : `'${name}'`;
}

/**
 * Identifiers, with collisions broken by a counter.
 *
 * Two component names can flatten to the same identifier (`a-b/C` and
 * `aB/C`). Rare, but a generator that emitted a duplicate import would fail
 * with an error about the generated file rather than about the page that
 * caused it.
 */
function uniqueIdentifiers(names: string[]): Map<string, string> {
    const taken = new Set<string>();
    const identifiers = new Map<string, string>();

    for (const name of names) {
        const base = pageIdentifier(name);
        let identifier = base;
        let suffix = 2;

        while (taken.has(identifier)) {
            identifier = `${base}${String(suffix)}`;
            suffix += 1;
        }

        taken.add(identifier);
        identifiers.set(name, identifier);
    }

    return identifiers;
}

function header(options: PageMapOptions): string {
    return [
        '/**',
        ` * GENERATED FILE — \`inertia-unplugged-codegen\`. Do not edit by hand.`,
        ' *',
        ` * Every page under \`${options.importPrefix}\`, keyed by the name the Inertia`,
        ' * resolver uses, with the props each one DECLARES — read off the component',
        ' * itself, never restated here. `pages<' + options.mapName + '>()` in',
        ' * `@teylabs/inertia-unplugged` turns this into a checked `page()`.',
        ' *',
        ' * Adding a page and forgetting to regenerate is a red test suite, not a',
        ' * runtime surprise — see `@teylabs/inertia-unplugged/codegen`.',
        ' */',
    ].join('\n');
}

/** The CLI: `inertia-unplugged-codegen <pages-dir> <out-file> <map-name> [package]`. */
function main(argv: string[]): void {
    const [directory, outFile, mapName, packageName] = argv;

    if (
        directory === undefined ||
        outFile === undefined ||
        mapName === undefined
    ) {
        throw new Error(
            'usage: inertia-unplugged-codegen <pages-dir> <out-file> <map-name> [package-name]',
        );
    }

    const written = writePageMap(
        resolve(directory),
        resolve(outFile),
        mapName,
        packageName ?? '@teylabs/inertia-unplugged',
    );

    process.stdout.write(
        `${outFile}: ${String(written.split('\n').length)} lines\n`,
    );
}

/*
 * Run only when invoked directly. The test imports the pure functions above
 * out of this same file, and a CLI that ran on import would write the repo's
 * generated file as a side effect of type-checking a test.
 */
if (process.argv[1] !== undefined) {
    /*
     * Real paths on both sides: run as the package's `bin`, `argv[1]` is the
     * symlink in `node_modules/.bin`, not this file.
     */
    const invoked = realpathSync(resolve(process.argv[1]));

    if (invoked === realpathSync(fileURLToPath(import.meta.url))) {
        main(process.argv.slice(2));
    }
}

/** Read a generated map back, for the staleness test. */
export function readPageMap(outFile: string): string {
    return readFileSync(outFile, 'utf8');
}

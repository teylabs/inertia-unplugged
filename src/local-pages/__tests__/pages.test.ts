import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    pageComponentNames,
    pageIdentifier,
    pageMapSource,
    toImportPrefix,
} from '../../codegen.js';
import { defer } from '../props.js';
import { pages, type ComponentProps } from '../index.js';

/**
 * The typed `page()` and the generator behind it (the generated page map).
 *
 * ⚠ HALF OF THIS FILE IS CHECKED BY `vue-tsc`, NOT BY VITEST. The
 * `@ts-expect-error` assertions below are the actual subject — they fail the
 * build if the mistake they describe ever stops being a compile error, which
 * is the only way to test that a type is doing its job. A green `npm run
 * test` alone does not prove them; `npm run types:check` does.
 */

/** A component, structurally — the shape a Vue SFC's type has. */
declare const PostPage: new (...args: never[]) => {
    $props: { title: string; total: number; note?: string };
};

declare const BarePage: new (...args: never[]) => { $props: object };

type Fixture = {
    'App/Posts/Show': ComponentProps<typeof PostPage>;
    Bare: ComponentProps<typeof BarePage>;
};

const page = pages<Fixture>();

describe('pages()', () => {
    it('renders the page object a handler is supposed to return', () => {
        expect(page('App/Posts/Show', { title: 'Hello', total: 2 })).toEqual(
            {
                kind: 'page',
                component: 'App/Posts/Show',
                props: { title: 'Hello', total: 2 },
            },
        );
    });

    it('defaults props for a page that declares none', () => {
        expect(page('Bare')).toEqual({
            kind: 'page',
            component: 'Bare',
            props: {},
        });
    });

    it('passes a LocalProp through, so defer() still works on a typed page', () => {
        const result = page('App/Posts/Show', {
            title: 'Hello',
            total: defer(() => 2),
        });

        expect(result.kind).toBe('page');
    });

    it('CANNOT be given the wrong props — these are compile errors', () => {
        // @ts-expect-error — `titel` is not a prop of this page
        page('App/Posts/Show', { titel: 'Hello', total: 2 });

        // @ts-expect-error — `total` is required and missing
        page('App/Posts/Show', { title: 'Hello' });

        // @ts-expect-error — `total` is a number
        page('App/Posts/Show', { title: 'Hello', total: 'two' });

        // @ts-expect-error — no such component in the map
        page('App/Posts/Destroy', { title: 'Hello', total: 2 });

        // @ts-expect-error — a page with required props may not be called bare
        page('App/Posts/Show');

        expect(true).toBe(true);
    });

    it('accepts an optional prop, and accepts its absence', () => {
        expect(
            page('App/Posts/Show', {
                title: 'Hello',
                total: 2,
                note: 'thanks',
            }).kind,
        ).toBe('page');
    });
});

describe('the generator', () => {
    it('names a page the way the Inertia resolver spells it', () => {
        const directory = mkdtempSync(join(tmpdir(), 'inertia-unplugged-'));

        mkdirSync(join(directory, 'App', 'Posts'), { recursive: true });
        writeFileSync(join(directory, 'Dashboard.vue'), '');
        writeFileSync(join(directory, 'App', 'Posts', 'Index.vue'), '');
        // Not a page. The resolver globs `**/*.vue` and so does this.
        writeFileSync(join(directory, 'notes.md'), '');

        expect(pageComponentNames(directory)).toEqual([
            'App/Posts/Index',
            'Dashboard',
        ]);
    });

    it('flattens a nested name into one import identifier', () => {
        expect(pageIdentifier('App/Posts/Index')).toBe(
            'AppPostsIndexPage',
        );
        expect(pageIdentifier('Dashboard')).toBe('DashboardPage');
        expect(pageIdentifier('errors/not-found')).toBe('ErrorsNotfoundPage');
    });

    it('emits ComponentProps rather than any prop SHAPE', () => {
        const source = pageMapSource(['Dashboard', 'App/Posts/Index'], {
            mapName: 'AppPages',
            importPrefix: './pages',
            packageName: '@teylabs/inertia-unplugged',
        });

        expect(source).toContain(
            "import type DashboardPage from './pages/Dashboard.vue';",
        );
        expect(source).toContain(
            '    Dashboard: ComponentProps<typeof DashboardPage>;',
        );
        // A nested name is not a valid identifier, so its key is quoted.
        expect(source).toContain(
            "    'App/Posts/Index': ComponentProps<typeof AppPostsIndexPage>;",
        );
        // ⚠ A type alias, never an interface — only an alias satisfies
        // `PageMap`'s index signature. See `pages.ts`.
        expect(source).toContain('export type AppPages = {');
    });

    it('keeps a sibling page directory relative', () => {
        expect(
            toImportPrefix('src/app', 'src/app/pages'),
        ).toBe('./pages');
        expect(
            toImportPrefix(
                'src/app/routes',
                'src/app/pages',
            ),
        ).toBe('../pages');
    });
});

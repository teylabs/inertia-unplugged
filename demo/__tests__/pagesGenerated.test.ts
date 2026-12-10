import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { pageComponentNames, pageMapSource, toImportPrefix } from '../../src/codegen.js';

// The pattern the README recommends: a stale generated map fails the suite.
it('demo/src/pages.generated.ts is what the generator produces', () => {
    const src = fileURLToPath(new URL('../src', import.meta.url));
    const pagesDirectory = `${src}/pages`;

    expect(readFileSync(`${src}/pages.generated.ts`, 'utf8')).toBe(
        pageMapSource(pageComponentNames(pagesDirectory), {
            mapName: 'DemoPages',
            importPrefix: toImportPrefix(src, pagesDirectory),
            packageName: '@teylabs/inertia-unplugged',
        }),
    );
});

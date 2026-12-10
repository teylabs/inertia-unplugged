/**
 * GENERATED FILE — `inertia-unplugged-codegen`. Do not edit by hand.
 *
 * Every page under `./pages`, keyed by the name the Inertia
 * resolver uses, with the props each one DECLARES — read off the component
 * itself, never restated here. `pages<DemoPages>()` in
 * `@teylabs/inertia-unplugged` turns this into a checked `page()`.
 *
 * Adding a page and forgetting to regenerate is a red test suite, not a
 * runtime surprise — see `@teylabs/inertia-unplugged/codegen`.
 */

import type { ComponentProps } from '@teylabs/inertia-unplugged';
import type NotFoundPage from './pages/NotFound.vue';
import type NotesEditPage from './pages/Notes/Edit.vue';
import type NotesIndexPage from './pages/Notes/Index.vue';
import type NotesShowPage from './pages/Notes/Show.vue';

export type DemoPages = {
    NotFound: ComponentProps<typeof NotFoundPage>;
    'Notes/Edit': ComponentProps<typeof NotesEditPage>;
    'Notes/Index': ComponentProps<typeof NotesIndexPage>;
    'Notes/Show': ComponentProps<typeof NotesShowPage>;
};

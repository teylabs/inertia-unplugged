import { pages } from '../index.js';

/**
 * `page()` with no page map — the escape hatch, in the one place it belongs.
 *
 * These tests are about the PROTOCOL: envelopes, headers, versions, partial
 * reloads. Their component names (`X`, `Feed/Index`) name no real component
 * and never will, so keying them on a generated map would be inventing
 * components to satisfy a test rather than testing anything.
 *
 * ⚠ It is spelled out here, once, rather than exported from the package.
 * `pages<Record<string, Record<string, unknown>>>()` is exactly the untyped
 * `page()` the generated map replaced; an app reaching for it is opting out of
 * the only check that catches a payload before it reaches a render tree.
 * A generated map (see `codegen.ts`) is what a consumer should use.
 */
export const page = pages<Record<string, Record<string, unknown>>>();

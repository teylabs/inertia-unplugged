/**
 * The Inertia protocol, as seen from inside the browser.
 *
 * These mirror what `@inertiajs/core` actually passes to and expects back
 * from an HTTP client. The core DOES export its own `HttpRequestConfig` and
 * `HttpResponse` (`export * from './types'`), so this is a choice, not a
 * workaround: writing the contract down is how the package stays honest
 * about which parts of it are protocol and which are one version's
 * declarations. `core.ts` is the single place that imports the core's types
 * and reconciles the two.
 *
 * Where they differ, they differ deliberately — see `LocalResponse.data`.
 */
export {};

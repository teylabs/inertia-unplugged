/**
 * Inertia Unplugged — an experiment in making Inertia apps offline-friendly
 * one page or form at a time.
 *
 * The root entry point is framework-agnostic: the local pages module (the
 * Inertia server protocol, answered in the browser) and the PWA helpers that
 * run in the page. Framework bindings live in `@teylabs/inertia-unplugged/vue`,
 * and the code that runs INSIDE the service worker in
 * `@teylabs/inertia-unplugged/service-worker`.
 */
export * from './local-pages/index.js';
export * from './pwa/index.js';
export * from './offline/index.js';

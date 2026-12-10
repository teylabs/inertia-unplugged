/**
 * Register the app's service worker, or do nothing where there cannot be one.
 *
 * Returns `null`, rather than throwing, when service workers are missing
 * (an old browser, a private window in some browsers) or the page is not a
 * secure context (plain HTTP on anything but localhost). An app that is
 * offline-FRIENDLY should still be an app without them; this keeps that
 * branch out of every caller.
 *
 * `type: 'module'` is the default because the worker is expected to import
 * `@teylabs/inertia-unplugged/service-worker` and be bundled as an ES module.
 * Pass `{ type: 'classic' }` for a worker built as a classic script.
 */
export async function registerServiceWorker(
    url: string,
    options: RegistrationOptions = {},
): Promise<ServiceWorkerRegistration | null> {
    if (
        typeof navigator === 'undefined' ||
        !('serviceWorker' in navigator) ||
        (typeof isSecureContext !== 'undefined' && !isSecureContext)
    ) {
        return null;
    }

    return navigator.serviceWorker.register(url, {
        type: 'module',
        ...options,
    });
}

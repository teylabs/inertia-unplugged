import { HttpNetworkError, type HttpClient } from '@inertiajs/core';
import { createOffline, type NetworkStatus } from '@teylabs/inertia-unplugged';

/**
 * The demo has no server, so a network switch stands in for one: while it is
 * off, every Inertia request fails as a dropped connection would. Everything
 * below it (stored pages, the save queue) is the real package, unchanged.
 *
 * A device that really loses its network counts as offline too, so a visitor
 * who opens the demo with no signal sees it say so.
 */
const listeners = new Set<(online: boolean) => void>();
let online = sessionStorage.getItem('inertia-unplugged-demo:offline') === null;

const announce = () => listeners.forEach((listener) => listener(network.online));
window.addEventListener('online', announce);
window.addEventListener('offline', announce);

export const network: NetworkStatus & { set(online: boolean): void } = {
    get online() {
        return online && navigator.onLine;
    },
    subscribe(listener) {
        listeners.add(listener);

        return () => listeners.delete(listener);
    },
    set(value) {
        online = value;

        if (online) {
            sessionStorage.removeItem('inertia-unplugged-demo:offline');
        } else {
            sessionStorage.setItem('inertia-unplugged-demo:offline', '1');
        }

        announce();
    },
};

export function behindSwitch(client: HttpClient): HttpClient {
    return {
        request: (config) =>
            network.online ? client.request(config) : Promise.reject(new HttpNetworkError('Network error', config.url)),
    };
}

/** Set up once, before `createInertiaApp()`. */
export const offline = createOffline({
    pages: { keep: ['Notes/Index', 'Notes/Show', 'Notes/Edit'] },
    saves: { network },
});

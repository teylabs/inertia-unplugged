import { HttpNetworkError, type HttpClient } from '@inertiajs/core';
import { createOffline, type NetworkStatus } from '@teylabs/inertia-unplugged';

/**
 * The demo has no server, so a network switch stands in for one: while it is
 * off, every Inertia request fails as a dropped connection would. Everything
 * below it (stored pages, the save queue) is the real package, unchanged.
 */
const listeners = new Set<(online: boolean) => void>();
let online = sessionStorage.getItem('inertia-unplugged-demo:offline') === null;

export const network: NetworkStatus & { set(online: boolean): void } = {
    get online() {
        return online;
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

        listeners.forEach((listener) => listener(online));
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

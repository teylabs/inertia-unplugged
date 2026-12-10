import { createInertiaApp } from '@inertiajs/vue3';
import {
    LocalHttpClient,
    asHttpClient,
    initialPage,
    registerServiceWorker,
    watchInstallPrompt,
} from '@teylabs/inertia-unplugged';
import type { DefineComponent } from 'vue';
import Layout from './components/Layout.vue';
import { behindSwitch, offline } from './offline';
import { routes } from './routes';
import './style.css';

// Before anything mounts: the browser offers an install prompt once, early.
watchInstallPrompt();

const client = new LocalHttpClient({
    router: routes,
    version: 'demo-3',
    onMiss: ({ url }) => ({ kind: 'page', component: 'NotFound', props: { path: new URL(url, location.origin).pathname } }),
});

await createInertiaApp({
    // The cold load: answered locally, before first paint. No server.
    page: await initialPage(client, location.pathname + location.search),
    // Stored pages and queued saves wrap the client Inertia uses.
    http: offline.wrap(behindSwitch(asHttpClient(client))),
    resolve: async (name) => {
        const pages = import.meta.glob<{ default: DefineComponent }>('./pages/**/*.vue');

        return (await pages[`./pages/${name}.vue`]!()).default;
    },
    layout: () => Layout,
    progress: { color: '#1f3a5f' },
});

if (import.meta.env.PROD) {
    void registerServiceWorker('/sw.js');
}

import { describe, expect, it } from 'vitest';
import { appShell, shellAssetUrls, type ShellScope } from '../index.js';

const ORIGIN = 'https://app.test';

const SHELL_HTML = `<!doctype html>
<html><head>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icon-192.png">
<link rel="stylesheet" crossorigin href="/assets/app-3f2a.css">
<link rel="modulepreload" href="/assets/vendor-91bc.js">
<link rel="preconnect" href="https://fonts.example">
<link rel="stylesheet" href="https://cdn.example/x.css">
<script type="module" crossorigin src='/assets/app-77de.js'></script>
</head><body><div id="app"></div></body></html>`;

/** An in-memory CacheStorage, keyed by URL, with a log of network hits. */
function fakeScope(network: Record<string, string | Error>) {
    const stores = new Map<string, Map<string, Response>>();
    const fetched: string[] = [];
    const key = (input: RequestInfo | URL): string =>
        input instanceof Request ? input.url : new URL(String(input), ORIGIN).href;

    const fetchFn = async (input: Request | string): Promise<Response> => {
        const url = key(input);
        fetched.push(url);
        const body = network[url];

        if (body instanceof Error) {
            throw body;
        }

        return body === undefined
            ? new Response('missing', { status: 404 })
            : new Response(body, { status: 200 });
    };

    const caches = {
        async open(name: string) {
            const store = stores.get(name) ?? new Map<string, Response>();
            stores.set(name, store);

            return {
                async match(input: RequestInfo | URL) {
                    return store.get(key(input))?.clone();
                },
                async put(input: RequestInfo | URL, response: Response) {
                    store.set(key(input), response);
                },
                async addAll(inputs: string[]) {
                    for (const input of inputs) {
                        store.set(key(input), await fetchFn(input));
                    }
                },
            };
        },
        async keys() {
            return [...stores.keys()];
        },
        async delete(name: string) {
            return stores.delete(name);
        },
    } as unknown as CacheStorage;

    const scope: ShellScope = {
        location: { origin: ORIGIN },
        caches,
        fetch: fetchFn,
        addEventListener: () => {},
    };

    return { scope, stores, fetched };
}

function navigation(url: string): Request {
    const request = new Request(url);
    Object.defineProperty(request, 'mode', { value: 'navigate' });

    return request;
}

describe('shellAssetUrls', () => {
    it('finds the same-origin files a Vite shell loads, and nothing else', () => {
        expect(shellAssetUrls(SHELL_HTML, `${ORIGIN}/`, ORIGIN)).toEqual([
            `${ORIGIN}/manifest.webmanifest`,
            `${ORIGIN}/icon-192.png`,
            `${ORIGIN}/assets/app-3f2a.css`,
            `${ORIGIN}/assets/vendor-91bc.js`,
            `${ORIGIN}/assets/app-77de.js`,
        ]);
    });

    it('resolves relative links against the shell, not the origin root', () => {
        expect(
            shellAssetUrls('<script src="app.js"></script>', `${ORIGIN}/app/`, ORIGIN),
        ).toEqual([`${ORIGIN}/app/app.js`]);
    });
});

describe('appShell', () => {
    const network = {
        [`${ORIGIN}/`]: SHELL_HTML,
        [`${ORIGIN}/manifest.webmanifest`]: '{}',
        [`${ORIGIN}/icon-192.png`]: 'png',
        [`${ORIGIN}/assets/app-3f2a.css`]: 'css',
        [`${ORIGIN}/assets/vendor-91bc.js`]: 'vendor',
        [`${ORIGIN}/assets/app-77de.js`]: 'app',
    };

    it('caches the shell and everything it links on install', async () => {
        const { scope, stores } = fakeScope(network);

        await appShell(scope, { version: 'v1' }).install();

        expect([...(stores.get('inertia-unplugged-v1')?.keys() ?? [])].sort()).toEqual(
            Object.keys(network).sort(),
        );
    });

    it('boots any URL from the cached shell once the network is gone', async () => {
        const { scope } = fakeScope({
            ...network,
            [`${ORIGIN}/notes/7`]: new Error('offline'),
        });
        const shell = appShell(scope, { version: 'v1' });
        await shell.install();

        const response = await shell.respond(navigation(`${ORIGIN}/notes/7`));

        expect(await response?.text()).toBe(SHELL_HTML);
    });

    it('prefers the network for a navigation while it answers', async () => {
        const { scope } = fakeScope({ ...network, [`${ORIGIN}/about`]: 'fresh' });
        const shell = appShell(scope, { version: 'v1' });
        await shell.install();

        expect(await (await shell.respond(navigation(`${ORIGIN}/about`)))?.text()).toBe(
            'fresh',
        );
    });

    it('serves hashed assets cache-first, caching ones first seen at runtime', async () => {
        const { scope, fetched } = fakeScope({
            ...network,
            [`${ORIGIN}/assets/Page-aa11.js`]: 'lazy chunk',
        });
        const shell = appShell(scope, { version: 'v1' });
        await shell.install();
        fetched.length = 0;

        const chunk = new Request(`${ORIGIN}/assets/Page-aa11.js`);
        expect(await (await shell.respond(chunk))?.text()).toBe('lazy chunk');
        expect(await (await shell.respond(chunk))?.text()).toBe('lazy chunk');
        expect(await (await shell.respond(new Request(`${ORIGIN}/assets/app-77de.js`)))?.text()).toBe('app');

        // One network hit: the first sight of the lazy chunk. Nothing else.
        expect(fetched).toEqual([`${ORIGIN}/assets/Page-aa11.js`]);
    });

    it('answers a linked image from the cache only once the network fails', async () => {
        const live = { ...network } as Record<string, string | Error>;
        const { scope } = fakeScope(live);
        const shell = appShell(scope, { version: 'v1' });
        await shell.install();
        const icon = (): Request => {
            const request = new Request(`${ORIGIN}/icon-192.png`);
            Object.defineProperty(request, 'destination', { value: 'image' });

            return request;
        };

        live[`${ORIGIN}/icon-192.png`] = 'new png';
        expect(await (await shell.respond(icon()))?.text()).toBe('new png');

        live[`${ORIGIN}/icon-192.png`] = new Error('offline');
        expect(await (await shell.respond(icon()))?.text()).toBe('png');
    });

    it('leaves Inertia requests, writes, other origins and other paths alone', () => {
        const { scope } = fakeScope(network);
        const shell = appShell(scope, { version: 'v1' });

        expect(
            shell.respond(
                new Request(`${ORIGIN}/assets/app-77de.js`, { headers: { 'X-Inertia': 'true' } }),
            ),
        ).toBeNull();
        expect(shell.respond(new Request(`${ORIGIN}/assets/x.js`, { method: 'POST' }))).toBeNull();
        expect(shell.respond(new Request('https://cdn.example/assets/x.js'))).toBeNull();
        expect(shell.respond(new Request(`${ORIGIN}/api/notes`))).toBeNull();
    });

    it('deletes earlier versions on activate, and only its own caches', async () => {
        const { scope, stores } = fakeScope(network);
        await scope.caches.open('inertia-unplugged-v1');
        await scope.caches.open('someone-elses-cache');

        const next = appShell(scope, { version: 'v2' });
        await next.install();
        await next.activate();

        expect([...stores.keys()].sort()).toEqual(['inertia-unplugged-v2', 'someone-elses-cache']);
    });

    it('refuses to install when the shell itself does not load', async () => {
        const { scope } = fakeScope({});

        await expect(appShell(scope, { version: 'v1' }).install()).rejects.toThrow(
            /answered 404/,
        );
    });
});

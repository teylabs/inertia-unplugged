import { describe, expect, it } from 'vitest';
import { LocalHttpClient } from '../client.js';
import { LocalProtocolError } from '../error.js';
import { defer } from '../props.js';
import { LocalRouter } from '../router.js';
import { page } from './anyPage.js';
import type { InertiaPage, LocalHandler } from '../types.js';

/**
 * A client with one broken route and one sound one, so every test can ask
 * the question that actually matters: after the bad payload is refused, does
 * the next correct navigation still work?
 *
 * That is the whole requirement. A malformed payload rendering into the page
 * tree is terminal — Vue cannot unmount the half-built tree, and every later
 * navigation fails until a reload. A rejected request is merely a failed
 * visit: loud, and survivable.
 */
function guardedClient(broken: LocalHandler): LocalHttpClient {
    const router = new LocalRouter();
    router.get('/broken', broken);
    router.get('/sound', () => page('App/Posts/Index', { total: 2 }));

    return new LocalHttpClient({ router, version: null });
}

async function survivesAfter(client: LocalHttpClient): Promise<void> {
    const response = await client.request({
        method: 'GET',
        url: '/sound',
    });

    expect(response.status).toBe(200);
    expect((response.data as InertiaPage).component).toBe('App/Posts/Index');
}

const requestBroken = (client: LocalHttpClient) =>
    client.request({ method: 'GET', url: '/broken' });

describe('the wedge guard', () => {
    it('refuses a handler that forgot to return, naming the route', async () => {
        const client = guardedClient((() => undefined) as never);

        await expect(requestBroken(client)).rejects.toThrow(LocalProtocolError);
        await expect(requestBroken(client)).rejects.toThrow(
            'the handler for GET /broken returned undefined',
        );

        await survivesAfter(client);
    });

    it('refuses a hand-built result that is not one of the known kinds', async () => {
        // The failure mode this catches: someone assembles a page object by
        // hand instead of calling page(), and it is ALMOST right.
        const client = guardedClient((() => ({
            component: 'X',
            props: {},
        })) as never);

        await expect(requestBroken(client)).rejects.toThrow(
            'returned an unknown result kind undefined',
        );

        await survivesAfter(client);
    });

    it('refuses a page with no component, which Inertia cannot resolve', async () => {
        const client = guardedClient(() => page('', { total: 1 }));

        await expect(requestBroken(client)).rejects.toThrow(
            'produced a page with no component',
        );

        await survivesAfter(client);
    });

    it('refuses props that are not an object', async () => {
        const client = guardedClient((() =>
            page('X', [1, 2] as never)) as never);

        await expect(requestBroken(client)).rejects.toThrow(
            'returned props that are an array, not an object',
        );

        await survivesAfter(client);
    });

    it('re-throws a handler exception as a named error, keeping the cause', async () => {
        const original = new Error('the store is closed');
        const client = guardedClient(() => {
            throw original;
        });

        const thrown = await requestBroken(client).catch(
            (error: unknown) => error,
        );

        expect(thrown).toBeInstanceOf(LocalProtocolError);
        expect((thrown as LocalProtocolError).message).toContain(
            'the handler for GET /broken threw',
        );
        // The original is what a human needs; the wrapper only says where.
        expect((thrown as LocalProtocolError).cause).toBe(original);
        expect((thrown as LocalProtocolError).request).toEqual({
            method: 'GET',
            url: '/broken',
        });

        await survivesAfter(client);
    });

    it('names the prop when a deferred resolver throws', async () => {
        const client = guardedClient(() =>
            page('Feed/Index', {
                totals: defer(() => {
                    throw new Error('nope');
                }),
            }),
        );

        // The full visit only announces it, so nothing has failed yet.
        await expect(requestBroken(client)).resolves.toMatchObject({
            status: 200,
        });

        await expect(
            client.request({
                method: 'GET',
                url: '/broken',
                headers: {
                    'X-Inertia-Partial-Data': 'totals',
                    'X-Inertia-Partial-Component': 'Feed/Index',
                },
            }),
        ).rejects.toThrow('resolving the prop "totals" for Feed/Index threw');

        await survivesAfter(client);
    });

    it('carries the named error through onMiss, which is unvalidated ground', async () => {
        const client = new LocalHttpClient({
            router: new LocalRouter(),
            version: null,
            onMiss: (() => ({ kind: 'nonsense' })) as never,
        });

        await expect(
            client.request({ method: 'GET', url: '/anything' }),
        ).rejects.toThrow(LocalProtocolError);
    });

    it('prefixes every refusal so it is searchable', async () => {
        const client = guardedClient((() => null) as never);

        await expect(requestBroken(client)).rejects.toThrow(/^inertia-unplugged: /);
    });
});

import { describe, expect, it } from 'vitest';
import type { InertiaPage } from '../../local-pages/types.js';
import { notePage } from '../current-page.js';
import type { HttpClientLike, HttpRequestLike, HttpResponseLike } from '../http.js';
import { storedPages, type StoredPage, type StoredPagesOptions } from '../pages.js';
import { memoryStore } from '../storage.js';

const DAY = 24 * 60 * 60 * 1000;

function page(component: string, url: string, props: Record<string, unknown> = {}, extra: Partial<InertiaPage> = {}): InertiaPage {
    return { component, url, props: { errors: {}, user: 7, ...props }, version: 'v1', ...extra };
}

/** A network that answers with the given pages, until `down` is set. */
function network() {
    const state = { down: false, next: null as InertiaPage | null, error: null as Error | null };
    const client: HttpClientLike = {
        async request(): Promise<HttpResponseLike> {
            if (state.down) {
                throw Object.assign(new Error('Network error'), { name: 'HttpNetworkError' });
            }

            if (state.error !== null) {
                throw state.error;
            }

            return { status: 200, headers: { 'x-inertia': 'true' }, data: JSON.stringify(state.next) };
        },
    };

    return { state, client };
}

const visit = (url: string, headers: Record<string, string> = {}): HttpRequestLike => ({
    method: 'GET',
    url,
    headers: { 'X-Inertia': 'true', ...headers },
});

function setup(options: Partial<StoredPagesOptions> = {}) {
    const clock = { now: Date.parse('2026-12-01T09:00:00Z') };
    const store = memoryStore<StoredPage>();
    const pages = storedPages({
        keep: ['Notes/Show', /^Notes\/Index/],
        scope: (current) => current.props.user as number | undefined,
        store,
        now: () => clock.now,
        ...options,
    });
    const net = network();

    return { pages, store, clock, net, client: pages.wrap(net.client) };
}

const body = (response: HttpResponseLike) => JSON.parse(response.data as string) as InertiaPage;

describe('a visited page', () => {
    it('comes back from the device when the network fails, marked stale until a visit fetches it again', async () => {
        const { client, net, pages, clock } = setup();

        net.state.next = page('Notes/Show', '/notes/n1', { title: 'Heron' });
        await client.request(visit('/notes/n1'));
        clock.now += 60_000;

        net.state.down = true;
        const offline = await client.request(visit('https://app.test/notes/n1#top'));

        expect(body(offline)).toMatchObject({ component: 'Notes/Show', props: { title: 'Heron', errors: {} } });
        expect(offline.headers['x-inertia-unplugged-stale']).toBe('2026-12-01T09:00:00.000Z');

        notePage(body(offline));
        expect(pages.stale).toEqual({ url: '/notes/n1', savedAt: '2026-12-01T09:00:00.000Z' });

        net.state.down = false;
        const fresh = await client.request(visit('/notes/n1'));
        notePage(body(fresh));
        expect(pages.stale).toBeNull();
    });

    it('is not served for a page never visited, a prefetch, a write, or an error the server answered', async () => {
        const { client, net } = setup();

        net.state.next = page('Notes/Show', '/notes/n1');
        await client.request(visit('/notes/n1'));
        net.state.down = true;

        await expect(client.request(visit('/notes/n2'))).rejects.toThrow('Network error');
        await expect(client.request(visit('/notes/n1', { Purpose: 'prefetch' }))).rejects.toThrow('Network error');
        await expect(client.request({ ...visit('/notes/n1'), method: 'PUT' })).rejects.toThrow('Network error');

        net.state.down = false;
        net.state.error = Object.assign(new Error('Request failed with status 500'), {
            name: 'HttpResponseError',
            response: { status: 500, headers: {}, data: '' },
        });
        await expect(client.request(visit('/notes/n1'))).rejects.toThrow('status 500');
    });

    it('is kept only for the components named, and never with validation errors or from a prefetch', async () => {
        const { client, net, store } = setup();

        net.state.next = page('Notes/Edit', '/notes/n1/edit');
        await client.request(visit('/notes/n1/edit'));
        net.state.next = page('Notes/Show', '/notes/n2', { errors: { title: 'Required' } });
        await client.request(visit('/notes/n2'));
        net.state.next = page('Notes/Show', '/notes/n3');
        await client.request(visit('/notes/n3', { Purpose: 'prefetch' }));
        net.state.next = page('Notes/Index', '/?tag=birds');
        await client.request(visit('/?tag=birds'));

        expect((await store.all()).map((entry) => entry.key)).toEqual(['/?tag=birds']);
    });
});

describe('clearing', () => {
    it('forgets everything when another person signs in, and keeps nothing while signed out', async () => {
        const { client, net, store } = setup();

        net.state.next = page('Notes/Show', '/notes/n1');
        await client.request(visit('/notes/n1'));
        net.state.next = page('Notes/Show', '/notes/n2', { user: 8 });
        await client.request(visit('/notes/n2'));

        expect((await store.all()).map((entry) => [entry.key, entry.scope])).toEqual([['/notes/n2', '8']]);

        net.state.next = page('Notes/Show', '/notes/n3', { user: null });
        await client.request(visit('/notes/n3'));
        expect(await store.all()).toEqual([]);
    });

    it('forgets everything on a new asset version, and on clear()', async () => {
        const { client, net, store, pages } = setup();

        net.state.next = page('Notes/Show', '/notes/n1');
        await client.request(visit('/notes/n1'));
        net.state.next = page('Notes/Show', '/notes/n2', {}, { version: 'v2' });
        await client.request(visit('/notes/n2'));
        expect((await store.all()).map((entry) => entry.key)).toEqual(['/notes/n2']);

        await pages.clear();
        expect(await store.all()).toEqual([]);
    });

    it('drops copies past maxAge and beyond maxEntries, oldest first', async () => {
        const { client, net, store, clock } = setup({ maxEntries: 2, maxAge: 2 * DAY });

        for (const id of ['n1', 'n2', 'n3']) {
            net.state.next = page('Notes/Show', `/notes/${id}`);
            await client.request(visit(`/notes/${id}`));
            clock.now += 60_000;
        }

        expect((await store.all()).map((entry) => entry.key).sort()).toEqual(['/notes/n2', '/notes/n3']);

        clock.now += 3 * DAY;
        net.state.down = true;
        await expect(client.request(visit('/notes/n3'))).rejects.toThrow('Network error');
    });
});

describe('deferred and merge props', () => {
    it('folds a deferred prop into the copy, and serves the copy complete, with nothing left to fetch', async () => {
        const { client, net } = setup();

        net.state.next = page('Notes/Show', '/notes/n1', { title: 'Heron', sightings: [1, 2] }, {
            deferredProps: { default: ['related'] },
            mergeProps: ['sightings'],
        });
        await client.request(visit('/notes/n1'));

        net.state.next = page('Notes/Show', '/notes/n1', { related: ['n4'], sightings: [3] }, { mergeProps: ['sightings'] });
        await client.request(visit('/notes/n1', { 'X-Inertia-Partial-Component': 'Notes/Show', 'X-Inertia-Partial-Data': 'related,sightings' }));

        net.state.down = true;
        const served = body(await client.request(visit('/notes/n1')));

        expect(served.props).toMatchObject({ title: 'Heron', related: ['n4'], sightings: [1, 2] });
        expect(served.deferredProps).toBeUndefined();
        expect(served.mergeProps).toBeUndefined();
    });
});

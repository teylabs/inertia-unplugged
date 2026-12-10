import { describe, expect, it } from 'vitest';
import { LocalHttpClient } from '../client.js';
import { asHttpClient, initialPage, toCorePage } from '../core.js';
import { LocalProtocolError } from '../error.js';
import { LocalRouter } from '../router.js';
import { page } from './anyPage.js';
import type { InertiaPage, LocalResponse } from '../types.js';

function client(
    build: (r: LocalRouter) => void,
    version: string | null = 'v1',
) {
    const router = new LocalRouter();
    build(router);
    return new LocalHttpClient({ router, version });
}

const handlerPage: InertiaPage = {
    component: 'Posts/Show',
    props: { post: { uid: 'abc' } },
    url: '/posts/abc',
    version: 'v1',
};

describe('toCorePage', () => {
    it('FILLS the three fields a handler has no business returning', () => {
        // `rescuedProps` and `flash` come from a server, `rememberedState`
        // from the client. The core defaults all three at runtime, so this
        // only bites where the type is checked: the initial page.
        const core = toCorePage(handlerPage);

        expect(core.rescuedProps).toEqual([]);
        expect(core.flash).toEqual({});
        expect(core.rememberedState).toEqual({});
    });

    it('defaults errors without overwriting the ones a page carries', () => {
        expect(toCorePage(handlerPage).props.errors).toEqual({});
        expect(
            toCorePage({
                ...handlerPage,
                props: { errors: { name: 'Required' } },
            }).props.errors,
        ).toEqual({ name: 'Required' });
    });

    it('carries the protocol fields through untouched', () => {
        const core = toCorePage({ ...handlerPage, mergeProps: ['rows'] });

        expect(core.component).toBe('Posts/Show');
        expect(core.url).toBe('/posts/abc');
        expect(core.version).toBe('v1');
        expect(core.mergeProps).toEqual(['rows']);
        expect(core.props.post).toEqual({ uid: 'abc' });
    });
});

describe('initialPage', () => {
    it('fetches the cold load through the client’s own request path', async () => {
        let seen = '';
        const c = client((r) =>
            r.get('/posts/{post}', (ctx) => {
                seen = ctx.url;
                return page('Posts/Show', { uid: ctx.params.post });
            }),
        );

        const core = await initialPage(c, '/posts/abc?filter=open');

        // Path AND query: a cold load onto a filtered list has to honour it.
        expect(seen).toBe('/posts/abc?filter=open');
        expect(core.component).toBe('Posts/Show');
        expect(core.props.uid).toBe('abc');
        expect(core.rescuedProps).toEqual([]);
    });

    it('claims the client’s own version, so a cold load never mismatches', async () => {
        class SpyClient extends LocalHttpClient {
            claimed: unknown;

            async request(
                config: Parameters<LocalHttpClient['request']>[0],
            ): Promise<LocalResponse> {
                this.claimed = config.headers?.['X-Inertia-Version'];

                return super.request(config);
            }
        }

        const router = new LocalRouter();
        router.get('/x', () => page('X'));
        const spy = new SpyClient({ router, version: 'build-9' });

        expect((await initialPage(spy, '/x')).version).toBe('build-9');
        expect(spy.claimed).toBe('build-9');
    });

    it('parses a page a client chose to serialise', async () => {
        const serialising = {
            version: null,
            request: async (): Promise<LocalResponse> => ({
                status: 200,
                headers: {},
                data: JSON.stringify(handlerPage),
            }),
        } as unknown as LocalHttpClient;

        expect((await initialPage(serialising, '/posts/abc')).component).toBe(
            'Posts/Show',
        );
    });

    it('names a control response instead of parsing an empty body', async () => {
        // A 409 carries no page. On a cold load there is no mounted app to
        // fail the visit for, so `JSON.parse('')` would be the only signal.
        const stale = {
            version: 'v2',
            request: async (): Promise<LocalResponse> => ({
                status: 409,
                headers: { 'x-inertia-location': '/x' },
                data: '',
            }),
        } as unknown as LocalHttpClient;

        await expect(initialPage(stale, '/x')).rejects.toBeInstanceOf(
            LocalProtocolError,
        );
    });
});

describe('asHttpClient', () => {
    it('is the identity — the cast is a type, not a wrapper', async () => {
        const c = client((r) => r.get('/x', () => page('X')));

        expect(asHttpClient(c)).toBe(c);

        // And the object the core is handed still answers a request, with
        // the page OBJECT the core's `getDataFromResponse()` passes through.
        const response = await asHttpClient(c).request({
            method: 'get',
            url: '/x',
        });

        expect(typeof response.data).toBe('object');
    });
});

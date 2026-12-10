import { describe, expect, it } from 'vitest';
import { LocalHttpClient, headerValue } from '../client.js';
import { errors, redirect } from '../index.js';
import { LocalRouter, matchPattern } from '../router.js';
import { page } from './anyPage.js';
import type { InertiaPage } from '../types.js';

function client(
    build: (r: LocalRouter) => void,
    version: string | null = 'v1',
) {
    const router = new LocalRouter();
    build(router);
    return new LocalHttpClient({ router, version });
}

const body = (response: { data: InertiaPage | string }) =>
    response.data as InertiaPage;

describe('matchPattern', () => {
    it('matches literal and parameterised segments', () => {
        expect(matchPattern('/app/posts', '/app/posts')).toEqual({});
        expect(
            matchPattern('/app/posts/{post}', '/app/posts/12'),
        ).toEqual({ post: '12' });
        expect(
            matchPattern(
                '/app/posts/{post}/edit',
                '/app/posts/12/edit',
            ),
        ).toEqual({ post: '12' });
    });

    it('is indifferent to surrounding slashes', () => {
        expect(matchPattern('app/posts', '/app/posts/')).toEqual({});
    });

    it('refuses a length mismatch, a literal mismatch, and an empty parameter', () => {
        expect(
            matchPattern('/app/posts/{post}', '/app/posts'),
        ).toBeNull();
        expect(matchPattern('/app/posts', '/app/clients')).toBeNull();
        // `/posts//edit` must not satisfy `/posts/{post}/edit`.
        expect(
            matchPattern('/app/posts/{post}/edit', '/app/posts//edit'),
        ).toBeNull();
    });

    it('decodes a parameter, because a slug can be encoded', () => {
        expect(matchPattern('/o/{slug}', '/o/hello%20world')).toEqual({
            slug: 'hello world',
        });
    });
});

describe('LocalHttpClient', () => {
    it('answers a page in the shape the Inertia core expects', async () => {
        const c = client((r) =>
            r.get('/app/posts', () =>
                page('App/Posts/Index', { total: 2 }),
            ),
        );

        const response = await c.request({
            method: 'get',
            url: '/app/posts',
        });

        expect(response.status).toBe(200);
        expect(response.headers['x-inertia']).toBe('true');
        expect(body(response)).toEqual({
            component: 'App/Posts/Index',
            // `errors` defaults to {} — the page object spec requires it.
            props: { errors: {}, total: 2 },
            url: '/app/posts',
            version: 'v1',
        });
        expect(response.headers.vary).toBe('X-Inertia');
    });

    it('returns the page object, not a JSON string', async () => {
        // getDataFromResponse() passes a non-string straight through, so
        // serialising here would only be parsed straight back.
        const c = client((r) => r.get('/x', () => page('X')));

        expect(
            typeof (await c.request({ method: 'GET', url: '/x' })).data,
        ).toBe('object');
    });

    it('hands the handler its params, query and parsed body', async () => {
        let seen: Record<string, unknown> = {};
        const c = client((r) =>
            r.put('/app/posts/{post}', (ctx) => {
                seen = {
                    params: ctx.params,
                    q: ctx.query.get('from'),
                    body: ctx.body,
                    method: ctx.method,
                };
                return page('App/Posts/Edit');
            }),
        );

        await c.request({
            method: 'put',
            url: '/app/posts/7?from=index',
            data: { number: 'TL-0007' },
        });

        expect(seen).toEqual({
            params: { post: '7' },
            q: 'index',
            body: { number: 'TL-0007' },
            method: 'PUT',
        });
    });

    it('parses a JSON string body and a FormData body alike', async () => {
        const bodies: Record<string, unknown>[] = [];
        const c = client((r) =>
            r.post('/x', (ctx) => {
                bodies.push(ctx.body);
                return page('X');
            }),
        );

        await c.request({
            method: 'POST',
            url: '/x',
            data: JSON.stringify({ a: '1' }),
        });

        const form = new FormData();
        form.append('b', '2');
        await c.request({ method: 'POST', url: '/x', data: form });

        expect(bodies).toEqual([{ a: '1' }, { b: '2' }]);
    });

    /**
     * A real server answers a write with 303 and the browser follows it, so
     * Inertia only ever sees the destination page. Following it here is what
     * lets a local handler be written exactly like its server counterpart.
     */
    it('follows a redirect internally and returns the destination page', async () => {
        const c = client((r) => {
            r.post('/app/posts', () => redirect('/app/posts/9/edit'));
            r.get('/app/posts/{post}/edit', (ctx) =>
                page('App/Posts/Edit', { id: ctx.params.post }),
            );
        });

        const response = await c.request({
            method: 'POST',
            url: '/app/posts',
            data: {},
        });

        expect(body(response).component).toBe('App/Posts/Edit');
        expect(body(response).props).toEqual({ errors: {}, id: '9' });
        expect(body(response).url).toBe('/app/posts/9/edit');
    });

    it('sends validation errors back to the referring page as props.errors', async () => {
        const c = client((r) => {
            r.get('/app/clients/create', () =>
                page('App/Clients/Create', { form: 'blank' }),
            );
            r.post('/app/clients', () =>
                errors({ name: 'A name is required.' }),
            );
        });

        const response = await c.request({
            method: 'POST',
            url: '/app/clients',
            data: { name: '' },
            headers: { Referer: '/app/clients/create' },
        });

        expect(body(response).component).toBe('App/Clients/Create');
        // The page's own props survive alongside the errors.
        expect(body(response).props).toEqual({
            form: 'blank',
            errors: { name: 'A name is required.' },
        });
        // The default {} must not survive alongside real errors.
        expect(body(response).props.errors).toEqual({
            name: 'A name is required.',
        });
    });

    describe('partial reloads', () => {
        const partial = (headers: Record<string, string>) =>
            client((r) =>
                r.get('/app/posts', () =>
                    page('App/Posts/Index', {
                        rows: [1],
                        totals: 'x',
                        filters: 'y',
                    }),
                ),
            ).request({ method: 'GET', url: '/app/posts', headers });

        it('returns only the requested props', async () => {
            const response = await partial({
                'X-Inertia-Partial-Data': 'rows,totals',
                'X-Inertia-Partial-Component': 'App/Posts/Index',
            });

            // `errors` rides along: it is an always-present prop, not page
            // data, so a partial does not strip it.
            expect(Object.keys(body(response).props)).toEqual([
                'errors',
                'rows',
                'totals',
            ]);
        });

        it('honours X-Inertia-Partial-Except', async () => {
            const response = await partial({
                'X-Inertia-Partial-Except': 'filters',
                'X-Inertia-Partial-Component': 'App/Posts/Index',
            });

            expect(Object.keys(body(response).props)).not.toContain('filters');
            expect(Object.keys(body(response).props)).toContain('rows');
        });

        it('ignores a partial requested for a DIFFERENT component', async () => {
            // A partial is only meaningful against the component it was asked
            // for; honouring it blindly would strip props the new page needs.
            const response = await partial({
                'X-Inertia-Partial-Data': 'rows',
                'X-Inertia-Partial-Component': 'App/Clients/Index',
            });

            expect(Object.keys(body(response).props)).toEqual([
                'errors',
                'rows',
                'totals',
                'filters',
            ]);
        });
    });

    /**
     * The spec answers a version mismatch with a 409 carrying
     * `X-Inertia-Location` and NO `X-Inertia` header: it tells the client to
     * navigate, not to render. Locally that means the app was redeployed
     * under a running tab.
     */
    it('answers a stale asset version with a 409 control response', async () => {
        const c = client((r) => r.get('/x', () => page('X')), 'v2');

        const response = await c.request({
            method: 'GET',
            url: '/x',
            headers: { 'X-Inertia-Version': 'v1' },
        });

        expect(response.status).toBe(409);
        expect(response.headers['x-inertia-location']).toBe('/x');
        expect(response.headers['x-inertia-version']).toBe('v2');
        expect(response.headers['x-inertia']).toBeUndefined();
    });

    it('never answers a WRITE with a mismatch 409', async () => {
        // Spec: a non-GET never receives a mismatch 409 — telling the client
        // to go and reload would throw the write away. The GET redirect that
        // follows one still may.
        const c = client((r) => r.post('/x', () => page('X')), 'v2');

        const response = await c.request({
            method: 'POST',
            url: '/x',
            headers: { 'X-Inertia-Version': 'v1' },
        });

        expect(response.status).toBe(200);
    });

    it('serves normally when the version matches, or when none is claimed', async () => {
        const c = client((r) => r.get('/x', () => page('X')), 'v2');

        expect(
            (
                await c.request({
                    method: 'GET',
                    url: '/x',
                    headers: { 'X-Inertia-Version': 'v2' },
                })
            ).status,
        ).toBe(200);
        expect((await c.request({ method: 'GET', url: '/x' })).status).toBe(
            200,
        );
    });

    it('throws a named error when nothing matches, rather than failing silently', async () => {
        const c = client((r) => r.get('/known', () => page('Known')));

        await expect(
            c.request({ method: 'GET', url: '/unknown' }),
        ).rejects.toThrow('inertia-unplugged: no handler for GET /unknown');
    });

    it('lets onMiss answer for routes the local tier does not implement', async () => {
        const router = new LocalRouter();
        const c = new LocalHttpClient({
            router,
            version: null,
            onMiss: () => page('errors/NotAvailableOffline'),
        });

        expect(
            body(await c.request({ method: 'GET', url: '/anything' }))
                .component,
        ).toBe('errors/NotAvailableOffline');
    });

    it('matches in registration order, as Laravel does', async () => {
        const c = client((r) => {
            r.get('/app/posts/create', () => page('App/Posts/Create'));
            r.get('/app/posts/{post}', () => page('App/Posts/Show'));
        });

        expect(
            body(
                await c.request({ method: 'GET', url: '/app/posts/create' }),
            ).component,
        ).toBe('App/Posts/Create');
        expect(
            body(await c.request({ method: 'GET', url: '/app/posts/5' }))
                .component,
        ).toBe('App/Posts/Show');
    });
});

/**
 * `LocalRequestConfig.headers` is `Record<string, unknown>` because the core's
 * `HttpRequestHeaders` is. Narrowing it to `Record<string, string>` was
 * unsound — a parameter type is contravariant, so a client cannot promise to
 * accept less than the core promises to send.
 */
describe('request headers', () => {
    it('reads a header the core set to a non-string, rather than refusing it', () => {
        // The core's own axios adapter sets `Content-Type: false` for a
        // binary body, and `visit({ headers })` passes user values through.
        const config = {
            method: 'GET',
            url: '/x',
            headers: { 'Content-Type': false, 'X-Retry': 2 },
        };

        expect(headerValue(config, 'Content-Type')).toBe('false');
        expect(headerValue(config, 'X-Retry')).toBe('2');
    });

    it('reads an absent, empty or non-primitive header as absent', () => {
        // An object could only ever fail a comparison; failing it as "not
        // sent" is the same answer with a clearer shape.
        const config = {
            method: 'GET',
            url: '/x',
            headers: { A: null, B: undefined, C: { nope: true } },
        };

        expect(headerValue(config, 'A')).toBeUndefined();
        expect(headerValue(config, 'B')).toBeUndefined();
        expect(headerValue(config, 'C')).toBeUndefined();
        expect(headerValue(config, 'D')).toBeUndefined();
        expect(headerValue({ method: 'GET', url: '/x' }, 'A')).toBeUndefined();
    });

    it('still honours a partial reload when a sibling header is not a string', async () => {
        const c = client((r) =>
            r.get('/app/posts', () =>
                page('App/Posts/Index', { rows: [1], totals: 'x' }),
            ),
        );

        const response = await c.request({
            method: 'GET',
            url: '/app/posts',
            headers: {
                'Content-Type': false,
                'X-Inertia-Partial-Data': 'rows',
                'X-Inertia-Partial-Component': 'App/Posts/Index',
            },
        });

        expect(Object.keys(body(response).props)).toEqual(['errors', 'rows']);
    });

    it('compares a version claimed as a non-string by its wire form', async () => {
        // A version that looks like a number is the realistic way this
        // arrives: a build id of `2` is `2`, not `'2'`, to whoever set it.
        const c = client((r) => r.get('/x', () => page('X')), '2');

        expect(
            (
                await c.request({
                    method: 'GET',
                    url: '/x',
                    headers: { 'X-Inertia-Version': 2 },
                })
            ).status,
        ).toBe(200);
        expect(
            (
                await c.request({
                    method: 'GET',
                    url: '/x',
                    headers: { 'X-Inertia-Version': 3 },
                })
            ).status,
        ).toBe(409);
    });
});

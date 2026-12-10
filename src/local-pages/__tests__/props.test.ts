import { describe, expect, it, vi } from 'vitest';
import { LocalHttpClient } from '../client.js';
import { deepMerge, defer, merge } from '../props.js';
import { LocalRouter } from '../router.js';
import { page } from './anyPage.js';
import type { InertiaPage } from '../types.js';

/**
 * A client serving one route, named distinctively so nothing here collides
 * with a helper in a sibling test file.
 */
function propsClient(props: Record<string, unknown>): LocalHttpClient {
    const router = new LocalRouter();
    router.get('/x', () => page('Feed/Index', props));

    return new LocalHttpClient({ router, version: null });
}

const pageOf = (response: { data: InertiaPage | string }) =>
    response.data as InertiaPage;

const visit = (client: LocalHttpClient, headers: Record<string, string> = {}) =>
    client.request({ method: 'GET', url: '/x', headers });

/** The partial reload the client issues for a deferred group. */
const reloadOnly = (client: LocalHttpClient, only: string) =>
    visit(client, {
        'X-Inertia-Partial-Data': only,
        'X-Inertia-Partial-Component': 'Feed/Index',
    });

describe('deferred props', () => {
    it('omits a deferred prop on a full visit and announces it instead', async () => {
        const resolver = vi.fn(() => ['a', 'b']);
        const response = await visit(
            propsClient({ user: 'jasper', permissions: defer(resolver) }),
        );

        // Announced, not resolved: the callback must not have run at all,
        // or deferring bought nothing.
        expect(resolver).not.toHaveBeenCalled();
        expect(pageOf(response).props).toEqual({
            errors: {},
            user: 'jasper',
        });
        expect(pageOf(response).deferredProps).toEqual({
            default: ['permissions'],
        });
    });

    it('groups deferred props so the client can fetch them in parallel', async () => {
        const response = await visit(
            propsClient({
                permissions: defer(() => []),
                teams: defer(() => [], 'attributes'),
                projects: defer(() => [], 'attributes'),
            }),
        );

        expect(pageOf(response).deferredProps).toEqual({
            default: ['permissions'],
            attributes: ['teams', 'projects'],
        });
    });

    it('resolves a deferred prop on the follow-up partial reload', async () => {
        const client = propsClient({
            user: 'jasper',
            permissions: defer(() => ['edit']),
        });

        const response = await reloadOnly(client, 'permissions');

        expect(pageOf(response).props).toEqual({
            errors: {},
            permissions: ['edit'],
        });
        // `deferredProps` is a full-visit field. Re-announcing it would
        // leave the client waiting for a request it has already made.
        expect(pageOf(response).deferredProps).toBeUndefined();
    });

    it('announces nothing when no prop is deferred', async () => {
        const response = await visit(propsClient({ user: 'jasper' }));

        expect(pageOf(response).deferredProps).toBeUndefined();
    });
});

describe('merge props', () => {
    it('labels a root merge', async () => {
        const response = await visit(propsClient({ tags: merge(['Vue']) }));

        expect(pageOf(response).props.tags).toEqual(['Vue']);
        expect(pageOf(response).mergeProps).toEqual(['tags']);
    });

    it('targets a nested path, and an explicit append replaces the root one', async () => {
        const response = await visit(
            propsClient({
                posts: merge({ data: [{ id: 1 }] }).append('data', 'id'),
            }),
        );

        expect(pageOf(response).mergeProps).toEqual(['posts.data']);
        // `'<propPath>.<keyField>'`, split on the last dot by the client.
        expect(pageOf(response).matchPropsOn).toEqual(['posts.data.id']);
    });

    it('appends and prepends different paths of the same prop', async () => {
        const response = await visit(
            propsClient({
                forum: merge({}).append('posts').prepend('announcements'),
            }),
        );

        expect(pageOf(response).mergeProps).toEqual(['forum.posts']);
        expect(pageOf(response).prependProps).toEqual(['forum.announcements']);
    });

    it('labels a deep merge and its matchers', async () => {
        const response = await visit(
            propsClient({
                chat: deepMerge({ messages: [], online: 12 }).matchOn(
                    'messages.id',
                ),
            }),
        );

        expect(pageOf(response).deepMergeProps).toEqual(['chat']);
        expect(pageOf(response).matchPropsOn).toEqual(['chat.messages.id']);
        expect(pageOf(response).mergeProps).toBeUndefined();
    });

    it('takes a resolver, the way the PHP adapter takes a closure', async () => {
        const response = await visit(
            propsClient({ tags: merge(async () => ['Vue']) }),
        );

        expect(pageOf(response).props.tags).toEqual(['Vue']);
    });

    it('emits no merge metadata for a prop the partial reload dropped', async () => {
        // Metadata is emitted alongside the props that carry it. Labelling a
        // prop that is not in the response would tell the client to merge
        // something it was never sent.
        const client = propsClient({
            tags: merge(['Vue']),
            filters: 'y',
        });

        const response = await reloadOnly(client, 'filters');

        expect(Object.keys(pageOf(response).props)).toEqual([
            'errors',
            'filters',
        ]);
        expect(pageOf(response).mergeProps).toBeUndefined();
    });
});

describe('composed prop behaviour', () => {
    it('defers a prop and labels it mergeable once it arrives', async () => {
        const client = propsClient({
            results: defer(() => ({ data: [{ id: 1 }] })).deepMerge(),
        });

        // The full visit announces it and says nothing about merging, since
        // there is no value yet to merge into.
        const full = await visit(client);
        expect(full.data).toMatchObject({
            deferredProps: { default: ['results'] },
        });
        expect(pageOf(full).deepMergeProps).toBeUndefined();

        // The follow-up carries both the value and its merge label.
        const followUp = await reloadOnly(client, 'results');
        expect(pageOf(followUp).props.results).toEqual({ data: [{ id: 1 }] });
        expect(pageOf(followUp).deepMergeProps).toEqual(['results']);
    });
});

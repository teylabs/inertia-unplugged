import { beforeEach, describe, expect, it } from 'vitest';
import { notePage } from '../current-page.js';
import type { HttpClientLike, HttpRequestLike, HttpResponseLike } from '../http.js';
import { saveQueue, type NetworkStatus, type QueuedSave, type SaveQueueOptions } from '../queue.js';
import { memoryStore, type DeviceStore } from '../storage.js';

function network(online: boolean) {
    const listeners = new Set<(online: boolean) => void>();
    const status: NetworkStatus & { set(value: boolean): void } = {
        get online() {
            return online;
        },
        subscribe(listener) {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
        set(value) {
            online = value;
            listeners.forEach((listener) => listener(value));
        },
    };

    return status;
}

const page = (component: string, props: Record<string, unknown> = {}, url = '/') => ({
    status: 200,
    headers: { 'x-inertia': 'true' },
    data: JSON.stringify({ component, props: { errors: {}, ...props }, url, version: 'v1' }),
});

const offlineError = () => Object.assign(new Error('Network error'), { name: 'HttpNetworkError' });
const httpError = (response: HttpResponseLike) =>
    Object.assign(new Error(`Request failed with status ${String(response.status)}`), { name: 'HttpResponseError', response });

/** A server that answers with `answer`, and records what it was sent. */
function server(answer: (request: HttpRequestLike) => HttpResponseLike | Error = () => page('Notes/Show')) {
    const sent: HttpRequestLike[] = [];
    const client: HttpClientLike = {
        async request(config) {
            sent.push(config);
            const result = answer(config);

            if (result instanceof Error) {
                throw result;
            }

            if (result.status >= 400) {
                throw httpError(result);
            }

            return result;
        },
    };

    return { client, sent };
}

function queue(client: HttpClientLike, net: NetworkStatus, store: DeviceStore<QueuedSave>, extra: Partial<SaveQueueOptions> = {}) {
    return saveQueue({ store, client: () => client, network: net, retryAfter: 0, ...extra });
}

const edit = (key: string, title: string, base = 1) => ({
    key,
    method: 'put' as const,
    url: `/notes/${key}`,
    data: { title, version: base },
    fields: { title },
    base,
});

beforeEach(() => {
    notePage({ component: 'Notes/Index', props: { errors: {}, user: 7 }, url: '/', version: 'v1' });
});

describe('a save made offline', () => {
    it('waits on the device, then goes out in order, as an Inertia request with its intent key', async () => {
        const net = network(false);
        const { client, sent } = server();
        const store = memoryStore<QueuedSave>();
        const saves = queue(client, net, store);

        const first = await saves.enqueue(edit('n1', 'Heron'));
        const second = await saves.enqueue(edit('n2', 'Ferns'));

        expect(sent).toHaveLength(0);
        expect(saves.snapshot).toMatchObject({ pending: 2, syncing: false, failed: 0, conflicted: 0 });
        expect(await store.all()).toHaveLength(2);

        net.set(true);
        await saves.flush();

        expect(sent.map((request) => request.url)).toEqual(['/notes/n1', '/notes/n2']);
        expect(sent[0]).toMatchObject({ method: 'put', data: { title: 'Heron', version: 1 } });
        expect(sent[0]!.headers).toMatchObject({ 'X-Inertia': 'true', 'X-Inertia-Version': 'v1', 'Idempotency-Key': first.id });
        expect(sent[1]!.headers!['Idempotency-Key']).toBe(second.id);
        expect(first.id).not.toBe(second.id);
        expect(saves.snapshot.pending).toBe(0);
        expect(await store.all()).toHaveLength(0);
    });

    it('survives a reload, and a save a closed tab left mid-send goes again under the same key', async () => {
        const store = memoryStore<QueuedSave>();
        const before = queue(server().client, network(false), store);
        const kept = await before.enqueue(edit('n1', 'Heron'));

        // The tab closed while this one was on the wire.
        await store.put(kept.id, { ...(await store.get(kept.id))!, state: 'syncing' });

        const { client, sent } = server();
        const after = queue(client, network(true), store);

        await after.ready;
        await after.flush();

        expect(sent).toHaveLength(1);
        expect(sent[0]!.headers!['Idempotency-Key']).toBe(kept.id);
        expect(after.snapshot.pending).toBe(0);
    });

    it('stays pending when the network drops mid-replay, and stops there to keep the order', async () => {
        const { client, sent } = server(() => offlineError());
        const saves = queue(client, network(true), memoryStore());

        await saves.enqueue(edit('n1', 'Heron'));
        await saves.enqueue(edit('n2', 'Ferns'));
        await saves.flush();

        // Each attempt tries the oldest save, and n2 never jumps ahead of it.
        expect(new Set(sent.map((request) => request.url))).toEqual(new Set(['/notes/n1']));
        expect(saves.snapshot.saves.map((save) => save.state)).toEqual(['pending', 'pending']);
    });

    it('replaces an unsent save of the same form, keeping its place and the version it started from', async () => {
        const net = network(false);
        const { client, sent } = server();
        const saves = queue(client, net, memoryStore());

        await saves.enqueue(edit('n1', 'Heron'));
        await saves.enqueue(edit('n2', 'Ferns'));
        await saves.enqueue(edit('n1', 'Grey heron', 4));

        expect(saves.snapshot.pending).toBe(2);
        net.set(true);
        await saves.flush();

        expect(sent.map((request) => request.data)).toEqual([
            { title: 'Grey heron', version: 4 },
            { title: 'Ferns', version: 1 },
        ]);
    });
});

describe('a conflict', () => {
    it('is an HTTP 409 by default, and holds the save and later saves of that form, not other forms', async () => {
        const { client, sent } = server((request) =>
            request.url === '/notes/n1' ? { status: 409, headers: {}, data: '{"error":"stale"}' } : page('Notes/Show'),
        );
        const net = network(false);
        const saves = queue(client, net, memoryStore());

        await saves.enqueue(edit('n1', 'Heron'));
        await saves.enqueue(edit('n2', 'Ferns'));
        net.set(true);
        await saves.flush();

        expect(saves.snapshot).toMatchObject({ pending: 0, conflicted: 1, failed: 0 });
        expect(saves.forKey('n1')[0]).toMatchObject({ state: 'conflict', problem: { reason: 'conflict', status: 409 } });
        expect(sent.map((request) => request.url)).toEqual(['/notes/n1', '/notes/n2']);

        // A newer edit of the held form is still "mine": it joins the held save, unsent.
        await saves.enqueue(edit('n1', 'Grey heron'));
        await saves.flush();

        expect(sent).toHaveLength(2);
        expect(saves.forKey('n1')).toHaveLength(1);
        expect(saves.forKey('n1')[0]).toMatchObject({ state: 'conflict', data: { title: 'Grey heron' } });
    });

    it('is a named key in the validation errors by default, and never sends again on its own', async () => {
        let answer = page('Notes/Edit', { errors: { conflict: 'This note changed since you opened it.' } });
        const { client, sent } = server(() => answer);
        const saves = queue(client, network(true), memoryStore());

        await saves.enqueue(edit('n1', 'Heron'));
        await saves.flush();
        await saves.flush();

        expect(sent).toHaveLength(1);
        expect(saves.forKey('n1')[0]!.problem).toMatchObject({ reason: 'conflict', message: 'This note changed since you opened it.' });

        // Keep mine: resend at the version the server has now.
        answer = page('Notes/Show');
        await saves.resend(saves.forKey('n1')[0]!.id, { data: { title: 'Heron', version: 2 }, base: 2 });
        await saves.flush();

        expect(sent[1]!.data).toEqual({ title: 'Heron', version: 2 });
        expect(saves.snapshot.saves).toHaveLength(0);
    });

    it('follows the form\'s own rule: a key in an error bag counts, and another error is a failure', async () => {
        const rule = { status: [], errors: ['stale_write'] };
        let answer: HttpResponseLike = page('Jobs/Estimate', { errors: { estimate: { stale_write: 'This job changed since you edited.' } } });
        const { client } = server(() => answer);
        const saves = queue(client, network(true), memoryStore());

        await saves.enqueue({ ...edit('job:5', 'x'), conflict: rule });
        await saves.flush();
        expect(saves.forKey('job:5')[0]).toMatchObject({ state: 'conflict' });
        await saves.discard(saves.forKey('job:5')[0]!.id);

        // Past the estimate stage: an ordinary error, not a conflict.
        answer = page('Jobs/Estimate', { errors: { lock_version: 'This job is past estimating.' } });
        await saves.enqueue({ ...edit('job:5', 'y'), conflict: rule });
        await saves.flush();
        expect(saves.forKey('job:5')[0]).toMatchObject({ state: 'failed', problem: { reason: 'validation' } });

        // Under this rule a 409 is not a conflict either.
        await saves.discard(saves.forKey('job:5')[0]!.id);
        answer = { status: 409, headers: {}, data: '' };
        await saves.enqueue({ ...edit('job:5', 'z'), conflict: rule });
        await saves.flush();
        expect(saves.forKey('job:5')[0]).toMatchObject({ state: 'failed', problem: { reason: 'http', status: 409 } });
    });
});

describe('failures', () => {
    it('counts an expired session as failed, kept for a retry', async () => {
        let status = 419;
        const { client, sent } = server(() => (status === 200 ? page('Notes/Show') : { status, headers: {}, data: '' }));
        const saves = queue(client, network(true), memoryStore());

        await saves.enqueue(edit('n1', 'Heron'));
        await saves.flush();
        expect(saves.snapshot).toMatchObject({ failed: 1, pending: 0 });
        expect(saves.forKey('n1')[0]!.problem!.message).toMatch(/sign in/i);

        status = 200;
        await saves.retry(saves.forKey('n1')[0]!.id);
        await saves.flush();
        expect(sent).toHaveLength(2);
        expect(saves.snapshot.saves).toHaveLength(0);
    });

    it('takes an asset-version 409 after the redirect as landed, not as a conflict', async () => {
        const { client } = server(() => ({ status: 409, headers: { 'x-inertia-location': '/notes/n1' }, data: '' }));
        const saves = queue(client, network(true), memoryStore());

        await saves.enqueue(edit('n1', 'Heron'));
        await saves.flush();

        expect(saves.snapshot.saves).toHaveLength(0);
    });
});

describe('scope', () => {
    it('sends only the saves of the person signed in, and counts a sign-in page as a failure', async () => {
        const scope = (current: { props: Record<string, unknown> }) => current.props.user as number | undefined;
        const net = network(false);
        const { client, sent } = server((request) => (request.url === '/notes/n2' ? page('Auth/Login', {}) : page('Notes/Show', { user: 7 })));
        const saves = queue(client, net, memoryStore(), { scope });

        await saves.enqueue(edit('n1', 'Heron'));
        notePage({ component: 'Notes/Index', props: { errors: {}, user: 8 }, url: '/', version: 'v1' });
        await saves.enqueue(edit('n3', 'Not mine to send'));
        notePage({ component: 'Notes/Index', props: { errors: {}, user: 7 }, url: '/', version: 'v1' });
        await saves.enqueue(edit('n2', 'Ferns'));

        net.set(true);
        await saves.flush();

        expect(sent.map((request) => request.url)).toEqual(['/notes/n1', '/notes/n2']);
        expect(saves.forKey('n2')[0]).toMatchObject({ state: 'failed', problem: { reason: 'signed-out' } });
        expect(saves.forKey('n3')[0]).toMatchObject({ state: 'pending', scope: '8' });
    });
});

describe('a save queued behind one on the wire', () => {
    it('goes at the version the first one brought back, not as a false conflict', async () => {
        // A server with a version check: a save at an old version is a conflict.
        let version = 1;
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const sent: HttpRequestLike[] = [];
        const client: HttpClientLike = {
            async request(config) {
                sent.push(config);

                if (sent.length === 1) {
                    await gate;
                }

                const body = config.data as { version: number };

                if (body.version !== version) {
                    return page('Notes/Edit', { errors: { conflict: 'Changed.' }, note: { version } }, '/notes/n1/edit');
                }

                version += 1;

                return page('Notes/Show', { note: { version } }, '/notes/n1');
            },
        };
        const saves = queue(client, network(true), memoryStore());
        const rebase = { from: 'note.version', field: 'version' };

        await saves.enqueue({ ...edit('n1', 'Heron'), rebase });
        // The first save is on the wire; the next edit queues behind it, at the same version.
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(saves.forKey('n1')[0]!.state).toBe('syncing');
        await saves.enqueue({ ...edit('n1', 'Grey heron'), rebase });

        release();
        await saves.flush();

        expect(sent.map((request) => request.data)).toEqual([
            { title: 'Heron', version: 1 },
            { title: 'Grey heron', version: 2 },
        ]);
        expect(saves.snapshot).toMatchObject({ conflicted: 0, failed: 0, pending: 0 });
        expect(version).toBe(3);
    });
});


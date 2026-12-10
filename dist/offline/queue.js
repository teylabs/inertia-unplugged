import { onlineStatus } from '../pwa/online.js';
import { currentPage, onPage } from './current-page.js';
import { isCancelled, isNetworkError, pageOf, responseHeader, responseOf, } from './http.js';
import { deviceStore } from './storage.js';
export const defaultConflictRule = { status: [409], errors: ['conflict'] };
export function saveQueue(options = {}) {
    const store = options.store ?? deviceStore('inertia-unplugged:saves');
    const network = options.network ?? browserNetwork();
    const rule = (own) => ({
        status: own?.status ?? options.conflict?.status ?? defaultConflictRule.status,
        errors: own?.errors ?? options.conflict?.errors ?? defaultConflictRule.errors,
    });
    const idempotency = options.idempotencyHeader === undefined ? 'Idempotency-Key' : options.idempotencyHeader;
    const retryAfter = options.retryAfter ?? 30_000;
    const listeners = new Set();
    const settledListeners = new Set();
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inertia-unplugged:saves');
    // Another tab's change: never what keeps a test runner or a worker alive.
    channel?.unref?.();
    let saves = [];
    let syncing = false;
    let flushing = null;
    let again = false;
    let timer;
    const scopeNow = () => {
        if (options.scope === undefined) {
            return undefined;
        }
        const page = currentPage();
        if (page === null) {
            return undefined;
        }
        const scope = options.scope(page);
        return scope === null || scope === undefined ? null : String(scope);
    };
    const snapshot = () => ({
        saves: saves.map((save) => ({ ...save })),
        pending: saves.filter((save) => save.state === 'pending' || save.state === 'syncing').length,
        syncing,
        failed: saves.filter((save) => save.state === 'failed').length,
        conflicted: saves.filter((save) => save.state === 'conflict').length,
        durable: store.durable,
    });
    const notify = () => {
        const current = snapshot();
        for (const listener of listeners) {
            listener(current);
        }
    };
    /*
     * Every read of the store into memory and every write runs one after
     * another. Without that, a reload that read the store before a delete
     * finished would bring the deleted save back, and send it again.
     */
    let chain = Promise.resolve();
    const serial = (work) => {
        const next = chain.then(work, work);
        chain = next.catch(() => undefined);
        return next;
    };
    const changed = () => {
        channel?.postMessage('changed');
        notify();
    };
    const load = () => serial(async () => {
        saves = (await store.all()).sort((a, b) => a.seq - b.seq);
    });
    /** Write a save that is still in the queue; one discarded meanwhile stays gone. */
    const persist = async (save) => {
        await serial(async () => {
            const index = saves.findIndex((entry) => entry.id === save.id);
            if (index === -1) {
                return;
            }
            saves[index] = save;
            await store.put(save.id, save);
        });
        changed();
    };
    const remove = async (id) => {
        await serial(async () => {
            saves = saves.filter((save) => save.id !== id);
            await store.delete(id);
        });
        changed();
    };
    const ready = (async () => {
        await load();
        // A save left `syncing` by a closed tab may or may not have landed.
        // Send it again; its intent key lets the server tell.
        for (const save of saves.filter((entry) => entry.state === 'syncing')) {
            await persist({ ...save, state: 'pending' });
        }
        notify();
    })();
    channel?.addEventListener('message', () => {
        if (!syncing) {
            void load().then(notify);
        }
    });
    const settle = (settled) => {
        for (const listener of settledListeners) {
            listener(settled);
        }
    };
    /** Send one save and say what became of it. */
    const send = async (save, client) => {
        const version = currentPage()?.version;
        let response;
        try {
            response = await client.request({
                method: save.method,
                url: save.url,
                data: save.data,
                headers: {
                    Accept: 'text/html, application/xhtml+xml',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-Inertia': 'true',
                    ...(version === undefined || version === null ? {} : { 'X-Inertia-Version': version }),
                    ...(idempotency === null ? {} : { [idempotency]: save.id }),
                    ...options.headers?.(),
                },
            });
        }
        catch (error) {
            const answered = responseOf(error);
            if (answered === null) {
                if (isNetworkError(error) || isCancelled(error)) {
                    return 'offline';
                }
                return {
                    outcome: 'failed',
                    save: {
                        ...save,
                        problem: { reason: 'error', message: error instanceof Error ? error.message : String(error) },
                    },
                };
            }
            response = answered;
        }
        return classify(save, response);
    };
    const classify = (save, response) => {
        const status = response.status;
        // A 409 carrying X-Inertia-Location is Inertia's asset-version
        // mismatch on the page AFTER the save's redirect: the save landed,
        // and the app was redeployed under it.
        if (status === 409 && responseHeader(response, 'x-inertia-location') !== undefined) {
            return { outcome: 'synced', save, page: null };
        }
        if (save.conflict.status.includes(status)) {
            return {
                outcome: 'conflict',
                save: { ...save, problem: { reason: 'conflict', status, message: 'The record changed on the server.' } },
            };
        }
        if (status >= 400) {
            return {
                outcome: 'failed',
                save: {
                    ...save,
                    problem: {
                        reason: 'http',
                        status,
                        message: status === 419 || status === 401
                            ? 'The session expired. Sign in again, then retry.'
                            : `The server answered ${String(status)}.`,
                    },
                },
            };
        }
        const page = pageOf(response);
        const errors = flatErrors(page?.props.errors);
        const named = save.conflict.errors.find((key) => key in errors);
        if (named !== undefined) {
            return {
                outcome: 'conflict',
                save: { ...save, problem: { reason: 'conflict', status, errors, message: errors[named] } },
            };
        }
        if (Object.keys(errors).length > 0) {
            return {
                outcome: 'failed',
                save: {
                    ...save,
                    problem: { reason: 'validation', status, errors, message: Object.values(errors)[0] },
                },
            };
        }
        // Redirected to a sign-in page: the save did not land.
        if (page !== null && options.scope !== undefined) {
            const scope = options.scope(page);
            if (scope === null || scope === undefined) {
                return {
                    outcome: 'failed',
                    save: {
                        ...save,
                        problem: { reason: 'signed-out', status, message: 'Signed out. Sign in again, then retry.' },
                    },
                };
            }
        }
        return { outcome: 'synced', save, page };
    };
    const run = async () => {
        await ready;
        await load();
        const scope = scopeNow();
        const held = new Set();
        for (const save of [...saves]) {
            if (options.scope !== undefined && (scope === undefined || save.scope !== scope)) {
                continue;
            }
            if (save.state === 'failed' || save.state === 'conflict') {
                held.add(save.key);
                continue;
            }
            if (held.has(save.key)) {
                continue;
            }
            const client = options.client?.() ?? null;
            if (!network.online || client === null) {
                return;
            }
            syncing = true;
            save.state = 'syncing';
            save.attempts += 1;
            await persist(save);
            const result = await send(save, client);
            if (result === 'offline') {
                save.state = 'pending';
                await persist(save);
                schedule();
                return;
            }
            if (result.outcome === 'synced') {
                await remove(save.id);
                await rebaseNext(save, result.page);
            }
            else {
                Object.assign(save, result.save, { state: result.outcome });
                held.add(save.key);
                await persist(save);
            }
            settle({ ...result, save: { ...save } });
        }
    };
    /** The next unsent save of the form goes at the version the landed one brought back. */
    const rebaseNext = async (landed, page) => {
        const rule = landed.rebase;
        const version = rule === undefined || page === null ? undefined : read(page.props, rule.from);
        if (rule === undefined || (typeof version !== 'number' && typeof version !== 'string')) {
            return;
        }
        const next = saves.find((entry) => entry.key === landed.key && entry.state === 'pending');
        if (next !== undefined) {
            await persist({ ...next, base: version, data: write(next.data, (next.rebase ?? rule).field, version) });
        }
    };
    const schedule = () => {
        clearTimeout(timer);
        if (retryAfter > 0) {
            timer = setTimeout(() => void flush(), retryAfter);
        }
    };
    const flush = () => {
        if (flushing !== null) {
            again = true;
            return flushing;
        }
        const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
        // One tab sends at a time, so two tabs never replay the same save.
        const exclusive = () => locks === undefined ? run() : locks.request('inertia-unplugged:saves', run).then(() => undefined);
        flushing = (async () => {
            do {
                again = false;
                await exclusive().catch(() => undefined);
                syncing = false;
            } while (again);
        })().finally(() => {
            flushing = null;
            notify();
        });
        return flushing;
    };
    network.subscribe((online) => {
        if (online) {
            void flush();
        }
    });
    // The first page tells the queue whose saves it may send.
    onPage(() => {
        if (saves.some((save) => save.state === 'pending')) {
            void flush();
        }
    });
    const find = (id) => {
        const save = saves.find((entry) => entry.id === id);
        if (save === undefined) {
            throw new Error(`inertia-unplugged: no queued save ${id}`);
        }
        return save;
    };
    const unpend = async (id, change) => {
        await ready;
        await serial(async () => {
            const save = find(id);
            Object.assign(save, change, { state: 'pending' });
            delete save.problem;
            await store.put(save.id, save);
        });
        changed();
        void flush();
    };
    return {
        ready,
        get snapshot() {
            return snapshot();
        },
        get online() {
            return network.online;
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        onSettled(listener) {
            settledListeners.add(listener);
            return () => settledListeners.delete(listener);
        },
        async enqueue(input) {
            await ready;
            const queued = await serial(async () => {
                const scope = options.scope === undefined ? null : (scopeNow() ?? null);
                const last = saves.filter((entry) => entry.key === input.key).at(-1);
                const save = {
                    id: intentKey(),
                    key: input.key,
                    method: input.method,
                    url: input.url,
                    data: plain(input.data),
                    ...(input.fields === undefined ? {} : { fields: plain(input.fields) }),
                    base: input.base ?? null,
                    ...(input.rebase === undefined ? {} : { rebase: input.rebase }),
                    page: currentPage()?.url ?? null,
                    conflict: rule(input.conflict),
                    scope,
                    state: input.held === undefined ? 'pending' : 'conflict',
                    ...(input.held === undefined ? {} : { problem: input.held }),
                    attempts: 0,
                    seq: Math.max(0, ...saves.map((entry) => entry.seq)) + 1,
                    createdAt: new Date().toISOString(),
                };
                const coalesce = options.coalesce !== false && input.held === undefined && last !== undefined;
                if (coalesce && (last.state === 'conflict' || last.state === 'failed')) {
                    // The form's save is held for a choice. A newer edit of the
                    // same form is still "mine": it replaces the held content and
                    // waits with it, rather than queueing behind it at a stale version.
                    Object.assign(last, {
                        data: save.data,
                        ...(save.fields === undefined ? {} : { fields: save.fields }),
                    });
                    await store.put(last.id, last);
                    return { ...last };
                }
                if (coalesce && last.state === 'pending') {
                    // Unsent, so nothing on the server knows it: the newer edit
                    // takes its place, its position and the version it started from.
                    Object.assign(save, { seq: last.seq, base: last.base, createdAt: last.createdAt });
                    saves = saves.filter((entry) => entry.id !== last.id);
                    await store.delete(last.id);
                }
                saves.push(save);
                saves.sort((a, b) => a.seq - b.seq);
                await store.put(save.id, save);
                return { ...save };
            });
            changed();
            void flush();
            return queued;
        },
        flush,
        resend: (id, update) => unpend(id, {
            data: plain(update.data),
            ...(update.base === undefined ? {} : { base: update.base }),
            attempts: 0,
        }),
        retry: (id) => unpend(id, {}),
        async discard(id) {
            await ready;
            await remove(id);
            void flush();
        },
        forKey: (key) => saves.filter((save) => save.key === key).map((save) => ({ ...save })),
        async clear() {
            await ready;
            await serial(async () => {
                await store.clear();
                saves = [];
            });
            changed();
        },
    };
}
function read(value, path) {
    return path
        .split('.')
        .reduce((at, key) => (typeof at === 'object' && at !== null ? at[key] : undefined), value);
}
/** A copy of `data` with `path` set to `value`. */
function write(data, path, value) {
    const copy = plain(data);
    const keys = path.split('.');
    let at = copy;
    for (const key of keys.slice(0, -1)) {
        at[key] = typeof at[key] === 'object' && at[key] !== null ? at[key] : {};
        at = at[key];
    }
    at[keys.at(-1)] = value;
    return copy;
}
/**
 * Validation errors as one flat map. Inertia sends an error bag's errors
 * nested under the bag's name; a conflict key is looked for in both.
 */
function flatErrors(errors) {
    if (typeof errors !== 'object' || errors === null) {
        return {};
    }
    const flat = {};
    for (const [key, value] of Object.entries(errors)) {
        if (typeof value === 'string') {
            flat[key] = value;
        }
        else if (Array.isArray(value)) {
            flat[key] = String(value[0] ?? '');
        }
        else if (typeof value === 'object' && value !== null) {
            Object.assign(flat, flatErrors(value));
        }
    }
    return flat;
}
function browserNetwork() {
    return typeof window === 'undefined'
        ? { online: true, subscribe: () => () => undefined }
        : onlineStatus();
}
function intentKey() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
/** A JSON copy: IndexedDB refuses functions and Vue proxies, and the queue must not share objects with a live form. */
function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

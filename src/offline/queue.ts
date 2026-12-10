import { onlineStatus } from '../pwa/online.js';
import { currentPage, onPage } from './current-page.js';
import {
    isCancelled,
    isNetworkError,
    pageOf,
    responseHeader,
    responseOf,
    type HttpClientLike,
    type HttpResponseLike,
} from './http.js';
import type { InertiaPage } from '../local-pages/types.js';
import { deviceStore, type DeviceStore } from './storage.js';

/**
 * Queued saves that sync later.
 *
 * A save made while offline is written to IndexedDB with the version of the
 * record it was edited from (`base`) and an intent key (`id`, sent as
 * `Idempotency-Key`). When the network returns, the queue sends the saves
 * one at a time, oldest first, as Inertia requests, and reads each answer:
 *
 * - **Synced.** A page with no errors. The save leaves the queue.
 * - **Conflict.** The server says the record moved on since `base`: an HTTP
 *   status from the form's rule (409 by default) or a named key in the
 *   page's validation errors (`conflict` by default). The save stays in the
 *   queue, unsent, until the person chooses: `resend()` at the new version
 *   (keep mine), or `discard()` (take theirs, or edit and save again).
 * - **Failed.** Any other refusal: validation errors, a 4xx or 5xx, or a
 *   replay that landed on a signed-out page. It stays, with the reason, for
 *   `retry()` or `discard()`.
 * - **Still offline.** No answer at all. It stays pending, and the queue
 *   tries again when the network returns, or after `retryAfter`.
 *
 * A held save (conflict or failed) also holds every later save of the same
 * form, because those were made on top of it. Saves of other forms go on.
 *
 * ⚠ Not a guarantee of exactly-once delivery. If the network drops after the
 * server applied a save but before the answer arrived, the save is sent
 * again with the same `Idempotency-Key`. A server that honours the key
 * answers it once; a server that checks a version answers the second one as
 * a conflict, which the person sees, rather than applying it twice.
 */

export type SaveState = 'pending' | 'syncing' | 'failed' | 'conflict';

export type SaveMethod = 'post' | 'put' | 'patch' | 'delete';

/**
 * How a server says "this record changed since you loaded it". Plain data,
 * because it is stored with each save and must survive a reload.
 */
export interface ConflictRule {
    /** Response statuses that mean a conflict. Default `[409]`. */
    status: number[];
    /** Keys in the page's validation errors that mean a conflict. Default `['conflict']`. */
    errors: string[];
}

export const defaultConflictRule: ConflictRule = { status: [409], errors: ['conflict'] };

/**
 * Where a landed save's new version is, so the next queued save of the same
 * form goes at it. Plain data, stored with each save.
 *
 * A save queued while an earlier one of the same form is still unsent or on
 * the wire was made at the version the earlier one started from. Without
 * this, it reaches the server at that old version and comes back as a
 * conflict the person didn't cause.
 */
export interface RebaseRule {
    /** Dot path to the new version in the props of the page the save answered with, such as `note.version`. */
    from: string;
    /** Dot path to the version in the request body, such as `version` or `lock_version`. */
    field: string;
}

export interface SaveProblem {
    /** `validation`: the page came back with errors. `http`: a 4xx or 5xx. `signed-out`: the replay landed on a page with no signed-in scope. `error`: anything else. */
    reason: 'conflict' | 'validation' | 'http' | 'signed-out' | 'error';
    status?: number;
    /** The validation errors the page carried, if any. */
    errors?: Record<string, string>;
    message: string;
}

export interface QueuedSave {
    /** The intent key: unique per save, sent as `Idempotency-Key`. */
    id: string;
    /** The form this save belongs to, such as `note:12`. */
    key: string;
    method: SaveMethod;
    url: string;
    /** The request body, exactly as it will be sent. */
    data: Record<string, unknown>;
    /** The form's own fields, to put back into the form for "edit". */
    fields?: Record<string, unknown>;
    /** The version of the record the edit was made from. */
    base: string | number | null;
    /** How to move the next save of this form onto the version this one brings back. */
    rebase?: RebaseRule;
    /** The page the form was on, for a "resolve" link. */
    page: string | null;
    conflict: ConflictRule;
    /** Whose save it is (see `scope` on the queue). Only that person's saves are sent. */
    scope: string | null;
    state: SaveState;
    problem?: SaveProblem;
    attempts: number;
    /** Order in the queue. */
    seq: number;
    createdAt: string;
}

export interface SaveInput {
    key: string;
    method: SaveMethod;
    url: string;
    data: Record<string, unknown>;
    fields?: Record<string, unknown>;
    base?: string | number | null;
    conflict?: Partial<ConflictRule>;
    /** Move the next save of this form onto the version this one brings back. See `RebaseRule`. */
    rebase?: RebaseRule;
    /**
     * Put the save straight into `conflict`, as when an online save came back
     * as one: the person chooses here too, rather than in a second UI.
     */
    held?: SaveProblem;
}

export interface QueueSnapshot {
    saves: QueuedSave[];
    /** Saves waiting to be sent, including the one being sent. */
    pending: number;
    syncing: boolean;
    failed: number;
    conflicted: number;
    /** False when IndexedDB was unavailable: saves won't survive a reload. */
    durable: boolean;
}

export type Settled =
    | { outcome: 'synced'; save: QueuedSave; page: InertiaPage | null }
    | { outcome: 'conflict' | 'failed'; save: QueuedSave };

export interface NetworkStatus {
    readonly online: boolean;
    subscribe(listener: (online: boolean) => void): () => void;
}

export interface SaveQueueOptions {
    /** Where saves live. Default IndexedDB, `inertia-unplugged:saves`. */
    store?: DeviceStore<QueuedSave>;
    /** The HTTP client saves are sent through. `createOffline().wrap()` sets it. */
    client?: () => HttpClientLike | null;
    /** Online status. Default `navigator.onLine` and its events. */
    network?: NetworkStatus;
    /** Whose data the page on screen holds. Saves of another scope wait. */
    scope?: (page: InertiaPage) => string | number | null | undefined;
    /** The conflict rule for saves that don't name their own. */
    conflict?: Partial<ConflictRule>;
    /** The header the intent key goes in. Default `Idempotency-Key`; `null` sends none. */
    idempotencyHeader?: string | null;
    /** Extra headers for every replay, read at send time. */
    headers?: () => Record<string, string>;
    /** Try again this long after a replay found no network, in ms. Default 30 s; 0 never. */
    retryAfter?: number;
    /** A new save of a form replaces its unsent pending one. Default `true`. */
    coalesce?: boolean;
}

export interface SaveQueue {
    /** Resolves once saves kept from an earlier visit are loaded. */
    readonly ready: Promise<void>;
    readonly snapshot: QueueSnapshot;
    /** What the queue's network status says now. A save made while false goes straight to the queue. */
    readonly online: boolean;
    subscribe(listener: (snapshot: QueueSnapshot) => void): () => void;
    /** Call `listener` as each save is synced, conflicted or failed. */
    onSettled(listener: (settled: Settled) => void): () => void;
    /** Add a save. It is sent at once when online, in order. */
    enqueue(input: SaveInput): Promise<QueuedSave>;
    /** Send what can be sent now. Safe to call any time. */
    flush(): Promise<void>;
    /** Keep mine: send a held save again, at the version now on the server. */
    resend(id: string, update: { data: Record<string, unknown>; base?: string | number | null }): Promise<void>;
    /** Try a failed save again as it is. */
    retry(id: string): Promise<void>;
    /** Drop a save without sending it: take theirs, or edit and save again. */
    discard(id: string): Promise<void>;
    /** Every save of one form, oldest first. */
    forKey(key: string): QueuedSave[];
    /** Drop every save. */
    clear(): Promise<void>;
}

export function saveQueue(options: SaveQueueOptions = {}): SaveQueue {
    const store = options.store ?? deviceStore<QueuedSave>('inertia-unplugged:saves');
    const network = options.network ?? browserNetwork();
    const rule = (own?: Partial<ConflictRule>): ConflictRule => ({
        status: own?.status ?? options.conflict?.status ?? defaultConflictRule.status,
        errors: own?.errors ?? options.conflict?.errors ?? defaultConflictRule.errors,
    });
    const idempotency = options.idempotencyHeader === undefined ? 'Idempotency-Key' : options.idempotencyHeader;
    const retryAfter = options.retryAfter ?? 30_000;
    const listeners = new Set<(snapshot: QueueSnapshot) => void>();
    const settledListeners = new Set<(settled: Settled) => void>();
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inertia-unplugged:saves');

    // Another tab's change: never what keeps a test runner or a worker alive.
    (channel as { unref?: () => void } | null)?.unref?.();

    let saves: QueuedSave[] = [];
    let syncing = false;
    let flushing: Promise<void> | null = null;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const scopeNow = (): string | null | undefined => {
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

    const snapshot = (): QueueSnapshot => ({
        saves: saves.map((save) => ({ ...save })),
        pending: saves.filter((save) => save.state === 'pending' || save.state === 'syncing').length,
        syncing,
        failed: saves.filter((save) => save.state === 'failed').length,
        conflicted: saves.filter((save) => save.state === 'conflict').length,
        durable: store.durable,
    });

    const notify = (): void => {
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
    let chain: Promise<unknown> = Promise.resolve();
    const serial = <T>(work: () => Promise<T>): Promise<T> => {
        const next = chain.then(work, work);

        chain = next.catch(() => undefined);

        return next;
    };

    const changed = (): void => {
        channel?.postMessage('changed');
        notify();
    };

    const load = (): Promise<void> =>
        serial(async () => {
            saves = (await store.all()).sort((a, b) => a.seq - b.seq);
        });

    /** Write a save that is still in the queue; one discarded meanwhile stays gone. */
    const persist = async (save: QueuedSave): Promise<void> => {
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

    const remove = async (id: string): Promise<void> => {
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

    const settle = (settled: Settled): void => {
        for (const listener of settledListeners) {
            listener(settled);
        }
    };

    /** Send one save and say what became of it. */
    const send = async (save: QueuedSave, client: HttpClientLike): Promise<'offline' | Settled> => {
        const version = currentPage()?.version;
        let response: HttpResponseLike;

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
        } catch (error) {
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

    const classify = (save: QueuedSave, response: HttpResponseLike): Settled => {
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
                        message:
                            status === 419 || status === 401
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
                save: { ...save, problem: { reason: 'conflict', status, errors, message: errors[named]! } },
            };
        }

        if (Object.keys(errors).length > 0) {
            return {
                outcome: 'failed',
                save: {
                    ...save,
                    problem: { reason: 'validation', status, errors, message: Object.values(errors)[0]! },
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

    const run = async (): Promise<void> => {
        await ready;
        await load();

        const scope = scopeNow();
        const held = new Set<string>();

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
            } else {
                Object.assign(save, result.save, { state: result.outcome });
                held.add(save.key);
                await persist(save);
            }

            settle({ ...result, save: { ...save } });
        }
    };

    /** The next unsent save of the form goes at the version the landed one brought back. */
    const rebaseNext = async (landed: QueuedSave, page: InertiaPage | null): Promise<void> => {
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

    const schedule = (): void => {
        clearTimeout(timer);

        if (retryAfter > 0) {
            timer = setTimeout(() => void flush(), retryAfter);
        }
    };

    const flush = (): Promise<void> => {
        if (flushing !== null) {
            again = true;

            return flushing;
        }

        const locks = typeof navigator === 'undefined' ? undefined : (navigator as Navigator).locks;
        // One tab sends at a time, so two tabs never replay the same save.
        const exclusive = (): Promise<void> =>
            locks === undefined ? run() : locks.request('inertia-unplugged:saves', run).then(() => undefined);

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

    const find = (id: string): QueuedSave => {
        const save = saves.find((entry) => entry.id === id);

        if (save === undefined) {
            throw new Error(`inertia-unplugged: no queued save ${id}`);
        }

        return save;
    };

    const unpend = async (id: string, change: Partial<QueuedSave>): Promise<void> => {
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
                const save: QueuedSave = {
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

        resend: (id, update) =>
            unpend(id, {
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

function read(value: unknown, path: string): unknown {
    return path
        .split('.')
        .reduce<unknown>((at, key) => (typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined), value);
}

/** A copy of `data` with `path` set to `value`. */
function write(data: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
    const copy = plain(data);
    const keys = path.split('.');
    let at: Record<string, unknown> = copy;

    for (const key of keys.slice(0, -1)) {
        at[key] = typeof at[key] === 'object' && at[key] !== null ? at[key] : {};
        at = at[key] as Record<string, unknown>;
    }

    at[keys.at(-1)!] = value;

    return copy;
}

/**
 * Validation errors as one flat map. Inertia sends an error bag's errors
 * nested under the bag's name; a conflict key is looked for in both.
 */
function flatErrors(errors: unknown): Record<string, string> {
    if (typeof errors !== 'object' || errors === null) {
        return {};
    }

    const flat: Record<string, string> = {};

    for (const [key, value] of Object.entries(errors)) {
        if (typeof value === 'string') {
            flat[key] = value;
        } else if (Array.isArray(value)) {
            flat[key] = String(value[0] ?? '');
        } else if (typeof value === 'object' && value !== null) {
            Object.assign(flat, flatErrors(value));
        }
    }

    return flat;
}

function browserNetwork(): NetworkStatus {
    return typeof window === 'undefined'
        ? { online: true, subscribe: () => () => undefined }
        : onlineStatus();
}

function intentKey(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }

    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** A JSON copy: IndexedDB refuses functions and Vue proxies, and the queue must not share objects with a live form. */
function plain<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

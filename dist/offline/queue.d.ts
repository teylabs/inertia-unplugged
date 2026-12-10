import { type HttpClientLike } from './http.js';
import type { InertiaPage } from '../local-pages/types.js';
import { type DeviceStore } from './storage.js';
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
export declare const defaultConflictRule: ConflictRule;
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
export type Settled = {
    outcome: 'synced';
    save: QueuedSave;
    page: InertiaPage | null;
} | {
    outcome: 'conflict' | 'failed';
    save: QueuedSave;
};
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
    resend(id: string, update: {
        data: Record<string, unknown>;
        base?: string | number | null;
    }): Promise<void>;
    /** Try a failed save again as it is. */
    retry(id: string): Promise<void>;
    /** Drop a save without sending it: take theirs, or edit and save again. */
    discard(id: string): Promise<void>;
    /** Every save of one form, oldest first. */
    forKey(key: string): QueuedSave[];
    /** Drop every save. */
    clear(): Promise<void>;
}
export declare function saveQueue(options?: SaveQueueOptions): SaveQueue;

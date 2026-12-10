/**
 * Vue 3 bindings for Inertia Unplugged.
 *
 * Composables only, and unstyled: they hand back reactive state and leave
 * the markup to the app. `useOfflineForm` drives an Inertia `useForm()`
 * instance, so this entry point needs `@inertiajs/core` (one copy, as ever). The local pages module needs no binding at all; it
 * plugs into `createInertiaApp` from `@inertiajs/vue3` as it is.
 */
import { router, type VisitOptions } from '@inertiajs/core';
import { computed, onScopeDispose, readonly, ref, shallowRef, type Ref, type ShallowRef } from 'vue';
import type { StalePage, StoredPages } from '../offline/pages.js';
import {
    defaultConflictRule,
    type ConflictRule,
    type QueuedSave,
    type QueueSnapshot,
    type RebaseRule,
    type SaveMethod,
    type SaveProblem,
    type SaveQueue,
    type SaveState,
} from '../offline/queue.js';
import {
    onlineStatus,
    type OnlineTarget,
} from '../pwa/online.js';
import {
    watchInstallPrompt,
    type InstallOutcome,
    type InstallTarget,
} from '../pwa/install-prompt.js';

/**
 * `true` while the browser reports a network. See `onlineStatus()` for why
 * `true` means "worth trying" rather than "the server will answer".
 */
export function useOnline(target?: OnlineTarget): Readonly<Ref<boolean>> {
    const status = onlineStatus(target);
    const online = ref(status.online);

    onScopeDispose(status.subscribe((value) => (online.value = value)));

    return readonly(online);
}

export interface UseInstallPrompt {
    /** True while an install can be offered from your own button. */
    canInstall: Readonly<Ref<boolean>>;
    /** True once installed, or when already running as an installed app. */
    installed: Readonly<Ref<boolean>>;
    /** Show the browser's install dialog. Call it from a click handler. */
    install(): Promise<InstallOutcome>;
}

/**
 * The browser's install prompt, behind your own button.
 *
 * ⚠ Call `watchInstallPrompt()` in the app's entry file too. Chromium fires
 * the event once, early, and a component that mounts after it has missed it.
 * Both calls share one watcher.
 */
export function useInstallPrompt(target?: InstallTarget): UseInstallPrompt {
    const prompt = watchInstallPrompt(target);
    const canInstall = ref(prompt.available);
    const installed = ref(prompt.installed);

    onScopeDispose(
        prompt.subscribe(() => {
            canInstall.value = prompt.available;
            installed.value = prompt.installed;
        }),
    );

    return {
        canInstall: readonly(canInstall),
        installed: readonly(installed),
        install: () => prompt.install(),
    };
}

/**
 * The save queue's state, for a status pill: `pending`, `syncing`, `failed`,
 * `conflicted`, every save, and whether it survives a reload (`durable`).
 */
export function useOfflineQueue(saves: SaveQueue): Readonly<ShallowRef<QueueSnapshot>> {
    const state = shallowRef(saves.snapshot);

    onScopeDispose(saves.subscribe((snapshot) => (state.value = snapshot)));
    void saves.ready.then(() => (state.value = saves.snapshot));

    return state;
}

/**
 * The page on screen, when it is a stored copy rather than the server's:
 * `{ url, savedAt }`, or `null`. Use it for a "Saved copy from 9:40" banner.
 */
export function useStalePage(pages: StoredPages | null): Readonly<ShallowRef<StalePage | null>> {
    const state = shallowRef(pages?.stale ?? null);

    if (pages !== null) {
        onScopeDispose(pages.subscribe((stale) => (state.value = stale)));
    }

    return state;
}

/** The parts of an Inertia `useForm()` this reads and drives. */
export interface OfflineFormTarget<T extends object> {
    data(): T;
    transform(callback: (data: T) => object): unknown;
    submit(method: SaveMethod, url: string, options?: Partial<VisitOptions>): void;
    defaults(fields?: Partial<T>): unknown;
    clearErrors(...fields: string[]): unknown;
}

export interface OfflineFormOptions<T extends object> {
    /** The queue, `createOffline().saves`. */
    saves: SaveQueue;
    /** Names this form across reloads, such as `note:12`. One queue entry per key at a time. */
    key: string;
    /** The version of the record the form edits, read from the page's props. */
    base?: () => string | number | null;
    /**
     * The request body for the form's fields, read at send time. Put the
     * version in here (`{ ...fields, version: props.note.version }`), so a
     * "keep mine" resend goes at the version now on the server.
     */
    data?: (fields: T) => Record<string, unknown>;
    /** How this server says "changed since you loaded it". Default: 409, or an error named `conflict`. */
    conflict?: Partial<ConflictRule>;
    /**
     * Where the version is in the page a save answers with, and in the body,
     * such as `{ from: 'note.version', field: 'version' }`. An edit queued
     * while an earlier save of this form is still on its way then goes at the
     * version that save brought back, not as a false conflict.
     */
    rebase?: RebaseRule;
    /** The server's copy as form fields, from the page's props. Used by `takeTheirs()` and `edit()`. */
    fresh?: () => T;
    /** Fetch the server's copy again. Default `router.reload()`. */
    reload?: () => Promise<void>;
    /** Called when a queued save of this form reaches the server. Default: reload the page. */
    onSynced?: (save: QueuedSave) => void;
}

export interface OfflineVisitOptions extends Partial<VisitOptions> {
    /** Called when the save went to the queue instead of the server. */
    onQueued?: (save: QueuedSave) => void;
}

export interface UseOfflineForm<T extends object> {
    /** Save: straight to the server when it can, into the queue when it can't. */
    submit(method: SaveMethod, url: string, options?: OfflineVisitOptions): void;
    /** This form's newest queued save, or `null` when nothing is waiting. */
    save: Readonly<ShallowRef<QueuedSave | null>>;
    /** Its state: `pending`, `syncing`, `conflict`, `failed`, or `null`. */
    state: Readonly<Ref<SaveState | null>>;
    /** When a queued save of this form last reached the server. */
    synced: Readonly<Ref<string | null>>;
    /** Conflict: fetch the server's copy, then send mine again at its version. */
    keepMine(): Promise<void>;
    /** Conflict: drop mine and show the server's copy. */
    takeTheirs(): Promise<void>;
    /** Conflict: fetch the server's copy, put my edits back in the form, and let the person save again. */
    edit(): Promise<void>;
    /** Failed: send it again as it is, such as after signing back in. */
    retry(): Promise<void>;
}

/**
 * An Inertia form whose saves survive having no network.
 *
 * ```ts
 * const form = useForm({ title: props.note.title, body: props.note.body })
 * const offline = useOfflineForm(form, {
 *     saves,
 *     key: `note:${props.note.id}`,
 *     base: () => props.note.version,
 *     data: (fields) => ({ ...fields, version: props.note.version }),
 *     fresh: () => ({ title: props.note.title, body: props.note.body }),
 * })
 *
 * offline.submit('put', `/notes/${props.note.id}`)
 * ```
 *
 * Online, `submit()` is `form.submit()`. Offline, or when the request finds
 * no network, or when this form already has a save waiting (so saves stay
 * in order), the save goes into the queue. A conflict answered online is
 * held in the queue too, so there is one place to choose.
 *
 * When the form opens with a save of its own still waiting, its fields go
 * back into the form, so a reload shows the person's edits, not the older
 * copy on the server.
 */
export function useOfflineForm<T extends object>(
    form: OfflineFormTarget<T>,
    options: OfflineFormOptions<T>,
): UseOfflineForm<T> {
    const { saves, key } = options;
    const rule = { ...defaultConflictRule, ...options.conflict };
    const save = shallowRef<QueuedSave | null>(null);
    const synced = ref<string | null>(null);
    const latest = (): QueuedSave | null => saves.forKey(key).at(-1) ?? null;
    const body = (fields: T): Record<string, unknown> =>
        options.data === undefined ? (fields as Record<string, unknown>) : options.data(fields);
    const reload =
        options.reload ??
        (() => new Promise<void>((resolve) => router.reload({ onFinish: () => resolve() })));
    const fill = (fields: Record<string, unknown> | undefined): void => {
        if (fields !== undefined) {
            Object.assign(form, fields);
        }
    };

    onScopeDispose(saves.subscribe(() => (save.value = latest())));
    onScopeDispose(
        saves.onSettled((settled) => {
            if (settled.save.key !== key || settled.outcome !== 'synced') {
                return;
            }

            synced.value = new Date().toISOString();

            if (options.onSynced !== undefined) {
                options.onSynced(settled.save);
            } else {
                void reload();
            }
        }),
    );

    void saves.ready.then(() => {
        save.value = latest();
        fill(save.value?.fields);
    });

    const enqueue = (method: SaveMethod, url: string, fields: T, held?: SaveProblem): Promise<QueuedSave> =>
        saves.enqueue({
            key,
            method,
            url,
            data: body(fields),
            fields: fields as Record<string, unknown>,
            base: options.base?.() ?? null,
            conflict: rule,
            ...(options.rebase === undefined ? {} : { rebase: options.rebase }),
            ...(held === undefined ? {} : { held }),
        });

    const resolveWith = async (work: (held: QueuedSave) => Promise<void>): Promise<void> => {
        const held = latest();

        if (held !== null) {
            await work(held);
        }
    };

    return {
        save,
        state: computed(() => save.value?.state ?? null),
        synced: readonly(synced),

        submit(method, url, visit = {}) {
            const fields = JSON.parse(JSON.stringify(form.data())) as T;
            const queue = (held?: SaveProblem): void =>
                void enqueue(method, url, fields, held).then((queued) => visit.onQueued?.(queued));

            if (!saves.online || latest() !== null) {
                queue();

                return;
            }

            form.transform(() => body(fields));
            form.submit(method, url, {
                ...visit,
                onNetworkError: (error) => {
                    queue();
                    visit.onNetworkError?.(error);

                    return false;
                },
                onHttpException: (response) => {
                    if (rule.status.includes(response.status)) {
                        queue({ reason: 'conflict', status: response.status, message: 'The record changed on the server.' });

                        return false;
                    }

                    return visit.onHttpException?.(response);
                },
                onError: (errors) => {
                    const named = rule.errors.find((name) => name in errors);

                    if (named !== undefined) {
                        form.clearErrors(named);
                        queue({ reason: 'conflict', errors: { ...errors }, message: String(errors[named]) });
                    }

                    return visit.onError?.(errors);
                },
            });
        },

        keepMine: () =>
            resolveWith(async (held) => {
                await reload();
                await saves.resend(held.id, {
                    data: body((held.fields ?? held.data) as T),
                    base: options.base?.() ?? held.base,
                });
            }),

        takeTheirs: () =>
            resolveWith(async () => {
                for (const queued of saves.forKey(key)) {
                    await saves.discard(queued.id);
                }

                await reload();

                if (options.fresh !== undefined) {
                    const fresh = options.fresh();

                    form.defaults(fresh);
                    fill(fresh as Record<string, unknown>);
                }

                form.clearErrors();
            }),

        edit: () =>
            resolveWith(async (held) => {
                for (const queued of saves.forKey(key)) {
                    await saves.discard(queued.id);
                }

                await reload();

                if (options.fresh !== undefined) {
                    form.defaults(options.fresh());
                }

                fill(held.fields);
                form.clearErrors();
            }),

        retry: () => resolveWith((held) => saves.retry(held.id)),
    };
}

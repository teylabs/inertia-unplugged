/**
 * Vue 3 bindings for Inertia Unplugged.
 *
 * Composables only, and unstyled: they hand back reactive state and leave
 * the markup to the app. `useOfflineForm` drives an Inertia `useForm()`
 * instance, so this entry point needs `@inertiajs/core` (one copy, as ever). The local pages module needs no binding at all; it
 * plugs into `createInertiaApp` from `@inertiajs/vue3` as it is.
 */
import { router } from '@inertiajs/core';
import { computed, onScopeDispose, readonly, ref, shallowRef } from 'vue';
import { defaultConflictRule, } from '../offline/queue.js';
import { onlineStatus, } from '../pwa/online.js';
import { watchInstallPrompt, } from '../pwa/install-prompt.js';
/**
 * `true` while the browser reports a network. See `onlineStatus()` for why
 * `true` means "worth trying" rather than "the server will answer".
 */
export function useOnline(target) {
    const status = onlineStatus(target);
    const online = ref(status.online);
    onScopeDispose(status.subscribe((value) => (online.value = value)));
    return readonly(online);
}
/**
 * The browser's install prompt, behind your own button.
 *
 * ⚠ Call `watchInstallPrompt()` in the app's entry file too. Chromium fires
 * the event once, early, and a component that mounts after it has missed it.
 * Both calls share one watcher.
 */
export function useInstallPrompt(target) {
    const prompt = watchInstallPrompt(target);
    const canInstall = ref(prompt.available);
    const installed = ref(prompt.installed);
    onScopeDispose(prompt.subscribe(() => {
        canInstall.value = prompt.available;
        installed.value = prompt.installed;
    }));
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
export function useOfflineQueue(saves) {
    const state = shallowRef(saves.snapshot);
    onScopeDispose(saves.subscribe((snapshot) => (state.value = snapshot)));
    void saves.ready.then(() => (state.value = saves.snapshot));
    return state;
}
/**
 * The page on screen, when it is a stored copy rather than the server's:
 * `{ url, savedAt }`, or `null`. Use it for a "Saved copy from 9:40" banner.
 */
export function useStalePage(pages) {
    const state = shallowRef(pages?.stale ?? null);
    if (pages !== null) {
        onScopeDispose(pages.subscribe((stale) => (state.value = stale)));
    }
    return state;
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
export function useOfflineForm(form, options) {
    const { saves, key } = options;
    const rule = { ...defaultConflictRule, ...options.conflict };
    const save = shallowRef(null);
    const synced = ref(null);
    const latest = () => saves.forKey(key).at(-1) ?? null;
    const body = (fields) => options.data === undefined ? fields : options.data(fields);
    const reload = options.reload ??
        (() => new Promise((resolve) => router.reload({ onFinish: () => resolve() })));
    const fill = (fields) => {
        if (fields !== undefined) {
            Object.assign(form, fields);
        }
    };
    onScopeDispose(saves.subscribe(() => (save.value = latest())));
    onScopeDispose(saves.onSettled((settled) => {
        if (settled.save.key !== key || settled.outcome !== 'synced') {
            return;
        }
        synced.value = new Date().toISOString();
        if (options.onSynced !== undefined) {
            options.onSynced(settled.save);
        }
        else {
            void reload();
        }
    }));
    void saves.ready.then(() => {
        save.value = latest();
        fill(save.value?.fields);
    });
    const enqueue = (method, url, fields, held) => saves.enqueue({
        key,
        method,
        url,
        data: body(fields),
        fields: fields,
        base: options.base?.() ?? null,
        conflict: rule,
        ...(options.rebase === undefined ? {} : { rebase: options.rebase }),
        ...(held === undefined ? {} : { held }),
    });
    const resolveWith = async (work) => {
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
            const fields = JSON.parse(JSON.stringify(form.data()));
            const queue = (held) => void enqueue(method, url, fields, held).then((queued) => visit.onQueued?.(queued));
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
        keepMine: () => resolveWith(async (held) => {
            await reload();
            await saves.resend(held.id, {
                data: body((held.fields ?? held.data)),
                base: options.base?.() ?? held.base,
            });
        }),
        takeTheirs: () => resolveWith(async () => {
            for (const queued of saves.forKey(key)) {
                await saves.discard(queued.id);
            }
            await reload();
            if (options.fresh !== undefined) {
                const fresh = options.fresh();
                form.defaults(fresh);
                fill(fresh);
            }
            form.clearErrors();
        }),
        edit: () => resolveWith(async (held) => {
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

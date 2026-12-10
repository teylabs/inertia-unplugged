/**
 * Vue 3 bindings for Inertia Unplugged.
 *
 * Composables only, and unstyled: they hand back reactive state and leave
 * the markup to the app. The local pages module needs no binding at all; it
 * plugs into `createInertiaApp` from `@inertiajs/vue3` as it is.
 */
import { onScopeDispose, readonly, ref, type Ref } from 'vue';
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

/**
 * Vue 3 bindings for Inertia Unplugged.
 *
 * Composables only, and unstyled: they hand back reactive state and leave
 * the markup to the app. The local pages module needs no binding at all; it
 * plugs into `createInertiaApp` from `@inertiajs/vue3` as it is.
 */
import { onScopeDispose, readonly, ref } from 'vue';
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

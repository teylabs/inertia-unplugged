/**
 * Vue 3 bindings for Inertia Unplugged.
 *
 * Composables only, and unstyled: they hand back reactive state and leave
 * the markup to the app. The local pages module needs no binding at all; it
 * plugs into `createInertiaApp` from `@inertiajs/vue3` as it is.
 */
import { type Ref } from 'vue';
import { type OnlineTarget } from '../pwa/online.js';
import { type InstallOutcome, type InstallTarget } from '../pwa/install-prompt.js';
/**
 * `true` while the browser reports a network. See `onlineStatus()` for why
 * `true` means "worth trying" rather than "the server will answer".
 */
export declare function useOnline(target?: OnlineTarget): Readonly<Ref<boolean>>;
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
export declare function useInstallPrompt(target?: InstallTarget): UseInstallPrompt;

/**
 * The browser's "install this app" prompt, captured so you can offer it from
 * your own button instead of the browser's mini-infobar.
 *
 * ## Why it has to be watched EARLY
 *
 * Chromium fires `beforeinstallprompt` once, soon after load, and only if
 * the page is installable (a web manifest, a service worker with a fetch
 * handler, served over HTTPS). A listener added after it fired has missed
 * it until the next load. So start watching in your app's entry file, before
 * any component mounts: `watchInstallPrompt()` there, and the Vue
 * `useInstallPrompt()` later picks up the same captured event.
 *
 * ## What it cannot do
 *
 * Safari and Firefox do not fire `beforeinstallprompt` at all. There,
 * `available` stays false and installing is the browser's own Share › Add to
 * Home Screen. Show your own hint for those browsers if you want one; this
 * does not guess at user agents.
 */

/** Chromium's event. Not in the DOM typings, so declared here. */
export interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
    readonly userChoice: Promise<{
        outcome: 'accepted' | 'dismissed';
        platform: string;
    }>;
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

export interface InstallPrompt {
    /** True while the browser has offered an install we can trigger. */
    readonly available: boolean;
    /** True once installed, or when already running as an installed app. */
    readonly installed: boolean;
    /**
     * Show the browser's install dialog. Must run inside a user gesture
     * (a click handler). The captured event can be used once, so `available`
     * is false afterwards whatever the person chose.
     */
    install(): Promise<InstallOutcome>;
    /** Call `listener` whenever `available` or `installed` changes. */
    subscribe(listener: () => void): () => void;
}

/** The parts of `window` this reads. */
export interface InstallTarget {
    addEventListener(type: string, listener: (event: Event) => void): void;
    matchMedia?(query: string): { matches: boolean };
    navigator?: { standalone?: boolean };
}

const watched = new WeakMap<object, InstallPrompt>();

/**
 * Start capturing the install prompt. Idempotent per target: every call
 * returns the same watcher, so calling it in the entry file and again from a
 * component is the intended use.
 */
export function watchInstallPrompt(
    target: InstallTarget = window as unknown as InstallTarget,
): InstallPrompt {
    const existing = watched.get(target);

    if (existing !== undefined) {
        return existing;
    }

    let deferred: BeforeInstallPromptEvent | null = null;
    let installed =
        target.matchMedia?.('(display-mode: standalone)').matches === true ||
        target.navigator?.standalone === true;
    const listeners = new Set<() => void>();
    const notify = (): void => listeners.forEach((listener) => listener());

    target.addEventListener('beforeinstallprompt', (event) => {
        // Keep the browser's own infobar from showing; the app offers it.
        event.preventDefault();
        deferred = event as BeforeInstallPromptEvent;
        notify();
    });

    target.addEventListener('appinstalled', () => {
        deferred = null;
        installed = true;
        notify();
    });

    const prompt: InstallPrompt = {
        get available() {
            return deferred !== null;
        },
        get installed() {
            return installed;
        },
        async install() {
            const event = deferred;

            if (event === null) {
                return 'unavailable';
            }

            deferred = null;
            notify();
            await event.prompt();

            return (await event.userChoice).outcome;
        },
        subscribe(listener) {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
    };

    watched.set(target, prompt);

    return prompt;
}

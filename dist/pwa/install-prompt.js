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
const watched = new WeakMap();
/**
 * Start capturing the install prompt. Idempotent per target: every call
 * returns the same watcher, so calling it in the entry file and again from a
 * component is the intended use.
 */
export function watchInstallPrompt(target = window) {
    const existing = watched.get(target);
    if (existing !== undefined) {
        return existing;
    }
    let deferred = null;
    let installed = target.matchMedia?.('(display-mode: standalone)').matches === true ||
        target.navigator?.standalone === true;
    const listeners = new Set();
    const notify = () => listeners.forEach((listener) => listener());
    target.addEventListener('beforeinstallprompt', (event) => {
        // Keep the browser's own infobar from showing; the app offers it.
        event.preventDefault();
        deferred = event;
        notify();
    });
    target.addEventListener('appinstalled', () => {
        deferred = null;
        installed = true;
        notify();
    });
    const prompt = {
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

/**
 * Whether the browser believes it is online, as a value you can subscribe to.
 *
 * ⚠ `navigator.onLine === false` is reliable: the device has no network at
 * all. `true` is only a claim that SOME network exists. A laptop on hotel
 * wifi with no internet behind it reports `true`. So treat `online` as "worth
 * trying", never as "the server will answer", and keep handling failed
 * requests on their own terms.
 */
export function onlineStatus(target = window) {
    return {
        get online() {
            return target.navigator.onLine;
        },
        subscribe(listener) {
            const goOnline = () => listener(true);
            const goOffline = () => listener(false);
            target.addEventListener('online', goOnline);
            target.addEventListener('offline', goOffline);
            return () => {
                target.removeEventListener('online', goOnline);
                target.removeEventListener('offline', goOffline);
            };
        },
    };
}

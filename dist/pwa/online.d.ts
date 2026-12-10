/**
 * Whether the browser believes it is online, as a value you can subscribe to.
 *
 * ⚠ `navigator.onLine === false` is reliable: the device has no network at
 * all. `true` is only a claim that SOME network exists. A laptop on hotel
 * wifi with no internet behind it reports `true`. So treat `online` as "worth
 * trying", never as "the server will answer", and keep handling failed
 * requests on their own terms.
 */
/** The parts of `window` this reads. A parameter so it is testable in node. */
export interface OnlineTarget {
    navigator: {
        onLine: boolean;
    };
    addEventListener(type: 'online' | 'offline', listener: () => void): void;
    removeEventListener(type: 'online' | 'offline', listener: () => void): void;
}
export interface OnlineStatus {
    /** The current value. Always fresh: it reads `navigator.onLine`. */
    readonly online: boolean;
    /** Call `listener` on every change. Returns the unsubscribe function. */
    subscribe(listener: (online: boolean) => void): () => void;
}
export declare function onlineStatus(target?: OnlineTarget): OnlineStatus;

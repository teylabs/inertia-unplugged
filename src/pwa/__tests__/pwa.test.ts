import { describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { onlineStatus } from '../online.js';
import { watchInstallPrompt, type InstallTarget } from '../install-prompt.js';
import { useInstallPrompt, useOnline } from '../../vue/index.js';

function fakeWindow(onLine = true) {
    const target = new EventTarget() as EventTarget & {
        navigator: { onLine: boolean };
    };
    target.navigator = { onLine };

    return target;
}

function installEvent(outcome: 'accepted' | 'dismissed') {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    const prompt = vi.fn(async () => {});

    Object.assign(event, {
        prompt,
        userChoice: Promise.resolve({ outcome, platform: 'web' }),
    });

    return { event, prompt };
}

describe('onlineStatus / useOnline', () => {
    it('follows online and offline events, and stops when unsubscribed', () => {
        const win = fakeWindow();
        const seen: boolean[] = [];
        const unsubscribe = onlineStatus(win).subscribe((online) => seen.push(online));

        win.dispatchEvent(new Event('offline'));
        win.dispatchEvent(new Event('online'));
        unsubscribe();
        win.dispatchEvent(new Event('offline'));

        expect(seen).toEqual([false, true]);
    });

    it('starts from navigator.onLine and updates the ref', () => {
        const win = fakeWindow(false);
        const scope = effectScope();
        const online = scope.run(() => useOnline(win))!;

        expect(online.value).toBe(false);
        win.dispatchEvent(new Event('online'));
        expect(online.value).toBe(true);

        scope.stop();
        win.dispatchEvent(new Event('offline'));
        expect(online.value).toBe(true);
    });
});

describe('watchInstallPrompt / useInstallPrompt', () => {
    it('captures an event fired BEFORE the component asked for it', async () => {
        const win = new EventTarget() as InstallTarget & EventTarget;
        watchInstallPrompt(win);
        const { event, prompt } = installEvent('accepted');
        win.dispatchEvent(event);

        // The browser's own infobar is suppressed.
        expect(event.defaultPrevented).toBe(true);

        const scope = effectScope();
        const install = scope.run(() => useInstallPrompt(win))!;
        expect(install.canInstall.value).toBe(true);

        expect(await install.install()).toBe('accepted');
        expect(prompt).toHaveBeenCalledOnce();
        await nextTick();
        // A captured prompt is single use.
        expect(install.canInstall.value).toBe(false);
        expect(await install.install()).toBe('unavailable');

        win.dispatchEvent(new Event('appinstalled'));
        expect(install.installed.value).toBe(true);
        scope.stop();
    });

    it('knows it is already installed when running standalone', () => {
        const win = Object.assign(new EventTarget(), {
            matchMedia: (query: string) => ({ matches: query === '(display-mode: standalone)' }),
        });

        expect(watchInstallPrompt(win).installed).toBe(true);
    });

    it('is a single watcher per window', () => {
        const win = new EventTarget();

        expect(watchInstallPrompt(win)).toBe(watchInstallPrompt(win));
    });
});

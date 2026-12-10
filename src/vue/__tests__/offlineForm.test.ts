import { effectScope, reactive } from 'vue';
import { describe, expect, it } from 'vitest';
import type { VisitOptions } from '@inertiajs/core';
import { notePage } from '../../offline/current-page.js';
import { saveQueue, type NetworkStatus, type QueuedSave } from '../../offline/queue.js';
import { memoryStore } from '../../offline/storage.js';
import { useOfflineForm } from '../index.js';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A stand-in for Inertia's useForm: records submits, and answers each with `answer`. */
function fakeForm(answer: (options: Partial<VisitOptions>) => void) {
    const form = reactive({
        title: 'Heron',
        submitted: [] as unknown[],
        defaults: () => form,
        clearErrors: () => form,
        data: () => ({ title: form.title }),
        transform(callback: (data: { title: string }) => object) {
            this.submitted.push(callback(this.data()));

            return form;
        },
        submit: (_method: string, _url: string, options: Partial<VisitOptions> = {}) => answer(options),
    });

    return form;
}

function setup(online: boolean, answer: (options: Partial<VisitOptions>) => void) {
    notePage({ component: 'Notes/Edit', props: { errors: {} }, url: '/notes/n1/edit', version: 'v1' });
    const network: NetworkStatus = { online, subscribe: () => () => undefined };
    const saves = saveQueue({ store: memoryStore<QueuedSave>(), network, retryAfter: 0, client: () => null });
    const form = fakeForm(answer);
    const scope = effectScope();
    const offline = scope.run(() =>
        useOfflineForm(form, {
            saves,
            key: 'note:n1',
            base: () => 4,
            data: (fields) => ({ ...fields, version: 4 }),
            conflict: { status: [409], errors: ['stale_write'] },
            reload: async () => undefined,
        }),
    )!;

    return { saves, form, offline };
}

describe('useOfflineForm', () => {
    it('submits online as a normal visit, with the body from `data`', async () => {
        let submitted = 0;
        const { saves, form, offline } = setup(true, () => void (submitted += 1));

        await saves.ready;
        form.title = 'Grey heron';
        offline.submit('put', '/notes/n1');
        await flush();

        expect(submitted).toBe(1);
        expect(form.submitted).toEqual([{ title: 'Grey heron', version: 4 }]);
        expect(saves.snapshot.saves).toHaveLength(0);
    });

    it('queues instead when offline, with the base version and the form fields', async () => {
        const { saves, form, offline } = setup(false, () => {
            throw new Error('must not submit while offline');
        });

        await saves.ready;
        form.title = 'Grey heron';
        offline.submit('put', '/notes/n1');
        await flush();

        expect(saves.forKey('note:n1')[0]).toMatchObject({
            state: 'pending',
            base: 4,
            data: { title: 'Grey heron', version: 4 },
            fields: { title: 'Grey heron' },
        });
        expect(offline.state.value).toBe('pending');
    });

    it('queues when the request gets no answer, and holds an online conflict for a choice', async () => {
        let reply: 'network' | 'conflict' = 'network';
        const { saves, offline } = setup(true, (options) => {
            if (reply === 'network') {
                options.onNetworkError?.(new Error('Network error'));
            } else {
                options.onError?.({ stale_write: 'This job changed since you edited.' } as never);
            }
        });

        await saves.ready;
        offline.submit('put', '/notes/n1');
        await flush();
        expect(saves.forKey('note:n1')[0]!.state).toBe('pending');

        await saves.discard(saves.forKey('note:n1')[0]!.id);
        reply = 'conflict';
        offline.submit('put', '/notes/n1');
        await flush();
        expect(saves.forKey('note:n1')[0]).toMatchObject({
            state: 'conflict',
            problem: { reason: 'conflict', message: 'This job changed since you edited.' },
        });

        // Take theirs empties this form's queue.
        await offline.takeTheirs();
        expect(saves.forKey('note:n1')).toEqual([]);
    });
});

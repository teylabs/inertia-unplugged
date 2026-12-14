<script setup lang="ts">
import { Head, Link, router, useForm } from '@inertiajs/vue3';
import { useOfflineForm } from '@teylabs/inertia-unplugged/vue';
import { computed, nextTick, ref, watch } from 'vue';
import { offline } from '../../offline';
import { changeOnServer, type Note } from '../../store';

const props = defineProps<{ note: Note | null }>();

const fieldsOf = (note: Note | null) => ({ title: note?.title ?? '', body: note?.body ?? '', tag: note?.tag ?? '' });
const form = useForm(fieldsOf(props.note));

// Saves go straight to the "server" when they can, and wait on this device
// when they can't. The version goes with each save, so a save made from an
// older copy comes back as a conflict instead of overwriting.
const save = useOfflineForm(form, {
    saves: offline.saves,
    key: `note:${props.note?.id ?? 'new'}`,
    base: () => props.note?.version ?? null,
    data: (fields) => ({ ...fields, version: props.note?.version ?? 0 }),
    // A save that lands answers with the note's page: an edit queued behind it goes at that version.
    rebase: { from: 'note.version', field: 'version' },
    fresh: () => fieldsOf(props.note),
    onSynced: () => router.visit(props.note ? `/notes/${props.note.id}` : '/'),
});

const submit = () => (props.note ? save.submit('put', `/notes/${props.note.id}`) : save.submit('post', '/notes'));

// Show the server's copy beside mine: fetch it once the conflict is known.
watch(
    () => save.state.value,
    (state) => {
        if (state === 'conflict') {
            router.reload({ only: ['note'] });
            // On a phone the choice sits below the fold: bring it to where the person is looking.
            void nextTick(() => choice.value?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
        }
    },
    { immediate: true },
);

const choice = ref<HTMLElement | null>(null);
const mine = computed(() => save.save.value?.fields as ReturnType<typeof fieldsOf> | undefined);
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });

function simulateChange() {
    if (props.note) {
        changeOnServer(props.note.id);
    }
}
</script>

<template>
    <div>
        <Head :title="note ? 'Edit note' : 'New note'" />
        <p class="sub"><Link :href="note ? `/notes/${note.id}` : '/'">← Back</Link></p>
        <h1>{{ note ? 'Edit note' : 'New note' }}</h1>

        <section v-if="save.state.value === 'conflict' && mine" ref="choice" class="choice" data-testid="conflict">
            <h2>This note changed on the server</h2>
            <p>
                Your edit from {{ time(save.save.value!.createdAt) }} was made on an older copy, so it hasn't been sent.
                Nothing was overwritten. Choose what to keep.
            </p>
            <div class="compare">
                <div><strong>Yours</strong>{{ mine.title }}<br /><br />{{ mine.body }}</div>
                <div><strong>On the server now</strong>{{ note?.title }}<br /><br />{{ note?.body }}</div>
            </div>
            <div class="actions">
                <button class="button" data-testid="keep-mine" @click="save.keepMine()">Keep mine</button>
                <button class="button quiet" data-testid="take-theirs" @click="save.takeTheirs()">Take theirs</button>
                <button class="button quiet" data-testid="edit-again" @click="save.edit()">Edit, then save</button>
            </div>
        </section>
        <p v-else-if="save.state.value === 'failed'" class="notice conflict">
            {{ save.save.value?.problem?.message }}
            <button class="button quiet" @click="save.retry()">Try again</button>
        </p>
        <p v-else-if="save.state.value === 'pending' || save.state.value === 'syncing'" class="notice" data-testid="queued">
            Saved on this device. It will be sent when you're back online.
        </p>

        <form @submit.prevent="submit">
            <label>Title
                <input v-model="form.title" name="title" />
                <span v-if="form.errors.title" class="error">{{ form.errors.title }}</span>
            </label>
            <label>Tag <input v-model="form.tag" name="tag" placeholder="birds, plants, trails…" /></label>
            <label>Note <textarea v-model="form.body" name="body" /></label>
            <div class="actions">
                <button class="button" :disabled="form.processing || save.state.value === 'conflict'">Save</button>
            </div>
        </form>

        <div v-if="note" class="demo">
            Demo only: stand in for someone else saving this note on another device.
            <br />
            <button class="button quiet" data-testid="simulate-change" @click="simulateChange">
                Change this note on the server
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { Head, Link, useForm } from '@inertiajs/vue3';
import type { Note } from '../../store';

const props = defineProps<{ note: Note | null }>();

const form = useForm({
    title: props.note?.title ?? '',
    body: props.note?.body ?? '',
    tag: props.note?.tag ?? '',
});

// `useForm` posts to the local router exactly as it would to Laravel:
// validation errors come back on `form.errors`, success redirects.
const submit = () => (props.note ? form.put(`/notes/${props.note.id}`) : form.post('/notes'));
</script>

<template>
    <div>
        <Head :title="note ? 'Edit note' : 'New note'" />
        <p class="sub"><Link :href="note ? `/notes/${note.id}` : '/'">← Back</Link></p>
        <h1>{{ note ? 'Edit note' : 'New note' }}</h1>
        <form @submit.prevent="submit">
            <label>Title
                <input v-model="form.title" name="title" />
                <span v-if="form.errors.title" class="error">{{ form.errors.title }}</span>
            </label>
            <label>Tag <input v-model="form.tag" name="tag" placeholder="birds, plants, trails…" /></label>
            <label>Note <textarea v-model="form.body" name="body" /></label>
            <div class="actions"><button class="button" :disabled="form.processing">Save</button></div>
        </form>
    </div>
</template>

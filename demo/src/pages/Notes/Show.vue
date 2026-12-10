<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import type { Note } from '../../store';

defineProps<{ note: Note }>();
</script>

<template>
    <div>
        <Head :title="note.title" />
        <p class="sub"><Link href="/">← All notes</Link></p>
        <h1>{{ note.title }}</h1>
        <p class="sub">{{ note.tag }} · version {{ note.version }} · updated {{ new Date(note.updatedAt).toLocaleString('en-CA') }}</p>
        <div class="body">{{ note.body }}</div>
        <div class="actions">
            <Link :href="`/notes/${note.id}/edit`" class="button">Edit</Link>
        </div>
    </div>
</template>

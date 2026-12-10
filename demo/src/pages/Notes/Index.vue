<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import type { Note } from '../../store';

defineProps<{ notes: Note[]; tags: string[]; tag: string | null }>();

const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
</script>

<template>
    <div>
        <Head title="Notes" />
        <div class="top">
            <h1>Notes</h1>
            <span class="spacer" />
            <Link href="/notes/create" class="button">New note</Link>
        </div>
        <p class="sub">{{ notes.length }} {{ notes.length === 1 ? 'note' : 'notes' }}{{ tag ? ` tagged “${tag}”` : '' }}</p>
        <nav class="tags">
            <Link href="/" class="tag" :class="{ active: tag === null }">all</Link>
            <Link v-for="t in tags" :key="t" :href="`/?tag=${t}`" class="tag" :class="{ active: tag === t }">{{ t }}</Link>
        </nav>
        <div class="list">
            <Link v-for="note in notes" :key="note.id" :href="`/notes/${note.id}`" class="card">
                <h2>{{ note.title }}</h2>
                <p>{{ note.body.slice(0, 110) }}{{ note.body.length > 110 ? '…' : '' }}</p>
                <div class="meta">{{ note.tag }} · {{ day(note.updatedAt) }}</div>
            </Link>
        </div>
    </div>
</template>

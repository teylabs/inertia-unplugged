<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';

defineProps<{ path: string }>();
</script>

<template>
    <div>
        <Head title="Not found" />
        <h1>Nothing at {{ path }}</h1>
        <p class="sub"><Link href="/">Back to your notes</Link></p>
    </div>
</template>

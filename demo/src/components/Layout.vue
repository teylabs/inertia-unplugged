<script setup lang="ts">
import { Link, router } from '@inertiajs/vue3';
import { useInstallPrompt, useOnline } from '@teylabs/inertia-unplugged/vue';

const online = useOnline();
const { canInstall, installed, install } = useInstallPrompt();
</script>

<template>
    <div class="shell">
        <header class="top">
            <Link href="/" class="brand"><img src="/icon-192.png" alt="" />Field Notes</Link>
            <span class="spacer" />
            <span class="pill" :class="online ? 'online' : 'offline'" data-testid="online-status">
                <span class="dot" />{{ online ? 'Online' : 'Offline — still working' }}
            </span>
            <button v-if="canInstall && !installed" class="button ghost" @click="install">Install app</button>
        </header>
        <p class="banner">
            Every page here is a real Inertia page, answered in your browser by
            <code>@teylabs/inertia-unplugged</code>. There is no server: turn off your network and keep clicking.
        </p>
        <slot />
        <p class="foot">
            Inertia Unplugged is an experiment. Sample data is invented and lives in this browser only.
            <a href="#" @click.prevent="router.post('/reset')">Reset sample data</a>
        </p>
    </div>
</template>

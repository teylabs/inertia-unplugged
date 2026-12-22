<script setup lang="ts">
import { Link, router } from '@inertiajs/vue3';
import { useInstallPrompt, useOfflineQueue, useStalePage } from '@teylabs/inertia-unplugged/vue';
import { computed, onScopeDispose, ref } from 'vue';
import { network, offline } from '../offline';

const online = ref(network.online);
// The switch only stands in for losing the network; with none at all it can't bring it back.
const device = ref(navigator.onLine);
onScopeDispose(
    network.subscribe((value) => {
        online.value = value;
        device.value = navigator.onLine;
    }),
);

const queue = useOfflineQueue(offline.saves);
const stale = useStalePage(offline.pages);
const { canInstall, installed, install } = useInstallPrompt();

// Close the loop: say so when a waiting save reaches the server.
const sent = ref(false);
let hide: ReturnType<typeof setTimeout> | undefined;
onScopeDispose(
    offline.saves.onSettled(({ outcome }) => {
        if (outcome === 'synced') {
            sent.value = true;
            clearTimeout(hide);
            hide = setTimeout(() => (sent.value = false), 4000);
        }
    }),
);

// A page never visited has no saved copy, so an offline visit to it fails. Say why instead of doing nothing.
const unsaved = ref(false);
onScopeDispose(router.on('networkError', () => void (unsaved.value = true)));
onScopeDispose(router.on('navigate', () => void (unsaved.value = false)));

const held = computed(() => queue.value.saves.find((save) => save.state === 'conflict' || save.state === 'failed'));
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });

async function reset() {
    await offline.saves.clear();
    await offline.signOut();
    router.post('/reset');
}
</script>

<template>
    <div class="shell">
        <header class="top">
            <Link href="/" class="brand"><img src="/icon-192.png" alt="" />Field Notes</Link>
            <span class="spacer" />
            <span v-if="queue.conflicted > 0" class="pill conflict" data-testid="queue-status">
                <span class="dot" />{{ queue.conflicted }} {{ queue.conflicted === 1 ? 'save needs' : 'saves need' }} your choice
            </span>
            <span v-else-if="queue.syncing" class="pill" data-testid="queue-status"><span class="dot" />Syncing…</span>
            <span v-else-if="queue.pending > 0" class="pill offline" data-testid="queue-status">
                <span class="dot" />{{ queue.pending }} {{ queue.pending === 1 ? 'save' : 'saves' }} waiting
            </span>
            <span class="pill" :class="online ? 'online' : 'offline'" data-testid="online-status">
                <span class="dot" />{{ online ? 'Online' : 'Offline' }}
            </span>
            <button v-if="device" class="button ghost" data-testid="network-switch" @click="network.set(!online)">
                {{ online ? 'Go offline' : 'Go online' }}
            </button>
            <button v-if="canInstall && !installed" class="button ghost" @click="install">Install app</button>
        </header>
        <p class="banner">
            Every page here is a real Inertia page, answered in your browser by
            <code>@teylabs/inertia-unplugged</code>. There is no server, so <strong>Go offline</strong> stands in for
            losing the network: visited pages come back as saved copies, and edits wait on this device.
        </p>
        <p v-if="sent" class="notice ok" role="status" data-testid="sent">Sent. Your saved edit reached the server.</p>
        <p v-if="stale" class="notice stale" data-testid="stale-banner">
            <template v-if="!online">You're offline. </template>This is the copy saved at {{ time(stale.savedAt) }}, and it
            may be out of date.
        </p>
        <p v-if="unsaved" class="notice stale" role="status" data-testid="unsaved">
            That page isn't saved on this device yet. Open it once while online to read it offline.
        </p>
        <p v-if="held && held.page && held.page !== $page.url" class="notice conflict">
            A saved edit needs your choice. <Link :href="held.page">Open it</Link>
        </p>
        <p v-if="!queue.durable && queue.pending > 0" class="notice">
            This browser won't keep the waiting saves through a reload.
        </p>
        <slot />
        <p class="foot">
            Inertia Unplugged is an experiment. Sample data is invented and lives in this browser only.
            <a href="#" @click.prevent="reset">Reset sample data</a>
        </p>
    </div>
</template>

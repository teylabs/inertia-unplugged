import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

/*
 * The demo imports the package by its published name, pointed at the source.
 *
 * ⚠ `dedupe` is not decoration: `http.setClient()` assigns a module-level
 * variable inside @inertiajs/core. Two copies means the local client is
 * installed on the wrong one and every visit goes over the network.
 */
export default defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    plugins: [vue()],
    resolve: {
        alias: {
            '@teylabs/inertia-unplugged/vue': fileURLToPath(new URL('../src/vue/index.ts', import.meta.url)),
            '@teylabs/inertia-unplugged/service-worker': fileURLToPath(
                new URL('../src/service-worker/index.ts', import.meta.url),
            ),
            '@teylabs/inertia-unplugged': fileURLToPath(new URL('../src/index.ts', import.meta.url)),
        },
        dedupe: ['@inertiajs/core', 'vue'],
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        rollupOptions: {
            input: {
                index: fileURLToPath(new URL('./index.html', import.meta.url)),
                sw: fileURLToPath(new URL('./src/sw.ts', import.meta.url)),
            },
            // The worker must sit at the root, unhashed, to control `/`.
            output: {
                entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
            },
        },
    },
});

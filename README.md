# Inertia Unplugged

**Make an Inertia app offline-friendly in a few small steps, without hand-building a PWA.**

Going offline has always meant a lot of friction: a service worker, a web manifest, an install prompt, a sync layer, and a way to answer page visits when the server can't. Inertia Unplugged turns that into a small, guided step you take one page or one form at a time. It's an opt-in toolkit with a framework-agnostic core and a Vue 3 adapter.

> **Status: experiment.** The API may change between 0.x releases. It isn't on npm yet; install it from GitHub (see [Install](#install)).

| Online | Offline, after an edit |
| --- | --- |
| ![The demo online](docs/demo-online.png) | ![The same demo with the network off, after an offline edit](docs/demo-offline.png) |

The screenshots show the [demo](#the-demo): real Inertia pages with no server. In the second one the network is off, the page was cold-loaded from the service worker, and the edit was saved locally.

## What "offline-friendly" covers

| Feature | Status |
| --- | --- |
| **App shell service worker.** One line in `sw.ts` caches the HTML that boots your app and the JS and CSS it links, so the app opens with no network. | ✅ Part 1 |
| **Install prompt.** Offer "Install app" from your own button (`useInstallPrompt()`), with a documented manifest snippet. | ✅ Part 1 |
| **Online/offline indicator.** `useOnline()`, a reactive flag for a status pill or a disabled button. | ✅ Part 1 |
| **Fully local pages.** For apps that write handlers: the Inertia server protocol answered in the browser from a local store. `<Link>`, `useForm`, validation errors and redirects all work unchanged. | ✅ Part 1 |
| **Offline reads of pages already visited.** Revisit a page you saw online and get its last copy, clearly marked as stale. | Coming in part 2 |
| **Queued saves that sync later.** A form submitted offline is kept and sent when the network returns. | Coming in part 2 |
| **Version conflicts that never silently overwrite.** A queued save that meets a newer server copy is held for the person to resolve. | Coming in part 2 |

## What it doesn't cover

- **No "whole app works offline" switch.** You opt in per page or per form, because each one needs a decision about stale data and writes.
- **Pages you never visited don't work offline** unless you write local handlers for them.
- **No server-side logic runs offline.** Authorisation, emails, payments and anything else your backend does happen when the save reaches the server, not before.
- **No user data in the shell cache.** The service worker never caches Inertia responses. Offline reads of visited pages (part 2) are a separate feature with explicit staleness rules.

## Install

```sh
npm install github:teylabs/inertia-unplugged#v0.1.0
```

The package name is `@teylabs/inertia-unplugged`. Built JavaScript (`dist/`) is committed, so a git install needs no build step and works with `ignore-scripts=true`. Peer dependencies: `@inertiajs/core` 3.x and, for the Vue adapter, `vue` 3.4 or later.

> ⚠ **Keep one copy of `@inertiajs/core`.** `http.setClient()` sets a module-level variable inside the core. If your bundler resolves two copies, the local client goes onto the wrong one, every visit hits the network, and nothing errors. In Vite: `resolve: { dedupe: ['@inertiajs/core'] }`.

| Entry point | What's in it |
| --- | --- |
| `@teylabs/inertia-unplugged` | Local pages, and the page-side PWA helpers (`registerServiceWorker`, `onlineStatus`, `watchInstallPrompt`). Framework-agnostic. |
| `@teylabs/inertia-unplugged/vue` | `useOnline()`, `useInstallPrompt()`. |
| `@teylabs/inertia-unplugged/service-worker` | `serveAppShell()`, for code that runs inside the service worker. |
| `@teylabs/inertia-unplugged/codegen` | The page map generator, also the `inertia-unplugged-codegen` bin. |

## Step 1: an app that opens offline

**1. A service worker,** bundled to `/sw.js`:

```ts
// sw.ts
import { serveAppShell } from '@teylabs/inertia-unplugged/service-worker'

// Bump the version on every deploy.
serveAppShell(self, { version: import.meta.env.VITE_BUILD_ID })
```

On install it caches the shell (`/` by default) and every same-origin script, stylesheet, module preload, icon and manifest the shell's HTML links. Content-hashed files under `/assets/` or `/build/assets/` are served cache-first, including lazily loaded page chunks once they've been fetched. Navigations go to the network first and fall back to the cached shell. Inertia requests, writes and other origins pass straight through.

A new version installs alongside the old one and activates once the old tabs close, then deletes the old caches. It deliberately doesn't `skipWaiting()`, because taking over a running tab would delete chunks that tab may still load.

For a server-rendered app, point `shell` at a page that boots without server data, such as an `/offline` page. For an app on local pages, the shell is the whole app.

**2. Register it** in your entry file:

```ts
import { registerServiceWorker, watchInstallPrompt } from '@teylabs/inertia-unplugged'

watchInstallPrompt()                 // early: the browser offers the prompt once
void registerServiceWorker('/sw.js') // null where service workers aren't available
```

**3. A web manifest,** linked from your HTML with `<link rel="manifest" href="/manifest.webmanifest">`:

```json
{
    "name": "Field Notes",
    "short_name": "Notes",
    "start_url": "/",
    "scope": "/",
    "display": "standalone",
    "background_color": "#f6f4ef",
    "theme_color": "#1f3a5f",
    "icons": [
        { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
        { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable" }
    ]
}
```

**4. Status and install** in your layout:

```vue
<script setup lang="ts">
import { useInstallPrompt, useOnline } from '@teylabs/inertia-unplugged/vue'

const online = useOnline()
const { canInstall, installed, install } = useInstallPrompt()
</script>

<template>
    <span :class="online ? 'online' : 'offline'">{{ online ? 'Online' : 'Offline' }}</span>
    <button v-if="canInstall && !installed" @click="install">Install app</button>
</template>
```

`online` being `true` means a network exists, not that your server will answer, so keep handling failed requests. Safari and Firefox don't fire `beforeinstallprompt`, so `canInstall` stays `false` there and people install through the browser's own menu.

## Step 2: local pages

Local pages implement the Inertia **server** protocol in the browser. Every community adapter (Laravel, Rails, Django) implements it on a server; this one answers from a local store, so a page can run with no backend at all. The pages, props and links are the real thing, not a cached copy and not a mock.

```ts
import { createInertiaApp } from '@inertiajs/vue3'
import { LocalHttpClient, LocalRouter, asHttpClient, errors, initialPage, pages, redirect } from '@teylabs/inertia-unplugged'
import type { AppPages } from './pages.generated'

const page = pages<AppPages>() // checked against each page's defineProps

const routes = new LocalRouter()
    .get('/notes', async () => page('Notes/Index', { notes: await db.notes.toArray() }))
    .get('/notes/{note}', async ({ params }) => page('Notes/Show', { note: await db.notes.get(params.note) }))
    .post('/notes', async ({ body }) => {
        if (!body.title) return errors({ title: 'Give the note a title.' }, '/notes/create')
        const id = await db.notes.add(body)
        return redirect(`/notes/${id}`)
    })

const client = new LocalHttpClient({ router: routes, version: BUILD_ID })

await createInertiaApp({
    page: await initialPage(client, location.pathname + location.search), // the cold load, before first paint
    http: asHttpClient(client),
    resolve: (name) => resolvePage(name),
})
```

What it speaks: page responses, redirects (followed as a browser follows a 303), validation errors, asset versioning, partial reloads, deferred props (`defer()`) and merge props (`merge()`, `deepMerge()`). Routes use Laravel's brace syntax and match in registration order. What it deliberately leaves out (once props, infinite scroll, optional props, rescued deferred props) is written down with the reasons on `LocalHttpClient`.

### Typed handlers from a generated page map

A payload that doesn't match its page doesn't degrade; it throws inside the page, and Vue can't unmount the broken tree, so the tab is dead until a reload. So `page()` is keyed on a map generated from your page directory:

```sh
npx inertia-unplugged-codegen resources/js/pages resources/js/pages.generated.ts AppPages
```

The generated file states no prop shapes. Each entry is `ComponentProps<typeof ThatPage>`, read off the component by the compiler, so the map can't drift from `defineProps`. Add a test that re-runs `pageMapSource()` and compares it with the checked-in file, so a stale map fails the suite ([example](demo/__tests__/pagesGenerated.test.ts)). Underneath, a runtime guard fails a visit with `LocalProtocolError` when a handler returns nothing, throws, or builds a malformed page object.

### ⚠ Gotcha: pass `back` to `errors()`

`errors(failures, back)` sends the visit back to `back` with the errors attached, as Laravel's redirect-back does. When `back` is omitted it falls back to the request's `Referer` header and then to the request URL. **Inertia's browser client sends no `Referer` header**, so without `back` a failed `form.post('/notes')` lands on the `GET /notes` page instead of the form. Pass the form's own URL:

```ts
return errors({ title: 'Give the note a title.' }, '/notes/create')
```

This is a known rough edge. A follow-up will make the default follow the page the visit came from.

## The demo

`demo/` is a static Vite + Vue app, "Field Notes", with invented sample data in `localStorage` and no server. Every screen is a real Inertia page answered by local pages, and a one-line service worker makes it open offline.

```sh
npm ci
npm run demo:build
npx vite preview demo
```

Open it, then turn the network off in devtools and reload any URL, edit a note, or filter by tag.

## Naming

The package is `@teylabs/inertia-unplugged`. [`inertia-offline`](https://www.npmjs.com/package/inertia-offline) by inventor96 is a different, unrelated package: a read-only service worker cache for Inertia responses.

## Development

```sh
npm ci
npm run types:check  # package, demo and service worker
npm test             # vitest
npm run build        # rebuilds dist/, which is committed
npm run check:dist   # fails when dist/ is stale
```

## Licence

MIT © 2026 Tey Labs Inc.

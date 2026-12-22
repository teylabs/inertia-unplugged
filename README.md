# Inertia Unplugged

**Make an Inertia app offline-friendly in a few small steps, without hand-building a PWA.**

Going offline has always meant a lot of friction: a service worker, a web manifest, an install prompt, a sync layer, and a way to answer page visits when the server can't. Inertia Unplugged turns that into a small, guided step you take one page or one form at a time. It's an opt-in toolkit with a framework-agnostic core and a Vue 3 adapter.

> **Status: experiment.** The API may change between 0.x releases. Install it from npm (see [Install](#install)).

| Online | A queued save that met a newer server copy |
| --- | --- |
| ![The demo online](docs/demo-online.png) | ![An edit made offline, held because the note changed on the server, with the choice to keep mine, take theirs or edit](docs/demo-conflict.png) |

**[Try the live demo at unplugged.teylabs.com](https://unplugged.teylabs.com)**: real Inertia pages with no server. In the second, a note was edited offline, changed on the "server" meanwhile, and the edit came back online as a conflict that waits for a choice instead of overwriting.

## What "offline-friendly" covers

| Feature | Status |
| --- | --- |
| **App shell service worker.** One line in `sw.ts` caches the HTML that boots your app and the JS and CSS it links, so the app opens with no network. | ✅ Part 1 |
| **Install prompt.** Offer "Install app" from your own button (`useInstallPrompt()`), with a documented manifest snippet. | ✅ Part 1 |
| **Online/offline indicator.** `useOnline()`, a reactive flag for a status pill or a disabled button. | ✅ Part 1 |
| **Fully local pages.** For apps that write handlers: the Inertia server protocol answered in the browser from a local store. `<Link>`, `useForm`, validation errors and redirects all work unchanged. | ✅ Part 1 |
| **Offline reads of pages already visited.** Revisit a page you saw online and get its last copy, clearly marked as stale. Per page, with rules for what is kept and when it's cleared. | ✅ Part 2 |
| **Queued saves that sync later.** A form submitted offline is kept in IndexedDB with its base version and an intent key, and sent in order when the network returns, across reloads. | ✅ Part 2 |
| **Version conflicts that never silently overwrite.** A queued save that meets a newer server copy is held, unsent, for the person to choose: keep mine, take theirs, or edit. | ✅ Part 2 |

## What it doesn't cover

- **No "whole app works offline" switch.** You opt in per page or per form, because each one needs a decision about stale data and writes.
- **Pages you never visited don't work offline** unless you write local handlers for them.
- **No server-side logic runs offline.** Authorisation, emails, payments and anything else your backend does happen when the save reaches the server, not before.
- **No user data in the shell cache.** The service worker never caches Inertia responses. Offline reads of visited pages are a separate feature, in the page, with explicit staleness rules.
- **No sign-in or CSRF refresh before a replay.** A queued save is sent with the session the browser has when the network returns. If the session expired (Laravel answers 419, or the replay lands on a sign-in page), the save is marked failed with that reason and kept; the person signs in and presses retry. The package doesn't sign anyone in or fetch a fresh token for you.
- **Not exactly-once.** If the network drops after the server applied a save but before the answer arrived, the save is sent again with the same `Idempotency-Key`. A server that honours the key, or checks a version, handles that; one that does neither may apply it twice.
- **Storage can be evicted.** Safari deletes a site's storage after about seven days without a visit unless the site is installed to the home screen, and any browser may clear it under storage pressure. Queued saves and stored pages go with it. Where IndexedDB is refused outright (some private windows), the queue runs in memory and says so (`durable: false`).
- **On iOS, an installed app starts empty.** A web app added to the home screen gets its own storage, separate from Safari's, so the service worker, stored pages and waiting saves from Safari don't carry over. Its first launch needs a network; after one online launch it opens offline. Tell people to open it once with signal before they rely on it in the field.
- **No file uploads in the queue.** Saves are stored as JSON. A form carrying a `File` should stay online-only.
- **No server-side effects are queued on purpose.** Anything that reaches another person (sending, paying, emailing) should stay online-only; queue edits, not actions.

## Install

```sh
npm install @teylabs/inertia-unplugged
```

Built JavaScript (`dist/`) is also committed, so a git install such as `npm install github:teylabs/inertia-unplugged#v0.2.2` works too, with no build step and with `ignore-scripts=true`. Peer dependencies: `@inertiajs/core` 3.x and, for the Vue adapter, `vue` 3.4 or later.

> ⚠ **Keep one copy of `@inertiajs/core`.** `http.setClient()` sets a module-level variable inside the core. If your bundler resolves two copies, the local client goes onto the wrong one, every visit hits the network, and nothing errors. In Vite: `resolve: { dedupe: ['@inertiajs/core'] }`.

| Entry point | What's in it |
| --- | --- |
| `@teylabs/inertia-unplugged` | Local pages, offline reads and queued saves (`createOffline`), and the page-side PWA helpers (`registerServiceWorker`, `onlineStatus`, `watchInstallPrompt`). Framework-agnostic. |
| `@teylabs/inertia-unplugged/vue` | `useOnline()`, `useInstallPrompt()`, `useOfflineForm()`, `useOfflineQueue()`, `useStalePage()`. |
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

## Step 3: offline reads and queued saves

Both features wrap the HTTP client Inertia already uses, in the page. Set them up once, in the entry file, **before** `createInertiaApp()`:

```ts
// offline.ts
import { createOffline } from '@teylabs/inertia-unplugged'

export const offline = createOffline({
    // Whose data a page holds. Stored pages are wiped when it changes, and
    // queued saves are only sent while the same person is signed in.
    scope: (page) => page.props.auth?.user?.id,
    // The pages worth reading offline. Leave `pages` out to keep none.
    pages: { keep: ['Notes/Index', 'Notes/Show', /^Jobs\//] },
})
```

```ts
// app.ts
import { xhrHttpClient } from '@inertiajs/core'
import { offline } from './offline'

await createInertiaApp({
    http: offline.wrap(xhrHttpClient), // queued saves replay through it too, with its XSRF header
    // ...
})
```

### Offline reads of visited pages

When a visit to a kept page finds no network, the last copy of that URL comes back instead, and `useStalePage()` says so:

```vue
<script setup lang="ts">
import { useStalePage } from '@teylabs/inertia-unplugged/vue'
import { offline } from './offline'

const stale = useStalePage(offline.pages)
</script>

<template>
    <p v-if="stale">This is the copy saved at {{ new Date(stale.savedAt).toLocaleTimeString() }}, and it may be out of date.</p>
</template>
```

The rules, all of them:

| | |
| --- | --- |
| **What is kept** | Pages whose component is in `keep`, after a real visit returned them. Never a prefetch, never a page carrying validation errors, never while `scope` is empty (signed out). One copy per URL (path and query), replaced by each newer visit; deferred props that load afterwards are folded in. |
| **How much** | At most `maxEntries` copies (default 50), none older than `maxAge` (default 7 days). |
| **When it's served** | Only for a GET visit that failed with no answer. A server error (a 500, a 403) is never papered over with an old copy. |
| **When it's cleared** | When a page comes back with another `scope` (a different person) or none (signed out); when a page comes back with another asset version (a new deploy); and when you call `offline.signOut()`, which you should do in your sign-out handler. |
| **Where** | IndexedDB, `inertia-unplugged:pages`. The shell service worker still never caches an Inertia response. |

### Queued saves

`useOfflineForm()` drives an ordinary `useForm()`. Online it submits as usual. With no network, or when the request gets no answer, the save goes into the queue instead:

```ts
import { useForm } from '@inertiajs/vue3'
import { useOfflineForm } from '@teylabs/inertia-unplugged/vue'

const props = defineProps<{ note: Note }>()
const fields = (note: Note) => ({ title: note.title, body: note.body })
const form = useForm(fields(props.note))

const save = useOfflineForm(form, {
    saves: offline.saves,
    key: `note:${props.note.id}`,              // one queue entry per form
    base: () => props.note.version,            // the version this edit started from
    data: (f) => ({ ...f, version: props.note.version }), // the body, read at send time
    fresh: () => fields(props.note),           // the server's copy, for "take theirs" and "edit"
    rebase: { from: 'note.version', field: 'version' }, // where a landed save's new version is
})

save.submit('put', `/notes/${props.note.id}`)
```

Each queued save is written to IndexedDB with its base version and an intent key, sent as `Idempotency-Key`. When the network returns, saves go out one at a time, oldest first, as Inertia requests through the wrapped client. They survive a reload: reopening the form puts the waiting edit back into it. One tab sends at a time (Web Locks). A newer edit of a form whose save hasn't gone yet replaces it in place.

`rebase` matters when someone keeps editing while a save is waiting or on its way. The next save of the same form was made at the version the first one started from; once the first lands, the queue reads the new version from the page it answered with (`from`, a dot path in its props) and writes it into the next save's body (`field`). Without it, that next save meets a conflict the person didn't cause. It's safe either way: nothing is overwritten.

`useOfflineQueue(offline.saves)` gives the state for a status pill: `pending`, `syncing`, `failed`, `conflicted`, every save, and `durable`.

### Conflicts: never a silent overwrite

A queued save that meets a newer server copy stays in the queue, unsent, with `state: 'conflict'`, and so does every later save of the same form. Saves of other forms carry on. The form offers three ways out:

- `save.keepMine()` fetches the server's copy, then sends my edit again at the version now on the server.
- `save.takeTheirs()` drops my edit and shows the server's copy.
- `save.edit()` fetches the server's copy as the form's starting point and puts my edit back in the fields, so the person can merge by hand and save.

What counts as a conflict is configurable per form, because servers say it differently. The default is an HTTP **409**, or an Inertia validation error named **`conflict`** (in any error bag):

```ts
useOfflineForm(form, {
    // ...
    conflict: { status: [], errors: ['stale_write'] }, // a Laravel app that redirects back with errors.stale_write
})
```

Anything else the server refuses is `failed`, kept with its reason for `save.retry()` or a discard: validation errors, other 4xx and 5xx, a 419 or a sign-in page (the session expired). A 409 carrying `X-Inertia-Location` is Inertia's asset-version mismatch on the page after the save, so the save counts as landed.

For a page that needs its own handling, the queue is plain JavaScript: `offline.saves.enqueue()`, `flush()`, `resend()`, `retry()`, `discard()`, `forKey()`, `subscribe()` and `onSettled()`.

## The demo

Live at **[unplugged.teylabs.com](https://unplugged.teylabs.com)**, rebuilt from main on every merge. Open it, switch **Go offline**, and reload: it still works.

`demo/` is a static Vite + Vue app, "Field Notes", with invented sample data in `localStorage` and no server. Every screen is a real Inertia page answered by local pages, and a one-line service worker makes it open offline. A **Go offline** switch stands in for losing the network, and each note's edit page has a **Change this note on the server** control that stands in for someone else's save.

```sh
npm ci
npm run demo:build
npx vite preview demo
```

Open a note, then its edit page. Press **Go offline**, go back to the note (a saved copy, marked stale), edit it and save (it waits on the device, through a reload too). Press **Change this note on the server**, then **Go online**: the save comes back as a conflict. Choose.

| Stale copy | Waiting save | Conflict | Resolved and sent (keep mine) |
| --- | --- | --- | --- |
| ![](docs/demo-stale.png) | ![](docs/demo-queued.png) | ![](docs/demo-conflict.png) | ![](docs/demo-resolved.png) |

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

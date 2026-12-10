/// <reference lib="webworker" />
import { serveAppShell } from '@teylabs/inertia-unplugged/service-worker';

declare const self: ServiceWorkerGlobalScope;

// One line of service worker. Bump the version on every deploy.
serveAppShell(self, { version: 'demo-3' });

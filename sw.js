import { version } from "./version.js";

const scope = new URL(self.registration.scope);
const cachePrefix = `yukisaku-game-warehouse:${scope.pathname}:`;
const cacheName = `${cachePrefix}v${version}`;
const assets = new Map([
  "./index.html",
  "./style.css",
  "./app.js",
  "./settings.js",
  "./version.js",
  "./room.js",
  "./avatars.js",
  "./avatar-01-directions.png",
  "./avatar-02-directions.png",
  "./avatar-03-directions.png",
  "./avatar-04-directions.png",
  "./avatar-05-directions.png",
  "./avatar-06-directions.png",
  "./avatar-07-directions.png",
  "./avatar-01-dopahamu-64.png",
  "./avatar-02-buttobi-32.png",
  "./avatar-03-witch-64.png",
  "./avatar-04-marimo-32.png",
  "./avatar-05-warehouse-16.png",
  "./avatar-06-warehouse-32.png",
  "./avatar-07-warehouse-64.png",
  "./catalog.js",
  "./save.js",
  "./transfer-code.js",
  "./game-saves.js",
  "./manifest.webmanifest",
  "./assets/room-compact-entry-mat.webp",
  "./assets/icons/warehouse-192.png",
  "./assets/icons/warehouse-512.png",
  "./assets/icons/warehouse-maskable-512.png",
].map(path => {
  const url = new URL(path, scope);
  url.searchParams.set("v", version);
  return [url.pathname, url.href];
}));
const indexPath = new URL("./index.html", scope).pathname;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...assets.values()].map(url => new Request(url, { cache: "reload", redirect: "error" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const oldVersions = names.filter(name => name.startsWith(cachePrefix) && name !== cacheName);
    await Promise.all(oldVersions.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;

  const path = request.mode === "navigate" && url.pathname === scope.pathname ? indexPath : url.pathname;
  const asset = assets.get(path);
  if (!asset) return;
  event.respondWith((async () => (await caches.match(asset, { cacheName })) ?? fetch(request))());
});

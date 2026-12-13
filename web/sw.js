// Release note: change RELEASE whenever a shell asset changes.
const RELEASE = "2026-12-13.1";
const BASE = self.registration.scope;
const PREFIX = "interviewos-shell:" + new URL(BASE).pathname + ":";
const CACHE = PREFIX + RELEASE;
const url = name => new URL(name,BASE).href;
const SHELL = new Set(["index.html","style.css","app.js","offline.js","practice-bank.js","report.js",
  "devices.js","pose.js","vision-runtime.js","vision-worker.js"].map(url));

self.addEventListener("install",event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // A failing install leaves the previous complete version in service.
    await cache.addAll([...SHELL].map(path => new Request(path,{cache:"reload",credentials:"omit"})));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate",event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event => {
  const {request} = event;
  if (request.method !== "GET") return;
  const target = new URL(request.url);
  target.search = ""; target.hash = "";
  // No API, account pages, media, credentials, third-party assets or arbitrary
  // authenticated responses are ever put into Cache Storage.
  const isHome = request.mode === "navigate" && target.href === BASE;
  if (!isHome && !SHELL.has(target.href)) return;
  const targetKey = isHome ? url("index.html") : target.href;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(targetKey);
    return hit || fetch(request);
  })());
});

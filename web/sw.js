// Release note: change RELEASE whenever a shell asset changes.
const RELEASE = "2026-12-13.16";
const BASE = self.registration.scope;
const PREFIX = "interviewos-shell:" + new URL(BASE).pathname + ":";
const CACHE = PREFIX + RELEASE;
const url = name => new URL(name,BASE).href;
const SHELL = new Set(["index.html","style.css","app.js","offline.js","practice-bank.js","languages.js","language-bank.json","report.js",
  "devices.js","handsfree.js","local-speech.js","speech-observer.js","speech-frames.js","pose.js","vision-runtime.js","vision-worker.js","resume-local.js"].map(url));
const pdfModules = ["pdf.min.mjs","pdf.worker.min.mjs"].map(name=>url("assets/resume/build/"+name));
const cmapPrefix = url("assets/resume/cmaps/");

async function optionalAsset(cache,path,isModule) {
  const response=await fetch(path,{credentials:"omit",cache:"reload",signal:AbortSignal.timeout(8000)});
  const type=response.headers.get("Content-Type") || "";
  if(response.ok && !response.redirected && (isModule ? /(?:javascript|ecmascript)/i.test(type) : !/html/i.test(type)))
    await cache.put(path,response.clone());
  return response;
}

self.addEventListener("install",event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // A failing install leaves the previous complete version in service.
    await cache.addAll([...SHELL].map(path => new Request(path,{cache:"reload",credentials:"omit"})));
    await Promise.allSettled(pdfModules.map(path=>optionalAsset(cache,path,true)));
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
  const isPdfModule=pdfModules.includes(target.href);
  const isCmap=target.href.startsWith(cmapPrefix) && /^[A-Za-z0-9_-]+\.bcmap$/.test(target.href.slice(cmapPrefix.length));
  if (!isHome && !SHELL.has(target.href) && !isPdfModule && !isCmap) return;
  const targetKey = isHome ? url("index.html") : target.href;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(targetKey);
    // Static hosts may redirect /index.html to /. A navigation cannot replay
    // a cached response whose internal URL list contains that redirect.
    if (hit && request.mode === "navigate" && hit.redirected) {
      return new Response(hit.body, {status:hit.status, statusText:hit.statusText, headers:hit.headers});
    }
    if(hit) return hit;
    return isPdfModule || isCmap ? optionalAsset(cache,targetKey,isPdfModule) : fetch(request);
  })());
});

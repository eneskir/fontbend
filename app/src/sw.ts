// The service worker: keeps the app's files so it opens without a network (offline.ts says how).
// vite.config.ts builds it to /sw.js and writes the build's file lists in place of BUILD.
import { isKept, route, stillUsed, type Build } from "./offline";

declare const self: ServiceWorkerGlobalScope;
declare const BUILD: Build;

const CACHE = "fontbend";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(BUILD.shell)));
});

// An older build's files go once this one takes over; until then its open pages still use them.
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const request of await cache.keys()) {
      const path = new URL(request.url).pathname;
      if (isKept(path) && !stillUsed(path, BUILD)) await cache.delete(request);
    }
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const way = route(url, self.location.origin, request.method, request.mode);
  if (way) event.respondWith(answer(request, way));
});

const keyOf = (request: Request) => {
  const url = new URL(request.url);
  return url.origin + url.pathname;
};

async function answer(request: Request, way: NonNullable<ReturnType<typeof route>>): Promise<Response> {
  const cache = await caches.open(CACHE);
  if (way === "kept") {
    const kept = await cache.match(request);
    if (kept) return kept;
  }
  try {
    const response = await fetch(request);
    // A page is kept once, without its query; a redirected answer cannot stand in for a page.
    if (response.ok && response.type === "basic" && !response.redirected) await cache.put(way === "page" ? keyOf(request) : request, response.clone());
    return response;
  } catch (error) {
    // A shared link or a language choice is a page with a query; a page never kept falls back to the app.
    const kept = (await cache.match(way === "page" ? keyOf(request) : request)) ?? (way === "page" ? await cache.match("/") : undefined);
    if (kept) return kept;
    throw error;
  }
}

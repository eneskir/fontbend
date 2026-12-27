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
  // Where the browser has no room the page still comes from the network, only not kept.
  const cache = await caches.open(CACHE).catch(() => null), keptAs = async (key: RequestInfo) => cache?.match(key).catch(() => undefined);
  if (way === "kept") {
    const kept = await keptAs(request);
    if (kept) return kept;
  }
  const key = way === "page" ? keyOf(request) : request;
  let response: Response;
  try {
    response = await fetch(request);
  } catch (error) {
    // A shared link or a language choice is a page with a query; a page never kept falls back to the app.
    const kept = (await keptAs(key)) ?? (way === "page" ? await keptAs("/") : undefined);
    if (kept) return kept;
    throw error;
  }
  // A page is kept once, without its query; a redirected answer cannot stand in for a page.
  if (response.ok && response.type === "basic" && !response.redirected) await cache?.put(key, response.clone()).catch(() => {});
  return response;
}

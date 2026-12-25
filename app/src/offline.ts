/**
 * How the service worker (sw.ts) answers each request, so the app opens and works without a network once it
 * has been opened online, as an installed app must.
 *
 * - "page": a page; the network first, so an update shows at once, then the copy kept from the last visit.
 * - "kept": a file named by its content (the immutable rules of the _headers files); the kept copy first, as
 *   it can never change, then the network.
 * - "fresh": any other file of the site; the network first, then the kept copy.
 * - null: left to the browser (another site, or a request that changes something).
 */
export type Route = "page" | "kept" | "fresh";

export function route(url: URL, origin: string, method: string, mode: string): Route | null {
  if (method !== "GET" || url.origin !== origin) return null;
  if (mode === "navigate") return "page";
  return isKept(url.pathname) ? "kept" : "fresh";
}

/** The paths the _headers files cache for a year as immutable. */
export function isKept(path: string): boolean {
  return path.startsWith("/assets/") || /^\/catalog\/.+\.(ttf|woff2|bin)$/.test(path) || /^\/fonts\/[^/]+\.woff2$/.test(path);
}

/** What one build of the app keeps: the files it opens with, and the catalog's and the library's fonts kept once used. */
export interface Build {
  /** Changes whenever any listed file changes, so a new build gets a new service worker. */
  version: string;
  /** Fetched when the service worker installs: the page, its scripts, styles, workers and fonts. */
  shell: string[];
  /** The font files of the catalog and the library in this build; a kept one no longer listed is deleted. */
  catalog: string[];
}

/** Whether a kept file belongs to this build; one that does not (an older build's) is deleted. */
export function stillUsed(path: string, build: Build): boolean {
  return path.startsWith("/catalog/") ? build.catalog.includes(path) : build.shell.includes(path);
}

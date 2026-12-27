import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import data from "./app/src/catalog.json" with { type: "json" };
import drawnBreaks from "./app/src/drawnBreaks.json" with { type: "json" };
import libraryData from "./app/src/library.json" with { type: "json" };
import ownFonts from "./app/src/own.json" with { type: "json" };
import { parseCatalog } from "./app/src/core/catalog";
import { parseLibrary, withOwnFonts } from "./app/src/core/library";
import { llmsText, publicCatalog } from "./app/src/core/publish";
import { LANGS, MESSAGES } from "./app/src/i18n";

const catalog = withOwnFonts(parseCatalog(data, drawnBreaks), ownFonts), library = parseLibrary(libraryData, catalog.fonts.map((f) => f.id));

/** The loading screen's message in every interface language; boot.js sets the page's language before it shows. */
function bootMessage(): Plugin {
  const css = LANGS.map(({ code }) => `${code === "en" ? "" : `:root:lang(${code}) `}.boot-message::after { content: ${JSON.stringify(MESSAGES[code]["app.opening"])}; }`).join("\n");
  return { name: "fontbend-boot-message", transformIndexHtml: () => [{ tag: "style", children: css, injectTo: "head" }] };
}

/**
 * The app's stylesheet goes into index.html instead of a file of its own. A linked stylesheet holds the first paint
 * for one more round trip and, on a slow network, shares the line with the scripts and fonts loading beside it; at
 * 400 kbit/s that put the loading screen 0.9 s after the page instead of 0.4 s.
 */
function inlineStyles(): Plugin {
  return {
    name: "fontbend-inline-styles",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        if (!bundle) return html;
        for (const [name, file] of Object.entries(bundle)) {
          if (file.type !== "asset" || !name.endsWith(".css")) continue;
          const link = `<link rel="stylesheet" crossorigin href="/${name}">`;
          if (html.split(link).length !== 2) throw new Error(`index.html should link ${name} once`);
          html = html.replace(link, () => `<style>${String(file.source)}</style>`);
          delete bundle[name];
        }
        return html;
      },
    },
  };
}

/** catalog.json and llms.txt at the app's root, made from the catalog on every build and served by the dev server. */
function publishCatalog(): Plugin {
  const files: Record<string, { type: string; body: string }> = {
    "catalog.json": { type: "application/json", body: `${JSON.stringify(publicCatalog(catalog, library), null, 2)}\n` },
    "llms.txt": { type: "text/plain; charset=utf-8", body: llmsText(catalog, library) },
  };
  return {
    name: "fontbend-publish-catalog",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files[((req as { url?: string }).url ?? "").split("?")[0]!.slice(1)];
        if (!file) return next();
        res.setHeader("Content-Type", file.type);
        res.end(file.body);
      });
    },
    generateBundle() {
      for (const [fileName, { body }] of Object.entries(files)) this.emitFile({ type: "asset", fileName, source: body });
    },
  };
}

/**
 * The service worker (app/src/sw.ts) at /sw.js, with the lists of what this build keeps (offline.ts Build): the page,
 * every file the build made, the site's files the page links to, and the fonts of the catalog and the library.
 */
function serviceWorker(): Plugin {
  return {
    name: "fontbend-service-worker",
    apply: "build",
    enforce: "post",
    async generateBundle(_, bundle) {
      const html = bundle["index.html"], sw = bundle["sw.js"];
      if (html?.type !== "asset" || sw?.type !== "chunk") throw new Error("the build should hold index.html and sw.js");
      const linked = [...String(html.source).matchAll(/(?:href|src)="(\/[^"/][^"]*)"|url\("(\/[^"]+)"\)/g)].map((m) => (m[1] ?? m[2])!);
      const made = Object.keys(bundle).filter((name) => !["index.html", "sw.js", "catalog.json", "llms.txt"].includes(name) && !name.endsWith(".map")).map((name) => `/${name}`);
      const shell = [...new Set(["/", ...linked, ...made])].sort();
      const fonts = [...new Set(JSON.stringify([catalog.fonts, libraryData.letters, library.map((f) => f.files)]).match(/catalog\/[^"]+\.(?:ttf|woff2|bin)/g))].map((path) => `/${path}`).sort();
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([shell, fonts, sw.code])));
      const version = [...new Uint8Array(digest).slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("");
      sw.code = `const BUILD = ${JSON.stringify({ version, shell, catalog: fonts })};\n${sw.code}`;
    },
  };
}

// The app lives in app/ and builds to dist/; the deploy puts site/ on top of it.
export default defineConfig({
  root: "app",
  // How many fonts the list holds, known before the library's own list arrives (ui/fontList.ts).
  define: { __FONTS__: catalog.fonts.length + library.length },
  plugins: [publishCatalog(), bootMessage(), inlineStyles(), serviceWorker()],
  // Browsers without modulepreload (Safari before 17) still load the modules, only without
  // the early hint, so the polyfill is left out.
  // sw.js keeps a fixed name at the root: a service worker answers for the folder it is served from and below.
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: { index: "app/index.html", sw: "app/src/sw.ts" },
      output: { entryFileNames: (chunk) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js") },
    },
  },
  // Most tests read whole catalog fonts at every weight: up to 3.5 s alone, and past vitest's default 5 s
  // while the other test files run beside them.
  // Vitest's module cache keeps every transformed version of every file and is never pruned: it reached
  // 5.7 GB in two weeks while saving little, since the tests spend their time reading fonts.
  test: { testTimeout: 30_000, fsModuleCache: false },
  // The WOFF2 workers get a folder of their own: their encoder builds functions from strings,
  // which _headers allows there and nowhere else.
  worker: {
    rolldownOptions: {
      output: { entryFileNames: (chunk) => (chunk.name.includes("woff2") ? "assets/woff2/[name]-[hash].js" : "assets/[name]-[hash].js") },
    },
  },
});

import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import data from "./app/src/catalog.json" with { type: "json" };
import drawnBreaks from "./app/src/drawnBreaks.json" with { type: "json" };
import { parseCatalog } from "./app/src/core/catalog";
import { llmsText, publicCatalog } from "./app/src/core/publish";
import { LANGS, MESSAGES } from "./app/src/i18n";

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
  const catalog = parseCatalog(data, drawnBreaks);
  const files: Record<string, { type: string; body: string }> = {
    "catalog.json": { type: "application/json", body: `${JSON.stringify(publicCatalog(catalog), null, 2)}\n` },
    "llms.txt": { type: "text/plain; charset=utf-8", body: llmsText(catalog) },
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

// The app lives in app/ and builds to dist/; the deploy puts site/ on top of it.
export default defineConfig({
  root: "app",
  plugins: [publishCatalog(), bootMessage(), inlineStyles()],
  // Browsers without modulepreload (Safari before 17) still load the modules, only without
  // the early hint, so the polyfill is left out.
  build: { outDir: "../dist", emptyOutDir: true, modulePreload: { polyfill: false } },
  // Most tests read whole catalog fonts at every weight: up to 3.5 s alone, and past vitest's default 5 s
  // while the other test files run beside them.
  test: { testTimeout: 30_000 },
  // The WOFF2 workers get a folder of their own: their encoder builds functions from strings,
  // which _headers allows there and nowhere else.
  worker: {
    rolldownOptions: {
      output: { entryFileNames: (chunk) => (chunk.name.includes("woff2") ? "assets/woff2/[name]-[hash].js" : "assets/[name]-[hash].js") },
    },
  },
});

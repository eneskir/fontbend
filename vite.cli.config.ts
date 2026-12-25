import { defineConfig } from "vite";

/** The command line in one file beside the app, at fontbend.com/fontbend.mjs; it needs Node and nothing else. */
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: "app/src/cli/main.mjs", outDir: "dist", emptyOutDir: false, target: "node22", minify: true, assetsInlineLimit: Infinity,
    rolldownOptions: { output: { entryFileNames: "fontbend.mjs", codeSplitting: false } },
  },
});

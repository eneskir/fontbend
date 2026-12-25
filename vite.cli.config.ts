import { defineConfig } from "vite";

/** The command line in one file, `npm run build:cli`: node dist-cli/fontbend.mjs. */
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: "app/src/cli/main.mjs", outDir: "dist-cli", target: "node22", minify: true, assetsInlineLimit: Infinity,
    rolldownOptions: { output: { entryFileNames: "fontbend.mjs", codeSplitting: false } },
  },
});

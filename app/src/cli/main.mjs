#!/usr/bin/env node
/** The `fontbend` command: the commands (run.ts) with this computer's files, and the site's fonts kept once they were asked for. */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { deflateSync } from "node:zlib";
import shaperWasm from "harfbuzzjs/dist/harfbuzz.wasm?url&inline";
import subsetWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?url&inline";
import own from "../../../LICENSE?raw";
import harfbuzz from "../../public/licenses/harfbuzz.txt?raw";
import { loadInstancer } from "../core/harfbuzz";
import { loadShaper } from "../core/shaper";
import { server } from "./mcp";
import { run } from "./run";

const VERSION = "1.0.0", SITE = "https://fontbend.com/", KEPT = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "fontbend");
const wasm = (url) => Buffer.from(url.slice(url.indexOf(",") + 1), "base64");

/** A font file from the site, checked against the hash in its name, and kept for the next time. */
async function font({ path }) {
  const right = (bytes) => createHash("sha256").update(bytes).digest("hex").startsWith(path.split(".").at(-2)), kept = join(KEPT, path);
  const old = await readFile(kept).catch(() => null);
  if (old && right(old)) return new Uint8Array(old);
  // A connection that breaks once is no reason to stop: three tries, a second and two apart. A page that is not there is.
  let bytes = null, why = "";
  for (let i = 0; i < 3 && !bytes; i++) {
    if (i) await new Promise((go) => { setTimeout(go, i * 1000); });
    try {
      const r = await fetch(SITE + path);
      if (r.ok) bytes = new Uint8Array(await r.arrayBuffer()); else { why = `it answers ${r.status}`; if (r.status < 500) break; }
    } catch (e) { why = e.cause?.code ?? e.message; }
  }
  if (!bytes) throw new Error(`${path} did not load from ${SITE} (${why}); an alphabet of your own needs no connection`);
  if (!right(bytes)) throw new Error(`${path} came damaged; try again`);
  // Written beside its place and moved there, so two commands at once never read half a file.
  await mkdir(dirname(kept), { recursive: true });
  await writeFile(`${kept}.${process.pid}`, bytes);
  await rename(`${kept}.${process.pid}`, kept);
  return bytes;
}

/** The commands' files stand in `folder`. */
const around = (folder) => ({
  read: async (path) => { try { return new Uint8Array(await readFile(resolve(folder, path))); } catch { throw new Error(`${path} can't be read`); } },
  write: (path, data) => writeFile(resolve(folder, path), data),
  exists: (path) => stat(resolve(folder, path)).then(() => true, () => false),
  font,
  deflate: (bytes) => deflateSync(bytes),
  instancer: () => loadInstancer(wasm(subsetWasm)),
  shaper: () => loadShaper(async (imports) => (await WebAssembly.instantiate(wasm(shaperWasm), imports)).instance),
});

const args = process.argv.slice(2), json = args.includes("--json");
if (args[0] === "mcp") {
  const answer = server(around(args[1] ?? "."), VERSION);
  // One after the other: two tools never write the same file at once.
  for await (const line of createInterface({ input: process.stdin })) {
    const out = line.trim() && await answer(line);
    if (out) process.stdout.write(`${out}\n`);
  }
} else try {
  const { say, data } = args[0] === "licenses" ? { say: `${own}\n${harfbuzz}`, data: [own, harfbuzz] } : await run(args, around("."));
  console.log(json ? JSON.stringify(data) : say);
} catch (e) {
  console[json ? "log" : "error"](json ? JSON.stringify({ error: e.message }) : `fontbend: ${e.message}`);
  process.exitCode = 1;
}

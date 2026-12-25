#!/usr/bin/env node
/** The `fontbend` command: the commands (run.ts) with this computer's files, and the site's fonts kept once they were asked for. */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { deflateSync } from "node:zlib";
import shaperWasm from "harfbuzzjs/dist/harfbuzz.wasm?url&inline";
import subsetWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?url&inline";
import own from "../../../LICENSE?raw";
import harfbuzz from "../../public/licenses/harfbuzz.txt?raw";
import { loadInstancer } from "../core/harfbuzz";
import { loadShaper } from "../core/shaper";
import { run } from "./run";

const SITE = "https://fontbend.com/", KEPT = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "fontbend");
const wasm = (url) => Buffer.from(url.slice(url.indexOf(",") + 1), "base64");

/** A font file from the site, checked against the hash in its name, and kept for the next time. */
async function font({ path }) {
  const right = (bytes) => createHash("sha256").update(bytes).digest("hex").startsWith(path.split(".").at(-2)), kept = join(KEPT, path);
  const old = await readFile(kept).catch(() => null);
  if (old && right(old)) return new Uint8Array(old);
  const r = await fetch(SITE + path).catch(() => null);
  if (!r?.ok) throw new Error(`${path} did not load from ${SITE}; an alphabet of your own needs no connection`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (!right(bytes)) throw new Error(`${path} came damaged; try again`);
  // Written beside its place and moved there, so two commands at once never read half a file.
  await mkdir(dirname(kept), { recursive: true });
  await writeFile(`${kept}.${process.pid}`, bytes);
  await rename(`${kept}.${process.pid}`, kept);
  return bytes;
}

const args = process.argv.slice(2), json = args.includes("--json");
try {
  const { say, data } = args[0] === "licenses" ? { say: `${own}\n${harfbuzz}`, data: [own, harfbuzz] } : await run(args, {
    read: async (path) => { try { return new Uint8Array(await readFile(path)); } catch { throw new Error(`${path} can't be read`); } },
    write: (path, data) => writeFile(path, data),
    exists: (path) => stat(path).then(() => true, () => false),
    font,
    deflate: (bytes) => deflateSync(bytes),
    instancer: () => loadInstancer(wasm(subsetWasm)),
    shaper: () => loadShaper(async (imports) => (await WebAssembly.instantiate(wasm(shaperWasm), imports)).instance),
  });
  console.log(json ? JSON.stringify(data) : say);
} catch (e) {
  console[json ? "log" : "error"](json ? JSON.stringify({ error: e.message }) : `fontbend: ${e.message}`);
  process.exitCode = 1;
}

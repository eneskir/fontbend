#!/usr/bin/env node
/** The `fontbend` command: the commands (run.ts) with this computer's files, and the site's fonts kept once they were asked for. */
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { deflateSync, inflateSync } from "node:zlib";
import shaperWasm from "harfbuzzjs/dist/harfbuzz.wasm?url&inline";
import subsetWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?url&inline";
import own from "../../../LICENSE?raw";
import harfbuzz from "../../public/licenses/harfbuzz.txt?raw";
import { loadInstancer } from "../core/harfbuzz";
import { LONGEST, PORTS, SITE as PAGE } from "../core/liveCode";
import { loadShaper } from "../core/shaper";
import { beside } from "./beside";
import { frame, frames } from "./frames";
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
  // Where nothing may be kept, as in the sandbox some AI apps run commands in, the font is only used.
  await mkdir(dirname(kept), { recursive: true }).then(() => writeFile(`${kept}.${process.pid}`, bytes)).then(() => rename(`${kept}.${process.pid}`, kept)).catch(() => {});
  return bytes;
}

/** The commands' files stand in `folder`. */
const around = (folder) => ({
  read: async (path) => { try { return new Uint8Array(await readFile(resolve(folder, path))); } catch { throw new Error(`${path} can't be read`); } },
  write: (path, data) => writeFile(resolve(folder, path), data),
  exists: (path) => stat(resolve(folder, path)).then(() => true, () => false),
  font,
  deflate: (bytes) => deflateSync(bytes),
  inflate: (bytes) => new Uint8Array(inflateSync(bytes)),
  instancer: () => loadInstancer(wasm(subsetWasm)),
  shaper: () => loadShaper(async (imports) => (await WebAssembly.instantiate(wasm(shaperWasm), imports)).instance),
});

/** Waits for a page of the site and no other, on this computer alone. */
const listen = async (met) => {
  for (const [at, port] of PORTS.entries()) {
    const server = createServer((_, answer) => answer.writeHead(404).end());
    server.maxConnections = 4;
    server.on("upgrade", ({ headers }, socket, first) => {
      socket.on("error", () => socket.destroy());
      const key = headers["sec-websocket-key"];
      // The host too: a site whose name was pointed at this computer has another.
      if (headers.origin !== PAGE || headers.host !== `127.0.0.1:${port}` || headers["sec-websocket-version"] !== "13" || !key) return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      const line = { send: (text) => socket.writable && socket.write(frame(text)), close: () => socket.end(), said() {}, gone() {} };
      const take = frames(LONGEST, { said: (text) => line.said(text), answer: (bytes) => socket.write(bytes), closed: () => socket.end() });
      socket.on("data", (piece) => { try { take(piece); } catch { socket.destroy(); } });
      socket.on("close", () => line.gone());
      socket.unref();
      met(line);
      if (first.length) socket.emit("data", first);
    });
    const here = await new Promise((ok) => { server.once("error", () => ok(false)); server.listen(port, "127.0.0.1", () => ok(true)); });
    if (here) { server.unref(); return { at, close: () => server.close() }; }
  }
  throw new Error("eight programs wait for a page already; close one");
};

/** Where the `connect` that holds a file says how the other commands reach it: beside the file, the one place an AI app's sandbox is sure to let them write. */
const heldAt = (path) => join(dirname(resolve(path)), `.${basename(path)}.live`);

/** Keeps the page's font in a file until the page leaves, and does the commands on that file. */
async function connect([path, ...rest]) {
  if (!/[.]json$/i.test(path ?? "")) throw new Error("connect needs a file for their font: fontbend connect my-font.json");
  if (await asked(["connect", path])) throw new Error(`another connect holds ${path} already`);
  const as = rest.indexOf("--as"), who = (as < 0 ? "" : rest[as + 1] ?? "").trim().slice(0, 24) || "AI", at = heldAt(path), token = randomBytes(24).toString("hex");
  const end = async (said, code = 0) => { await rm(at, { force: true }); console.log(said); process.exit(code); };
  let late;
  const page = beside(path, who, around("."), listen, (now) => {
    if (now === "left") return void end(`They disconnected. ${path} stays as it was last; run connect again to go on.`);
    clearTimeout(late);
    console.log(`Connected. ${path} holds the font they have open.`);
  });
  const said = await page.connect();
  const server = createServer(async (ask, answer) => {
    // Only a command that could read the token's file; a web page can't.
    if (ask.method !== "POST" || ask.headers["x-fontbend"] !== token) return answer.writeHead(403).end();
    const reply = (data) => answer.writeHead(200, { "Content-Type": "application/json", Connection: "close" }).end(JSON.stringify(data));
    try {
      let body = "";
      for await (const piece of ask.setEncoding("utf8")) body += piece;
      const { args, folder } = JSON.parse(body);
      reply(args[0] === "connect" ? { say: "", data: null } : await page.command(args, around(folder)));
    } catch (e) { reply({ error: e.message }); }
  });
  await new Promise((ok, no) => { server.once("error", no); server.listen(0, "127.0.0.1", ok); });
  await writeFile(at, JSON.stringify({ port: server.address().port, token, pid: process.pid }), { mode: 0o600 });
  for (const sign of ["SIGINT", "SIGTERM"]) process.on(sign, () => void end("Stopped."));
  late = setTimeout(() => void end("No one entered the code in time; run connect again.", 1), 10 * 60_000);
  console.log(`${said}\nLeave this running, and use the other commands on ${path} meanwhile.`);
  // One look after the other, half a second apart.
  for (;;) { await new Promise((go) => { setTimeout(go, 500); }); await page.level().catch(() => {}); }
}

/** What the `connect` that holds the command's file answers; null where none runs. */
async function asked(args) {
  const path = args.find((a) => /[.]json$/i.test(a)), at = path && heldAt(path), held = at && JSON.parse(await readFile(at, "utf8").catch(() => "null"));
  if (!held) return null;
  const answer = await fetch(`http://127.0.0.1:${held.port}/`, { method: "POST", headers: { "X-Fontbend": held.token, Connection: "close" }, body: JSON.stringify({ args, folder: process.cwd() }) }).then((r) => (r.ok ? r.json() : null), () => null);
  if (!answer) {
    // It was stopped without a word, or this command may not reach it: then the file it watches carries a change to the page.
    let runs = true;
    try { process.kill(held.pid, 0); } catch (e) { runs = e.code === "EPERM"; }
    if (!runs) await rm(at, { force: true }).catch(() => {});
    return null;
  }
  if (answer.error) throw new Error(answer.error);
  return answer;
}

const args = process.argv.slice(2), json = args.includes("--json");
if (args[0] === "mcp") {
  const answer = server(around(args[1] ?? "."), VERSION, listen);
  // One after the other: two tools never write the same file at once.
  for await (const line of createInterface({ input: process.stdin })) {
    const out = line.trim() && await answer(line);
    if (out) process.stdout.write(`${out}\n`);
  }
} else try {
  if (args[0] === "connect") await connect(args.slice(1));
  const { say, data } = args[0] === "licenses" ? { say: `${own}\n${harfbuzz}`, data: [own, harfbuzz] } : await asked(args) ?? await run(args, around("."));
  console.log(json ? JSON.stringify(data) : say);
} catch (e) {
  console[json ? "log" : "error"](json ? JSON.stringify({ error: e.message }) : `fontbend: ${e.message}`);
  process.exitCode = 1;
}

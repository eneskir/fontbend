#!/usr/bin/env node
/** The `fontbend` command: the commands (run.ts) with this computer's files, and the site's fonts kept once they were asked for. */
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, realpath, readFile, rename, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { deflateSync, inflateSync } from "node:zlib";
import shaperWasm from "harfbuzzjs/dist/harfbuzz.wasm?url&inline";
import subsetWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?url&inline";
import own from "../../../LICENSE?raw";
import harfbuzz from "../../public/licenses/harfbuzz.txt?raw";
import { loadInstancer } from "../core/harfbuzz";
import { LONGEST, SITE as PAGE } from "../core/liveCode";
import { loadShaper } from "../core/shaper";
import { beside } from "./beside";
import { frame, frames } from "./frames";
import { ask, claim, drain, heldAt, owner, save, stopped, within } from "./liveFiles.mjs";
import { HOLDS, NO_PAGE, WRITES } from "./live";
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
function around(folder, root) {
  const place = (path) => root ? within(root, resolve(folder, path)) : resolve(folder, path);
  return {
    read: async (path) => { const at = await place(path); try { return new Uint8Array(await readFile(at)); } catch { throw new Error(`${path} can't be read`); } },
    write: async (path, data) => save(await place(path), data),
    archive: async (from, to) => {
      const source = resolve(folder, from), target = resolve(folder, to);
      await place(from);
      await place(to);
      if (!(await lstat(source)).isFile()) throw new Error(`${from} is not a regular file`);
      if (await lstat(target).catch((e) => { if (e.code !== "ENOENT") throw e; })) throw new Error(`${to} already exists`);
      await rename(source, target);
    },
    exists: async (path) => stat(await place(path)).then(() => true, (e) => { if (e.code === "ENOENT") return false; throw e; }),
    font,
    deflate: (bytes) => deflateSync(bytes),
    inflate: (bytes) => new Uint8Array(inflateSync(bytes)),
    instancer: () => loadInstancer(wasm(subsetWasm)),
    shaper: () => loadShaper(async (imports) => (await WebAssembly.instantiate(wasm(shaperWasm), imports)).instance),
  };
}

/** Waits for a page of the site and no other, on this computer alone. */
const listen = async (port, met) => {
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
    socket.on("end", () => socket.end());
    socket.on("close", () => line.gone());
    socket.unref();
    met(line);
    if (first.length) socket.emit("data", first);
  });
  await new Promise((ok, no) => { server.once("error", () => no(new Error("another connect waits for a page with this code; stop it, or ask them to reload the page and paste the new message"))); server.listen(port, "127.0.0.1", ok); });
  server.unref();
  return { close: () => server.close() };
};

/** Keeps the page's font in a file until the page leaves, and does the commands on that file. */
async function connect([path, code = "", ...rest]) {
  if (!/[.]json$/i.test(path ?? "")) throw new Error("connect needs a file for their font and the code in their message: fontbend connect my-font.json 4K7-29Q");
  const root = await realpath(".");
  await within(root, path);
  await within(root, heldAt(path));
  const as = rest.indexOf("--as"), who = (as < 0 ? "" : rest[as + 1] ?? "").trim().slice(0, 24) || "AI", at = heldAt(path), token = randomBytes(24).toString("hex");
  let late, hint, ending;
  const wait = () => { late = setTimeout(() => void end("No page came in half an hour; run connect again.", 1), HOLDS); };
  const end = (said, code = 0) => ending ??= (async () => {
    clearTimeout(late);
    clearTimeout(hint);
    page.over(said);
    await drain(server);
    await page.finish();
    await stopped(at, token);
    console.log(said);
    process.exitCode = code;
  })();
  const page = beside(path, who, around(".", root), listen, (now, why) => {
    if (now === "left") return void end(`The connection ended: ${why}.`);
    clearTimeout(late);
    clearTimeout(hint);
    if (now === "away") {
      wait();
      return console.log(`Their page was closed or reloaded. Go on with ${path}; they see it once the page is back.`);
    }
    // A font drawn from scratch is long, so its file is left to `show` and `letter`.
    void page.command(["show", path], around(".", root), 4000).then(({ say }) => say && `\n${say}`, () => "")
      .then((shown) => console.log(`Connected. ${path} holds the font they have open. After each answer to them, run wait ${path}: it ends with what they ask on the page.${shown}`));
  });
  const said = await page.connect(code, rest.includes("--open"));
  const server = createServer(async (ask, answer) => {
    // Only a command that could read the token's file; a web page can't.
    if (ask.method !== "POST" || ask.headers["x-fontbend"] !== token) return answer.writeHead(403).end();
    const reply = (data) => answer.writeHead(200, { "Content-Type": "application/json", Connection: "close" }).end(JSON.stringify(data));
    try {
      let body = "";
      for await (const piece of ask.setEncoding("utf8")) body += piece;
      const { args, folder } = JSON.parse(body);
      if (args[0] === "wait") reply(await page.wait((gone) => answer.on("close", () => answer.writableFinished || gone())));
      else reply(await page.command(args, around(folder, root)));
    } catch (e) { reply({ error: e.message }); }
  });
  await new Promise((ok, no) => { server.once("error", no); server.listen(0, "127.0.0.1", ok); });
  try { await claim(path, server.address().port, token); } catch (e) { server.close(); throw e; }
  for (const sign of ["SIGINT", "SIGTERM"]) process.on(sign, () => void end("Stopped."));
  wait();
  hint = setTimeout(() => console.log(NO_PAGE), 20_000);
  console.log(`${said}\nLeave this running, and use the other commands on ${path} meanwhile.`);
  // One look after the other, half a second apart.
  while (!ending) {
    await new Promise((go) => { setTimeout(go, 500); });
    if (!ending) await page.level().catch(() => {});
  }
  await ending;
}

/** What the `connect` that holds the command's file answers; null where none runs. */
async function asked(args) {
  const path = args.find((a) => /[.]json$/i.test(a));
  if (!path) return null;
  const { held, notice } = await owner(path);
  // What is changed in the file alone is not what they have open, and connect brings theirs in over it.
  if (notice && WRITES.includes(args[0])) throw new Error(`${notice} Nothing was changed; repeat this to change the file alone.`);
  if (notice && args[0] !== "connect") console[json ? "error" : "log"](notice);
  return held ? ask(held, args) : null;
}

const args = process.argv.slice(2), json = args.includes("--json");
if (args[0] === "mcp") {
  // The folder its settings name may not be there yet.
  if (args[1]) await mkdir(args[1], { recursive: true });
  const answer = server(around(args[1] ?? "."), VERSION, listen);
  // One after the other: two tools never write the same file at once.
  for await (const line of createInterface({ input: process.stdin })) {
    const out = line.trim() && await answer(line);
    if (out) process.stdout.write(`${out}\n`);
  }
} else try {
  if (args[0] === "change" && args[2] === "-") {
    let change = "";
    for await (const piece of process.stdin.setEncoding("utf8")) change += piece;
    args[2] = change;
  }
  if (args[0] === "connect") await connect(args.slice(1));
  else {
    const { say, data, notice } = args[0] === "licenses" ? { say: `${own}\n${harfbuzz}`, data: [own, harfbuzz] } : await asked(args) ?? await run(args, around("."));
    if (notice) console.error(notice);
    console.log(json ? JSON.stringify(data) : say);
  }
} catch (e) {
  console[json ? "log" : "error"](json ? JSON.stringify({ error: e.message }) : `fontbend: ${e.message}`);
  process.exitCode = 1;
}

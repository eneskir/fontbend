import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { connect } from "node:net";
import { lstat, realpath, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Resolve the parent of a new file too. A dangling link is never a new file. */
export async function within(root, path) {
  const full = resolve(path);
  let target;
  try { await lstat(full); } catch (e) {
    if (e.code !== "ENOENT") throw e;
    target = join(await realpath(dirname(full)), basename(full));
  }
  target ??= await realpath(full);
  const part = relative(root, target);
  if (part === ".." || part.startsWith(`..${sep}`) || isAbsolute(part)) throw new Error("file must be in the folder where connect started");
  return target;
}

/** Readers normally see either complete version. Some folders allow writing but refuse replacement. */
export async function save(path, data, move = rename) {
  const next = `${path}.${randomUUID()}.tmp`;
  let whole = false;
  try {
    await writeFile(next, data, { flag: "wx" });
    whole = true;
    try { await move(next, path); } catch (e) {
      if (!["EPERM", "EACCES", "EBUSY", "ENOTSUP", "EEXIST"].includes(e.code)) { whole = false; throw e; }
      // Until this is done, the whole font stands beside it.
      await writeFile(path, data);
    }
    whole = false;
  } finally { if (!whole) await rm(next, { force: true }); }
}

export const drain = (server) => new Promise((ok) => server.close(ok));

export const heldAt = (path) => join(dirname(resolve(path)), `.${basename(path)}.live`);
/** What a `.live` file says; nothing where there is none, or it is just being written. */
const read = async (at) => {
  let text = "";
  try { text = await readFile(at, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  try { return JSON.parse(text); } catch { return undefined; }
};
/** Puts the file of a `connect` that ended out of the way, for the next command to say so; one a newer `connect` wrote meanwhile goes back. */
export async function stopped(at, token) {
  if ((await read(at))?.token !== token) return;
  const taken = `${at}.${randomUUID()}`;
  try { await rename(at, taken); } catch (e) { if (e.code === "ENOENT") return; throw e; }
  await rename(taken, (await read(taken))?.token === token ? `${at}.left` : at);
}

export async function claim(path, port, token) {
  const at = heldAt(path);
  if ((await owner(path)).held) throw new Error(`another connect holds ${path} already`);
  try { await writeFile(at, JSON.stringify({ port, token, pid: process.pid }), { flag: "wx", mode: 0o600 }); }
  catch (e) { if (e.code !== "EEXIST") throw e; throw new Error(`another connect holds ${path} already`); }
}

const listens = (port) => new Promise((ok) => {
  const to = connect({ host: "127.0.0.1", port }, () => { to.destroy(); ok(true); });
  to.on("error", (e) => ok(e.code !== "ECONNREFUSED"));
});
const runs = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== "ESRCH"; }
};

/** Once connected, losing the answer must never repeat a write. */
export function ask({ port, token }, args) {
  return new Promise((ok, no) => {
    let reached = false;
    const lost = () => no(new Error("No answer from connect. Check with look before trying again."));
    const call = request({ host: "127.0.0.1", port, method: "POST", agent: false, headers: { "X-Fontbend": token } }, async (reply) => {
      try {
        let body = "";
        for await (const piece of reply.setEncoding("utf8")) body += piece;
        const answer = JSON.parse(body);
        if (reply.statusCode !== 200 || !answer || (!answer.error && typeof answer.say !== "string")) return lost();
        if (answer.error) return no(new Error(answer.error));
        ok(answer);
      } catch { lost(); }
    });
    call.on("socket", (socket) => socket.once("connect", () => { reached = true; }));
    call.on("error", (e) => !reached && ["ECONNREFUSED", "EPERM", "EACCES"].includes(e.code) ? ok(null) : lost());
    // They may take hours to ask for something.
    if (args[0] !== "wait") call.setTimeout(120000, () => call.destroy());
    call.end(JSON.stringify({ args, folder: process.cwd() }));
  });
}

export async function owner(path) {
  const at = heldAt(path), held = await read(at);
  // After a restart another program may have the number the last one had, so its port is asked too.
  if (held && runs(held.pid) && await listens(held.port)) return { held };
  if (held) await stopped(at, held.token);
  // Only the first command after a disconnect finds the notice.
  try { await rm(`${at}.left`); } catch (e) { if (e.code === "ENOENT") return {}; throw e; }
  return { notice: "Their page is no longer connected. Run connect again with the code in their last message." };
}

import { mkdtemp, readdir, readFile, realpath, symlink, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { ask, claim, drain, heldAt, owner, save, stopped, within } from "./liveFiles.mjs";

const folder = async () => {
  const dir = await mkdtemp(join(tmpdir(), "fontbend-"));
  dirs.push(dir);
  return dir;
};
const dirs = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true }); });

it("checks real paths for reads and new files through linked folders", async () => {
  const root = await realpath(await folder()), outside = await folder(), link = join(root, "link");
  expect(await within(root, join(root, "new"))).toBe(join(root, "new"));
  await expect(within(root, outside)).rejects.toThrow("folder");
  try { await symlink(outside, link, "junction"); } catch (e) {
    if (e.code !== "EPERM") throw e;
    // This sandbox provides node_modules as a junction but forbids making another.
    const repo = await realpath(resolve(import.meta.dirname, "../../.."));
    if (await realpath(join(repo, "node_modules")) === join(repo, "node_modules")) throw e;
    for (const name of ["vitest", "new.json"]) await expect(within(repo, join(repo, "node_modules", name))).rejects.toThrow("folder");
    return;
  }
  await expect(within(root, join(link, "new"))).rejects.toThrow("folder");
  await writeFile(join(outside, "old"), "old");
  await expect(within(root, join(link, "old"))).rejects.toThrow("folder");
});

it("falls back only when the owner was never reached", async () => {
  const server = createServer((req) => req.socket.destroy());
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const held = { port: server.address().port, token: "test" };
  try { await expect(ask(held, ["change"])).rejects.toThrow("look before trying again"); }
  finally { await new Promise((ok) => server.close(ok)); }
  expect(await ask(held, ["change"])).toBeNull();
});

it("grants one claim, replaces a dead owner and ignores an old release", async () => {
  const file = join(await folder(), "a.json"), at = heldAt(file);
  const server = createServer(() => {});
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address();
  await writeFile(at, JSON.stringify({ pid: 2147483647, token: "old" }));
  await claim(file, port, "new");
  await stopped(at, "old");
  expect((await owner(file)).held.token).toBe("new");
  await expect(claim(file, port, "other")).rejects.toThrow("another connect");
  await stopped(at, "new");
  const claims = await Promise.allSettled(["a", "b"].map((token) => claim(file, port, token)));
  expect(claims.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  // The number of a program that ended may be another program's by now; its port tells.
  await new Promise((ok) => server.close(ok));
  await claim(file, port, "later");
  expect(JSON.parse(await readFile(at, "utf8")).token).toBe("later");
});

it("replaces complete files and cleans up when renaming is refused", async () => {
  const dir = await folder(), path = join(dir, "a.json");
  await save(path, "first");
  await save(path, "next");
  expect(await readFile(path, "utf8")).toBe("next");
  await save(path, "last", async () => { throw Object.assign(new Error(), { code: "EPERM" }); });
  expect(await readFile(path, "utf8")).toBe("last");
  expect(await readdir(dir)).toEqual(["a.json"]);
});

it("answers an accepted request before shutdown", async () => {
  let closing;
  const server = createServer((req, res) => {
    closing = drain(server);
    setTimeout(() => res.end(JSON.stringify({ say: "done" })), 20);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  expect(await ask({ port: server.address().port, token: "test" }, ["change"])).toEqual({ say: "done" });
  await closing;
});

it("warns once after a stop or a dead owner", async () => {
  const file = join(await folder(), "a.json"), at = heldAt(file);
  for (const pid of [process.pid, 2147483647]) {
    await writeFile(at, JSON.stringify({ pid, token: "old" }));
    if (pid === process.pid) await stopped(at, "old");
    expect((await owner(file)).notice).toMatch(/no longer connected.*Run connect again/);
    expect(await owner(file)).toEqual({});
  }
});

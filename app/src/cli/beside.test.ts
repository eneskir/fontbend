import { describe, expect, it } from "vitest";
import { setKern } from "../core/editor";
import { KITS } from "../core/kit";
import { beside } from "./beside";
import { folder } from "./folder.fixture";
import type { Line } from "./live";
import { engineOf } from "./run";

/** `connect` on harbor.json, and a page that takes whatever font it is sent. */
async function setting() {
  const f = folder(), app = await engineOf(f.around), begun = await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), now: string[] = [];
  let met: (line: Line) => void = () => {};
  const held = beside("harbor.json", "Codex", f.around, async (m) => { met = m; return { at: 2, close: () => {} }; }, (what) => now.push(what));
  const code = /code (\S+):/.exec(await held.connect())![1]!, heard: { ok?: boolean; who?: string; set?: string; n?: number }[] = [];
  let v = 1;
  const line: Line = {
    send: (text) => { const m = JSON.parse(text); heard.push(m); if (m.set) queueMicrotask(() => line.said(JSON.stringify({ n: m.n, v: ++v, done: true, project: m.set }))); },
    close: () => {}, said: () => {}, gone: () => {},
  };
  met(line);
  line.said(JSON.stringify({ code, v, project: await app.projectOf(begun, false), file: true }));
  for (let i = 0; i < 400 && !now.length; i++) await new Promise((r) => setTimeout(r, 20));
  const onPage = async () => app.openProject(heard.filter((m) => m.set).at(-1)!.set!);
  return { ...f, app, begun, held, heard, now, line, onPage, change: (p: string) => line.said(JSON.stringify({ v: ++v, project: p })), command: (...args: string[]) => held.command(args, f.around) };
}

describe("connect in a terminal", () => {
  it("puts their font in the file and a command's change on their page", async () => {
    const s = await setting();
    expect([s.now, s.heard[0]]).toEqual([["joined"], { ok: true, who: "Codex" }]);
    expect(JSON.parse(s.text("harbor.json")).name).toBe("Harbor");
    expect((await s.command("change", "harbor.json", '{"pairs": {"AV": -40}}')).say).toBe("AV changed in harbor.json");
    expect((await s.onPage()).settings.kerns).toEqual({ AV: -40 });
  }, 60000);

  it("shows what the AI writes into the file by hand, and says when that can't be read", async () => {
    const s = await setting(), theirs = JSON.parse(s.text("harbor.json"));
    await s.put("harbor.json", JSON.stringify({ ...theirs, pairs: { To: -25 } }));
    await s.held.level();
    expect((await s.onPage()).settings.kerns).toEqual({ To: -25 });
    await s.put("harbor.json", "{ broken");
    await s.held.level();
    await s.put("harbor.json", JSON.stringify({ ...theirs, pairs: { To: -30 } }));
    expect((await s.command("letter", "harbor.json", "o")).say).toContain("harbor.json was edited, but their page does not show it");
    expect((await s.onPage()).settings.kerns).toEqual({ To: -30 });
  }, 60000);

  it("brings the person's change into the file and tells it once", async () => {
    const s = await setting();
    s.change(await s.app.projectOf(setKern(s.begun, "AV", -30), false));
    await s.held.level();
    expect(JSON.parse(s.text("harbor.json")).pairs).toEqual({ AV: -30 });
    expect((await s.command("letter", "harbor.json", "o")).say).toMatch(/^On their page: pair AV: none -> -30/);
    expect((await s.command("letter", "harbor.json", "o")).say).not.toContain("On their page");
  }, 60000);

  it("hears that they left", async () => {
    const s = await setting();
    s.line.gone();
    expect(s.now).toEqual(["joined", "left"]);
  }, 60000);
});

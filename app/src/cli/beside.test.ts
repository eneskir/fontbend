import { describe, expect, it, vi } from "vitest";
import { marksOf, setKern, withMarks } from "../core/editor";
import { KITS } from "../core/kit";
import { withNotes } from "../core/marks";
import { AGAIN, beside, FETCH, WORKS } from "./beside";
import { folder } from "./folder.fixture";
import type { Line } from "./live";
import { engineOf } from "./run";

/** `connect` on harbor.json, and a page that takes whatever font it is sent. */
async function setting() {
  const f = folder(), app = await engineOf(f.around), begun = await app.stateOf({ name: "Harbor", alphabet: KITS.plain, letters: {} }), now: string[] = [];
  let met: (line: Line) => void = () => {};
  const held = beside("harbor.json", "Codex", f.around, async (_, m) => { met = m; return { close: () => {} }; }, (what) => now.push(what));
  const code = "4K729Q", heard: { ok?: boolean; who?: string; set?: string; n?: number }[] = [];
  let v = 1;
  const line: Line = {
    send: (text) => { const m = JSON.parse(text); if (m.accepted) return; heard.push(m); if (m.set) queueMicrotask(() => line.said(JSON.stringify({ n: m.n, v: ++v, done: true, project: m.set }))); },
    close: () => {}, said: () => {}, gone: () => {},
  };
  await held.connect(code);
  met(line);
  line.said(JSON.stringify({ code }));
  line.said(JSON.stringify({ v, project: await app.projectOf(begun, false), file: true }));
  for (let i = 0; i < 400 && !now.length; i++) await new Promise((r) => setTimeout(r, 20));
  const onPage = async () => app.openProject(heard.filter((m) => m.set).at(-1)!.set!);
  return { ...f, app, begun, held, heard, now, line, onPage, change: (p: string) => line.said(JSON.stringify({ v: ++v, project: p })), command: (...args: string[]) => held.command(args, f.around) };
}

describe("connect in a terminal", () => {
  it("puts their font in the file and a command's change on their page", async () => {
    const s = await setting();
    expect([s.now, s.heard[0]]).toEqual([["joined"], { ok: true, who: "Codex" }]);
    expect(JSON.parse(s.text("harbor.json")).name).toBe("Harbor");
    const shown = await s.command("show", "harbor.json");
    expect(shown.say).toBe(s.text("harbor.json").trimEnd());
    expect(shown.data).toEqual(JSON.parse(shown.say));
    expect((await s.command("change", "harbor.json", '{"pairs": {"AV": -40}}')).say).toBe("AV changed in harbor.json");
    expect((await s.onPage()).settings.kerns).toEqual({ AV: -40 });
  }, 60000);

  it("gives them versions of a letter to pick from, and tells which they took", async () => {
    const s = await setting(), box = (w: number) => ({ advance: w + 50, shapes: [`50,0 50,700 ${w},700 ${w},0`] });
    expect((await s.command("change", "harbor.json", JSON.stringify({ letters: { R: [box(300), box(340)] } }))).say).toContain("R: they pick one of 2 on their page");
    const sent = s.heard.at(-1) as unknown as { char: string; others: string[] };
    expect([sent.char, sent.others.length]).toEqual(["R", 1]);
    s.change(sent.others[0]!);
    expect((await s.command("letter", "harbor.json", "R")).say).toContain("On their page: R: they have version 2 now");
    expect(JSON.parse(s.text("harbor.json")).letters.R).toEqual(box(340));
  }, 60000);

  it("shows what the AI writes into the file by hand, and says when that can't be read", async () => {
    const s = await setting(), theirs = JSON.parse(s.text("harbor.json"));
    await s.put("harbor.json", JSON.stringify({ ...theirs, pairs: { To: -25 } }));
    await s.held.level();
    expect((await s.onPage()).settings.kerns).toEqual({ To: -25 });
    await s.put("harbor.json", "{ broken");
    await s.held.level();
    await s.held.level();
    await s.put("harbor.json", JSON.stringify({ ...theirs, pairs: { To: -30 } }));
    expect((await s.command("letter", "harbor.json", "o")).say.match(/harbor.json was edited, but their page does not show it/g)).toHaveLength(1);
    expect((await s.onPage()).settings.kerns).toEqual({ To: -30 });
  }, 60000);

  it("retries a hand edit after three busy answers and keeps the person's pair", async () => {
    const s = await setting(), send = s.line.send, project = await s.app.projectOf(setKern(s.begun, "AV", -10), false);
    let refused = 0;
    s.line.send = (text) => {
      const m = JSON.parse(text);
      if (refused < 3) s.line.said(JSON.stringify({ n: m.n, v: 2 + refused++, done: false, project }));
      else send(text);
    };
    await s.put("harbor.json", JSON.stringify({ ...JSON.parse(s.text("harbor.json")), pairs: { To: -25 } }));
    await s.held.level();
    expect(refused).toBe(3);
    await s.held.level();
    expect((await s.onPage()).settings.kerns).toEqual({ AV: -10, To: -25 });
    expect((await s.command("show", "harbor.json")).say.match(/pair AV: none -> -10/g)).toHaveLength(1);
  });

  it("brings the person's change into the file and tells it once", async () => {
    const s = await setting();
    s.change(await s.app.projectOf(setKern(s.begun, "AV", -30), false));
    await s.held.level();
    expect(JSON.parse(s.text("harbor.json")).pairs).toEqual({ AV: -30 });
    expect((await s.command("letter", "harbor.json", "o")).say).toMatch(/^On their page: pair AV: none -> -30/);
    expect((await s.command("letter", "harbor.json", "o")).say).not.toContain("On their page");
  }, 60000);

  it("keeps page news separate from the JSON result", async () => {
    const s = await setting();
    s.change(await s.app.projectOf(setKern(s.begun, "AV", -30), false));
    const answer = await s.command("letter", "harbor.json", "o", "--json");
    expect(answer.notice).toContain("pair AV: none -> -30");
    expect(answer.data).toEqual((await s.command("letter", "harbor.json", "o")).data);
  });

  it("hears that their page was closed, and that they left", async () => {
    const s = await setting(), other = await setting();
    s.line.gone();
    expect(s.now).toEqual(["joined", "away"]);
    other.line.said('{"leave":true}');
    expect(other.now).toEqual(["joined", "left"]);
  }, 60000);

  const modes = (s: Awaited<ReturnType<typeof setting>>) => s.heard.flatMap((m) => (m as { asks?: string }).asks ?? []);
  const nobody = () => {};

  it("gives a wait what they ask on the page, after what they changed", async () => {
    const s = await setting(), wait = s.held.wait(nobody);
    s.change(await s.app.projectOf(setKern(s.begun, "AV", -30), false));
    s.line.said(JSON.stringify({ ask: " Make the leg shorter ", char: "R" }));
    expect((await wait).say).toBe("On their page: pair AV: none -> -30\nThey ask, with R open: Make the leg shorter\nDo it, then run wait again.");
    expect(modes(s)).toEqual(["ready", "busy"]);
    const again = s.held.wait(nobody);
    s.line.said(JSON.stringify({ ask: "Rounder", char: null }));
    expect((await again).say).toBe("They ask: Rounder\nDo it, then run wait again.");
    expect(modes(s)).toEqual(["ready", "busy", "ready", "busy"]);
  }, 60000);

  it("explains notes once, however many they send", async () => {
    const s = await setting(), wait = s.held.wait(nobody);
    let marked = s.begun;
    for (const text of ["Shorter leg", "Thinner here"]) {
      marked = withMarks(marked, withNotes(marksOf(marked), "R", [...(marksOf(marked).notes.R ?? []), { x: 300, y: 100, text }]));
      s.change(await s.app.projectOf(marked, false));
      await s.held.level();
    }
    s.line.said(JSON.stringify({ ask: "Make the changes in my notes", char: null }));
    const { say } = await wait;
    expect(say).toContain("Shorter leg");
    expect(say).toContain("Thinner here");
    expect(say.match(/^notes: /gm)).toHaveLength(1);
  }, 60000);

  it("loses nothing they asked while a wait was cut off", async () => {
    const s = await setting();
    let gone = nobody;
    void s.held.wait((go) => { gone = go; });
    gone();
    s.line.said(JSON.stringify({ ask: "One", char: null }));
    expect((await s.held.wait(nobody)).say).toContain("They ask: One");
    void s.held.wait((go) => { gone = go; });
    gone();
    s.line.said(JSON.stringify({ ask: "Two", char: null }));
    expect((await s.command("letter", "harbor.json", "o")).say).toMatch(/^On their page: They ask: Two/);
    expect((await s.command("letter", "harbor.json", "o")).say).not.toContain("Two");
  }, 60000);

  it("tells the page when the AI is heard of no more, and ends a wait with the connection", async () => {
    const s = await setting();
    vi.useFakeTimers();
    try {
      let gone = nobody;
      void s.held.wait((go) => { gone = go; });
      gone();
      vi.advanceTimersByTime(AGAIN - 1);
      expect(modes(s)).toEqual(["ready"]);
      vi.advanceTimersByTime(1);
      expect(modes(s)).toEqual(["ready", "off"]);
      s.line.said(JSON.stringify({ ask: "Late", char: null }));
      vi.advanceTimersByTime(FETCH);
      expect(modes(s).slice(2)).toEqual(["busy", "off"]);
      const wait = s.held.wait(nobody);
      vi.advanceTimersByTime(WORKS);
      expect(modes(s).at(-1)).toBe("off");
      vi.useRealTimers();
      expect((await wait).say).toContain("Late");
    } finally { vi.useRealTimers(); }
    const last = s.held.wait(nobody);
    s.held.over("The connection ended.");
    expect((await last).say).toBe("The connection ended.");
  }, 60000);
});

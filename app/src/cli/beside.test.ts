import { describe, expect, it, vi } from "vitest";
import { marksOf, setKern, setPairing, withMarks } from "../core/editor";
import { KITS } from "../core/kit";
import { withNotes } from "../core/marks";
import { AGAIN, beside, FETCH, WORKS } from "./beside";
import { folder } from "./folder.fixture";
import type { Line } from "./live";
import { engineOf } from "./run";
import { marksOfSource, marksText, type Source } from "./source";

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

  it("keeps a file of a font that was worked on, not of each one they look at", async () => {
    const s = await setting(), other = async (name: string, font: string) => s.app.projectOf(await s.app.stateOf({ name, font, letters: {} }), false), fonts = [await other("One", "inter"), await other("Two", "fraunces"), await other("Three", "inter"), await other("Four", "fraunces")];
    const before = () => [...s.files.keys()].filter((f) => f.includes("-before"));
    for (const font of fonts.slice(0, 3)) {
      s.change(font);
      await s.held.level();
    }
    const { say } = await s.command("show", "harbor.json");
    expect(["One", "Two", "Three"].map((name) => say.includes(`another font, "${name}"`))).toEqual([true, false, true]);
    // The alphabet they had at first is their own work.
    expect(before()).toEqual(["harbor-before.json"]);
    await s.command("change", "harbor.json", '{"pairs": {"AV": -40}}');
    s.change(fonts[3]!);
    expect((await s.command("show", "harbor.json")).say).toContain('"Four"; harbor.json holds it now, and what was in it is in harbor-before-2.json');
    expect(JSON.parse(s.text("harbor-before-2.json"))).toMatchObject({ name: "Three", pairs: { AV: -40 } });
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

  it("loses nothing they asked when the wait is cut off as the answer is on its way", async () => {
    const s = await setting();
    let gone = nobody;
    const dead = vi.fn();
    void s.held.wait((go) => { gone = go; }).then(dead);
    s.line.said(JSON.stringify({ ask: "Keep my words", char: null }));
    gone();
    expect((await s.held.wait(nobody)).say).toContain("They ask: Keep my words");
    expect(dead).not.toHaveBeenCalled();
  }, 60000);

  it("puts no change into a font it was not meant for", async () => {
    const s = await setting(), other = await s.app.projectOf(await s.app.stateOf({ name: "Other", font: "inter", letters: {} }), false);
    s.change(other);
    await expect(s.command("change", "harbor.json", '{"pairs": {"AV": -40}}')).rejects.toThrow(/another font, "Other"[^]*nothing was changed/);
    expect(JSON.parse(s.text("harbor.json")).pairs).toBeUndefined();
    expect((await s.command("change", "harbor.json", '{"pairs": {"AV": -40}}')).say).toBe("AV changed in harbor.json");
  }, 60000);

  it("takes no older project over the font on their page, and keeps what was saved while it answered", async () => {
    const s = await setting(), send = s.line.send;
    await expect(s.command("take", "harbor.json", "old.fontbend")).rejects.toThrow("the font on their page");
    (s.line as { send: (text: string) => void }).send = (text) => {
      const m = JSON.parse(text);
      if (!m.set) return send(text);
      void s.put("harbor.json", JSON.stringify({ ...JSON.parse(s.text("harbor.json")), name: "Hand" })).then(() => s.line.said(JSON.stringify({ n: m.n, v: 2, failed: true, project: m.set })));
    };
    await expect(s.command("change", "harbor.json", '{"pairs": {"AV": -20}}')).rejects.toThrow("saved again");
    expect(JSON.parse(s.text("harbor.json")).name).toBe("Hand");
  }, 60000);

  it("shows an edit of the file saved while the page answered, and keeps a note the AI has not heard of", async () => {
    const s = await setting(), send = s.line.send;
    let first = true;
    (s.line as { send: (text: string) => void }).send = (text) => {
      if (!JSON.parse(text).set || !first) return send(text);
      first = false;
      void s.put("harbor.json", JSON.stringify({ ...JSON.parse(s.text("harbor.json")), pairs: { AV: -20, To: -40 } })).then(() => send(text));
    };
    await s.command("change", "harbor.json", '{"pairs": {"AV": -20}}');
    await s.held.level();
    expect((await s.onPage()).settings.kerns).toEqual({ AV: -20, To: -40 });
    const noted = async (text: string) => { s.change(await s.app.projectOf(withMarks(await s.onPage(), withNotes(marksOf(await s.onPage()), "R", [{ x: 1, y: 2, text }])), false)); await s.held.level(); };
    await noted("unread");
    expect((await s.command("change", "harbor.json", '{"notes": {"R": null}}')).say).toContain("unread");
    expect(marksOf(await s.onPage()).notes.R).toHaveLength(1);
    await s.command("change", "harbor.json", '{"notes": {"R": null}}');
    expect(marksOf(await s.onPage()).notes.R).toBeUndefined();
    const wait = s.held.wait(nobody);
    await noted("told by the wait");
    s.line.said(JSON.stringify({ ask: "Do it", char: null }));
    expect((await wait).say).toContain("told by the wait");
    await s.command("change", "harbor.json", '{"notes": {"R": null}}');
    expect(marksOf(await s.onPage()).notes.R).toBeUndefined();
  }, 60000);

  it("offers no other drawing of a locked letter, and keeps what they asked for when a first look is too long", async () => {
    const s = await setting(), box = (w: number) => ({ advance: w + 50, shapes: [`50,0 50,700 ${w},700 ${w},0`] });
    await s.command("change", "harbor.json", JSON.stringify({ letters: { R: box(300) } }));
    s.change(await s.app.projectOf(withMarks(await s.onPage(), { locked: ["R"], notes: {} }), false));
    await expect(s.command("change", "harbor.json", JSON.stringify({ letters: { R: [box(300), box(340)] } }))).rejects.toThrow("R: locked");
    s.line.said(JSON.stringify({ ask: "Wider please", char: null }));
    expect((await s.held.command(["show", "harbor.json"], s.around, 10)).say).toBe("");
    expect((await s.held.wait(nobody)).say).toContain("Wider please");
  }, 60000);

  it("shows a change whose options come first", async () => {
    const s = await setting();
    await s.command("--json", "change", "harbor.json", '{"pairs": {"AV": -20}}');
    expect((await s.onPage()).settings.kerns).toEqual({ AV: -20 });
  }, 60000);

  it("leaves what they change at the same moment to them", async () => {
    const s = await setting(), send = s.line.send;
    let first = true;
    const late = (pair: string) => { first = true; (s.line as { send: (text: string) => void }).send = (text) => {
      const m = JSON.parse(text);
      if (!m.set || !first) return send(text);
      first = false;
      void s.app.projectOf(setKern(s.begun, pair, -80), false).then((p) => { s.change(p); s.line.said(JSON.stringify({ n: m.n, v: 2, done: false, project: p })); });
    }; };
    late("AV");
    await expect(s.command("change", "harbor.json", '{"pairs": {"AV": -20}}')).rejects.toThrow("they changed AV at the same moment");
    expect(JSON.parse(s.text("harbor.json")).pairs).toEqual({ AV: -80 });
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

it("words of a note that look like a line stay words", () => {
  for (const text of ["[10,20 30,40] remove this", String.raw`\[10,20 30,40] this`, "[wide] foot"]) {
    const marks = { locked: [], notes: { R: [{ x: 1, y: 2, text }, { x: 1, y: 2, text, lines: ["1,1 2,2"] }] } };
    expect(marksOfSource({ name: "A", letters: {}, ...marksText(marks) } as Source)).toEqual(marks);
  }
});

describe("two at work on one font", () => {
  /** The page answers the next change with `project`, which the person has just made. */
  let later = 100;
  const theyChange = (s: Awaited<ReturnType<typeof setting>>, project: string) => {
    const { send } = s.line;
    s.line.send = (text) => {
      const m = JSON.parse(text);
      if (!m.set) return send(text);
      s.line.send = send;
      s.line.said(JSON.stringify({ n: m.n, v: later++, done: false, project }));
    };
  };

  it("leaves what they changed at the same moment, also where the AI gave the value it had before", async () => {
    const s = await setting();
    await s.command("change", "harbor.json", '{"pairs": {"AV": -20}}');
    theyChange(s, await s.app.projectOf(setKern(s.begun, "AV", -80), false));
    await expect(s.command("change", "harbor.json", '{"pairs": {"AV": -20, "To": -10}}')).rejects.toThrow("they changed AV at the same moment");
    expect(JSON.parse(s.text("harbor.json")).pairs).toEqual({ AV: -80 });
    const other = await setting();
    theyChange(other, await other.app.projectOf(setPairing(other.begun, { even: false }), false));
    await expect(other.command("change", "harbor.json", '{"evenPairs": true}')).rejects.toThrow("they changed evenPairs at the same moment");
  }, 60000);

  it("does nothing to another alphabet they opened meanwhile", async () => {
    const s = await setting();
    theyChange(s, await s.app.projectOf(await s.app.stateOf({ name: "Square", alphabet: KITS.square, letters: {} }), false));
    await expect(s.command("change", "harbor.json", '{"pairs": {"AV": -20}}')).rejects.toThrow("nothing was changed");
    expect(JSON.parse(s.text("harbor.json"))).toMatchObject({ name: "Square" });
    expect(JSON.parse(s.text("harbor.json")).pairs?.AV).toBeUndefined();
  }, 60000);

  it("keeps a note the AI has not read, and takes no project while the page is away", async () => {
    const s = await setting(), noted = withMarks(s.begun, { notes: { R: [{ x: 1, y: 2, text: "longer leg" }] }, locked: [] });
    s.change(await s.app.projectOf(noted, false));
    await s.held.level();
    // Too long an answer is not given, so its news are not read either.
    expect((await s.held.command(["show", "harbor.json"], s.around, 1)).say).toBe("");
    await s.command("change", "harbor.json", '{"notes": {"R": null}}');
    expect(JSON.parse(s.text("harbor.json")).notes.R).toHaveLength(1);
    await s.put("old.fontbend", await s.app.projectOf(s.begun, false));
    s.line.gone();
    await expect(s.command("take", "harbor.json", "old.fontbend")).rejects.toThrow("the font on their page");
  }, 60000);

  it("says with their request that the file lacks what they did", async () => {
    const s = await setting();
    await s.put("harbor.json", "{ half");
    const ask = async () => { const said = s.held.wait(() => {}); s.line.said(JSON.stringify({ ask: "do my notes" })); return (await said).say; };
    expect(await ask()).toContain("their page does not show it");
    expect(await ask()).toContain("their page does not show it");
  }, 60000);

  it("keeps a file saved by hand while a change is on its way to the page", async () => {
    const s = await setting(), get = s.files.get.bind(s.files), { send } = s.line, project = await s.app.projectOf(s.begun, false);
    let reads = 0;
    s.files.get = (k) => {
      const data = get(k), now = data && new TextDecoder().decode(data);
      if (now?.includes('"AV"') && ++reads === 2) s.files.set("harbor.json", new TextEncoder().encode(now.replace('"Harbor"', '"Hand"')));
      return data;
    };
    s.line.send = (text) => { const m = JSON.parse(text); if (m.set) s.line.said(JSON.stringify({ n: m.n, v: 100, failed: true, project })); else send(text); };
    await expect(s.command("change", "harbor.json", '{"pairs": {"AV": -20}}')).rejects.toThrow("saved again");
    expect(JSON.parse(s.text("harbor.json")).name).toBe("Hand");
  }, 60000);
});

import { describe, expect, it } from "vitest";
import { BLANK_CHARS, BLANK_SHA256, blankFont } from "./blank";
import type { Drawing, Drawings } from "./draw";
import { setDrawing, startEditing } from "./editor";
import { guideKit, guideLetters, nearLetters, nothingDrawn, signsFrom, withAccented, withWritten } from "./fromBlank";
import { KIT, kitLetters } from "./kit";
import { openedFont, readFontFile } from "./open";
import { boxOf, inkBoxOf, oval, rectangle } from "./shapeEdit";
import { drawnOutline, shapesOf, type Shape } from "./shapes";

const letter = (shapes: readonly Shape[], advance: number): Drawing => ({ ...drawnOutline({ shapes, advance })!, shapes });
const stem = (x: number, wide: number, high: number) => rectangle("add", { x, y: 0 }, { x: x + wide, y: high });
const o = letter([oval("add", { x: 50, y: -10 }, { x: 550, y: 510 }), oval("cut", { x: 180, y: 60 }, { x: 420, y: 440 })], 600);

/** Where the ink of a drawing is. */
const ink = (d: Drawing) => inkBoxOf(shapesOf(d)!.shapes)!;
const pieces = (d: Drawing) => shapesOf(d)!.shapes.filter((s) => s.ink === "add").map((s) => boxOf([s])!).sort((a, b) => a.l - b.l || a.b - b.b);
const poly = (...points: readonly (readonly [number, number])[]): Shape => ({ ink: "add", nodes: points.map(([x, y]) => ({ x, y })) });

describe("an alphabet begun empty", () => {
  it("is said to hold nothing until its first letter is drawn", async () => {
    const opened = await readFontFile(blankFont() as Uint8Array<ArrayBuffer>, async (b) => b);
    if (!opened.ok) throw new Error(opened.problem.kind);
    const start = startEditing(openedFont(opened.file, { sha256: BLANK_SHA256, fileName: "Blank.ttf", url: "blank:", oflTemplate: "" }));
    expect(nothingDrawn(start)).toBe(true);
    expect(nothingDrawn(setDrawing(start, "o", o))).toBe(false);
  });
});

describe("the signs a handwriting sheet leaves out", () => {
  const line = (l: number, b: number, r: number, t: number, advance = r + 60) => letter([rectangle("add", { x: l, y: b }, { x: r, y: t })], advance);
  const slash = letter([poly([60, 0], [360, 700], [430, 700], [130, 0])], 490);
  const own: Drawings = {
    x: letter([stem(40, 80, 480)], 160), H: letter([stem(50, 80, 700)], 180), "-": line(60, 220, 310, 280), "+": line(60, 100, 420, 460), "/": slash, "'": line(60, 480, 120, 700), ".": line(60, 0, 120, 60), ",": letter([poly([60, -110], [100, 70], [160, 70], [120, -110])], 220),
    "<": letter([poly([60, 250], [60, 290], [400, 440], [400, 380], [140, 270], [400, 160], [400, 100])], 460), "(": line(60, -100, 160, 740), "%": letter([oval("add", { x: 60, y: 400 }, { x: 240, y: 700 }), poly([120, 0], [420, 700], [480, 700], [180, 0]), oval("add", { x: 400, y: 0 }, { x: 580, y: 300 })], 640),
  };
  const made = signsFrom(own);

  it("are lines as thick as the hyphen, each as long as its kind", () => {
    const [hyphen, en, em, minus] = [own["-"]!, made["–"]!, made["—"]!, made["−"]!].map(ink), wide = (b: typeof hyphen) => b!.r - b!.l;
    for (const b of [en, em, minus]) expect(b!.t - b!.b).toBe(60);
    expect(wide(hyphen)).toBeLessThan(wide(en));
    expect(wide(en) * 1.4).toBeLessThan(wide(em));
    expect(wide(minus)).toBe(360);
    // The sums share the middle of the plus.
    expect((minus!.b + minus!.t) / 2).toBe(280);
    const two = pieces(made["="]!);
    expect(two).toHaveLength(2);
    expect(two.map((b) => (b.b + b.t) / 2).reduce((a, b) => a + b) / 2).toBe(280);
    expect(ink(made._!).t).toBeLessThan(0);
  });

  it("are strokes turned, stood up and crossed", () => {
    const lean = (d: Drawing) => { const n = shapesOf(d)!.shapes[0]!.nodes, at = (y: number) => n.filter((p) => Math.abs(p.y - y) < 5).reduce((s, p, _, all) => s + p.x / all.length, 0), b = ink(d); return at(b.t) - at(b.b); };
    expect(lean(own["/"]!)).toBe(300);
    expect(lean(made["\\"]!)).toBe(-300);
    expect(Math.abs(lean(made["|"]!))).toBeLessThan(4);
    expect(lean(made["′"]!)).toBeGreaterThan(40);
    const bar = ink(made["|"]!), dagger = ink(made["†"]!);
    expect(bar.r - bar.l).toBeLessThan(80);
    expect(dagger.r - dagger.l).toBeGreaterThan(300);
    expect(pieces(made["‡"]!)).toHaveLength(1);
    expect(pieces(made['"']!)).toHaveLength(2);
    expect(pieces(made["″"]!)).toHaveLength(2);
  });

  it("take a loose accent off a letter that wears it, small letters first", () => {
    const body = stem(60, 80, 480), high = rectangle("add", { x: 70, y: 560 }, { x: 130, y: 640 }), top = rectangle("add", { x: 40, y: 760 }, { x: 160, y: 840 });
    const signs = signsFrom({ x: own.x!, H: own.H!, "'": own["'"]!, É: letter([stem(60, 80, 700), top], 200), é: letter([body, high], 200), ã: letter([body, high], 200), à: letter([body, high], 200) });
    expect(Object.keys(signs)).toEqual(expect.arrayContaining(["´", "˜", "`"]));
    expect(signs["ˆ"]).toBeUndefined();
    for (const c of ["´", "˜", "`"]) expect([ink(signs[c]!).r - ink(signs[c]!).l, ink(signs[c]!).b, ink(signs[c]!).t]).toEqual([60, 560, 640]);
    // A letter written in one stroke has none to give; the next one is asked, and ķ wears a comma.
    const joined = letter([stem(60, 80, 640)], 200), below = rectangle("add", { x: 70, y: -140 }, { x: 130, y: -10 });
    for (const pair of [{ é: joined, á: letter([body, high], 200) }, { á: letter([body, high], 200), é: joined }]) expect(signsFrom(pair)["´"]).toBeDefined();
    expect(signsFrom({ ķ: letter([body, below], 200), ç: letter([body, below], 200) })["¸"]).toBeDefined();
    // Without one, the grave is the apostrophe leaning, clear of the small letters.
    expect(ink(made["`"]!).b).toBeGreaterThan(500);
    const low = signsFrom({ x: own.x!, H: own.H!, "'": letter([rectangle("add", { x: 60, y: 340 }, { x: 120, y: 560 })], 180) });
    expect(ink(low["`"]!).b).toBeGreaterThan(ink(own.x!).t);
  });

  it("face the ones written and stand where their kind does", () => {
    expect(ink(made[")"]!).r - ink(made[")"]!).l).toBe(100);
    expect(Object.keys(made)).toEqual(expect.arrayContaining([..."›«»>:;…‚„’”‘“ʼ‟^⟨⟩‐‑⁒"]));
    expect(ink(made["’"]!).t).toBe(700);
    expect(pieces(made["«"]!)).toHaveLength(2);
    expect([ink(made["⟨"]!).b, ink(made["⟨"]!).t]).toEqual([-100, 740]);
    // The lower ring of the percent sign once more.
    expect(pieces(made["‰"]!).slice(-1).map((b) => [b.r - b.l, b.b, b.t])).toEqual([[180, 0, 300]]);
  });

  it("come only from strokes that are there, and never in place of one that was written", () => {
    expect(Object.keys(signsFrom({ l: own.H! }))).toEqual([]);
    expect(Object.keys(signsFrom({ ".": own["."]! })).sort()).toEqual([..."·:…"].sort());
    expect(signsFrom({ ...own, "=": own["-"]! })["="]).toBeUndefined();
  });

  it("follow a sign that is written again, but for those drawn by hand", () => {
    const mine = line(60, 200, 500, 260), first = withWritten({}, own), kept = withWritten({ ...first, "—": mine }, { "-": line(60, 200, 310, 300) });
    expect(first["–"]!.d).toBe(made["–"]!.d);
    expect(ink(kept["–"]!).t - ink(kept["–"]!).b).toBe(100);
    expect(kept["—"]).toBe(mine);
    expect(kept["/"]).toBe(own["/"]);
  });
});

describe("a font drawn from nothing", () => {
  it("gives letters to draw over in strokes as wide as the drawn ones", () => {
    expect(guideKit({})).toEqual(KIT);
    expect(guideKit({ l: letter([stem(60, 160, 750)], 280) })).toMatchObject({ stem: 160, bar: 139 });
    const round = guideKit({ o });
    expect(Math.abs(round.stem - 130)).toBeLessThan(3);
    expect(Math.abs(round.bar - 70)).toBeLessThan(3);
    expect([...guideLetters(KIT).keys()].length).toBe([...BLANK_CHARS].length);
  });

  it("puts the accents on every letter that is drawn, and leaves the user's own accented ones", () => {
    const mine = letter([stem(0, 90, 500)], 200), all = withAccented({ o, ö: mine });
    expect(all.ö).toBe(mine);
    expect(Object.keys(all)).toEqual(expect.arrayContaining(["ó", "õ", "ø", "ő"]));
    expect(all.ó!.advance).toBe(600);
    expect(all.é).toBeUndefined();
    expect(all["ı"]).toBeUndefined();
  });

  it("stands the letters with a dot on the user's i without it", () => {
    const i = letter([stem(60, 90, 500), stem(60, 90, 90)].map((s, k) => (k ? { ...s, nodes: s.nodes.map((p) => ({ ...p, y: p.y + 600 })) } : s)), 210), all = withAccented({ i });
    expect(boxOf(all["ı"]!.shapes!)!.t).toBe(500);
    expect(all.í!.shapes!.length).toBeGreaterThan(1);
    expect(all.i).toBe(i);
  });

  it("offers the drawn letters one can start from, turned where that is what makes it", () => {
    const n = letter([stem(60, 90, 500), stem(300, 60, 400)], 420), b = letter([stem(60, 90, 750), stem(150, 200, 500)], 420), own: Drawings = { n, b };
    expect(nearLetters(own, "h", 3).map((l) => l.char)).toEqual(["n", "b"]);
    const [u] = nearLetters(own, "u", 1), [d] = nearLetters(own, "d", 1), [p] = nearLetters(own, "p", 1);
    // The tall stem of n stands at the right of u, and the short one hangs from the top.
    expect(boxOf([u!.drawn.shapes[0]!])).toEqual({ l: 270, r: 360, b: 0, t: 500 });
    expect(boxOf([u!.drawn.shapes[1]!])).toEqual({ l: 60, r: 120, b: 100, t: 500 });
    expect(boxOf([d!.drawn.shapes[0]!])).toEqual({ l: 270, r: 360, b: 0, t: 750 });
    expect(boxOf([p!.drawn.shapes[0]!])).toEqual({ l: 60, r: 150, b: -250, t: 500 });
    expect(nearLetters(own, "x", 3)).toEqual([]);
  });

  it("keeps the ready alphabet's own letters as they are", () => expect(kitLetters(KIT, {}, "a").get("a")).toEqual(guideLetters(KIT).get("a")));
});

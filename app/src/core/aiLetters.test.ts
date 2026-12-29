import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { afterAi, afterUser, choiceOf, choose, chooseNone, chosen, keepLocked, pick, revised, sideOf, undoAll } from "./aiLetters";
import { parseCatalog } from "./catalog";
import { marksOf, setAxis, setDrawing, setKern, setTweak, startEditing, withMarks, type EditorState } from "./editor";
import { drawnOutline, type Shape } from "./shapes";
import { withOwn } from "./mixing";

const inter = startEditing(parseCatalog(catalog).fonts.find((f) => f.id === "inter")!);
const stem = (x: number): Shape[] => [{ ink: "add", nodes: [{ x: 50, y: 0 }, { x, y: 0 }, { x, y: 700 }, { x: 50, y: 700 }] }];
const draw = (s: EditorState, c: string, x: number) => setDrawing(s, c, { ...drawnOutline({ shapes: stem(x), advance: 260 })!, shapes: stem(x) });
const mine = draw(inter, "R", 100), ai = ["R", "s", "a"].reduce((s, c) => draw(s, c, 200), mine);

describe("the letters an AI changed", () => {
  it("take the AI's pairs with them, not the ones the user set since", () => {
    const before = setKern(mine, "Ta", -5), now = setKern(setKern(ai, "AV", -30), "Ta", -15), known = afterAi(null, before, now)!;
    expect(undoAll(setKern(now, "To", -10), known).settings.kerns).toEqual({ To: -10, Ta: -5 });
    expect(undoAll(setKern(now, "AV", -50), known).settings.kerns).toEqual({ AV: -50, Ta: -5 });
  });

  it("leave a locked one as it was, and get their notes back with the drawing", () => {
    const marks = { notes: { R: [{ x: 1, y: 2, text: "shorter" }] }, locked: ["a"] }, before = withMarks(mine, marks);
    const now = keepLocked(before, withMarks(ai, { notes: {}, locked: ["a"] }));
    expect(now.settings.drawings.a).toBeUndefined();
    expect(now.settings.drawings.s).toEqual(ai.settings.drawings.s);
    const known = afterAi(null, before, now)!;
    expect(undoAll(now, known).settings).toEqual(before.settings);
    expect(undoAll(withMarks(now, { notes: {}, locked: ["R", "a"] }), known).settings.marks).toEqual({ ...marks, locked: ["R", "a"] });
  });

  it("go back one by one, to the user's drawing or the font's own letter, and forward again", () => {
    const known = afterAi(null, mine, ai)!;
    expect([...known.letters.keys()].sort()).toEqual(["R", "a", "s"]);
    const back = pick(pick(ai, known, "R", "before"), known, "s", "before");
    expect(back.settings.drawings.R).toEqual(mine.settings.drawings.R);
    expect(back.settings.drawings.s).toBeUndefined();
    expect(["R", "s", "a"].map((c) => sideOf(known, back, c))).toEqual(["before", "before", "after"]);
    expect(pick(pick(back, known, "R", "after"), known, "s", "after").settings).toEqual(ai.settings);
  });

  it("keep their first version over several changes, the user's picks among them", () => {
    const first = afterAi(null, mine, ai)!, picked = pick(ai, first, "s", "before"), next = draw(draw(picked, "a", 300), "s", 300), known = afterAi(first, picked, next)!;
    expect(known.letters.get("a")!.before.drawing).toBeNull();
    expect(known.letters.get("a")!.after.drawing).toEqual(next.settings.drawings.a);
    expect(undoAll(next, known).settings).toEqual(mine.settings);
    expect(afterAi(known, next, mine)).toBeNull();
  });

  it("leave the list once the user draws on them, and all do in another font", () => {
    const known = afterAi(null, mine, ai)!, now = draw(ai, "a", 150), left = afterUser(known, now)!;
    expect([...left.letters.keys()].sort()).toEqual(["R", "s"]);
    expect(undoAll(now, left).settings.drawings).toEqual({ R: mine.settings.drawings.R, a: now.settings.drawings.a });
    expect(afterUser(known, { ...ai, work: {} })).toBeNull();
    expect(afterUser(known, setAxis(ai, "wght", 700))).toBe(known);
  });

  it("take the AI's other changes back with them, but never the user's", () => {
    const heavy = setAxis(ai, "wght", 800), known = afterAi(null, mine, heavy)!;
    expect(undoAll(heavy, known).settings).toEqual(mine.settings);
    const own = undoAll(setAxis(heavy, "wght", 500), known);
    expect(own.settings.axes.wght).toBe(500);
    expect(own.settings.drawings).toEqual(mine.settings.drawings);
  });

  it("bring back only the notes the AI took, and one letter's with that letter", () => {
    const note = (text: string) => ({ x: 1, y: 2, text }), noted = (s: EditorState, notes: Record<string, ReturnType<typeof note>[]>) => withMarks(s, { notes, locked: [] });
    const before = noted(mine, { R: [note("old"), note("still")], s: [note("rounder")] }), now = noted(ai, { R: [note("still")] }), known = afterAi(null, before, now)!;
    expect(marksOf(undoAll(now, known)).notes).toEqual(marksOf(before).notes);
    // One the user took away since stays away, one they wrote stays there.
    expect(marksOf(undoAll(noted(ai, { R: [note("new")] }), known)).notes).toEqual({ R: [note("old"), note("new")], s: [note("rounder")] });
    const back = pick(now, known, "R", "before");
    expect(marksOf(back).notes).toEqual({ R: [note("old"), note("still")] });
    expect(marksOf(pick(back, known, "R", "after")).notes).toEqual({ R: [note("still")] });
    // Written between two of its changes, and done in the second.
    const later = noted(now, { R: [note("still"), note("later")] }), last = noted(draw(later, "s", 300), { R: [note("still")] });
    expect(marksOf(undoAll(last, afterAi(known, later, last)!)).notes.R).toEqual([note("old"), note("later"), note("still")]);
  });

  it("leave what the user set between the AI's changes, on a slider, the name or the letter", () => {
    const known = afterAi(null, mine, ai)!, own = { ...setTweak(setAxis(ai, "wght", 650), "R", { width: 150 } as never), name: "Mine" }, next = draw(own, "s", 300), back = undoAll(next, afterAi(known, own, next)!);
    expect(back.settings.axes.wght).toBe(650);
    expect(back.name).toBe("Mine");
    expect(back.settings.tweaks.R).toEqual(own.settings.tweaks.R);
    expect(back.settings.drawings).toEqual(mine.settings.drawings);
    expect(pick(own, known, "R", "before").settings.tweaks.R).toEqual(own.settings.tweaks.R);
    // A name given since does not keep the AI's weight.
    const heavy = setAxis(ai, "wght", 800), renamed = undoAll({ ...heavy, name: "Mine" }, afterAi(null, mine, heavy)!);
    expect(renamed.settings).toEqual(mine.settings);
    expect(renamed.name).toBe("Mine");
  });

  it("know a drawing whose fields come back in another order, and a lock its weight", () => {
    const R = mine.settings.drawings.R!, turned = setDrawing(mine, "R", Object.fromEntries(Object.entries(R).reverse()) as unknown as typeof R);
    expect(afterAi(null, mine, turned)).toBeNull();
    const locked = withMarks(mine, { notes: {}, locked: ["R"] });
    expect(keepLocked(locked, { ...mine, settings: { ...mine.settings, homes: {} } }).settings.homes).toEqual(mine.settings.homes);
  });
});

describe("versions of one letter", () => {
  const note = { x: 1, y: 2, text: "three ideas" }, before = withMarks(mine, { notes: { R: [note] }, locked: [] });
  const [one, two, three] = [200, 300, 400].map((x) => withMarks(draw(before, "R", x), { notes: {}, locked: [] })) as [EditorState, EditorState, EditorState], choice = choiceOf(before, one, [two, three], "R")!;

  it("go from one to another and back to the letter before them, its note too", () => {
    expect(chosen(choice, one)).toBe(0);
    const at = choose(one, choice, 2);
    expect(chosen(choice, at)).toBe(2);
    expect(at.settings).toEqual(three.settings);
    expect(chooseNone(choose(at, choice, 1), choice).settings).toEqual(before.settings);
  });

  it("leave what the user set meanwhile, and end once they draw on the letter", () => {
    const wide = setTweak(one, "R", { width: 110, spacing: 0 } as never), at = choose(wide, choice, 1);
    expect(at.settings.tweaks).toEqual(wide.settings.tweaks);
    const own = draw(at, "R", 350);
    expect(chosen(choice, own)).toBe(-1);
    expect(choose(own, choice, 0)).toBe(own);
    expect(chooseNone(own, choice)).toBe(own);
    expect(chosen(choice, { ...one, work: {} })).toBe(-1);
  });

  it("work for a letter the font had no drawing of", () => {
    const bare = choiceOf(inter, draw(inter, "s", 200), [draw(inter, "s", 300)], "s")!;
    expect(chooseNone(draw(inter, "s", 200), bare).settings.drawings.s).toBeUndefined();
    expect(choiceOf(inter, inter, [inter], "s")).toBeNull();
  });

  it("count as the AI's version of the letter among its other changes, until the user has settled on one", () => {
    const now = draw(one, "a", 200), known = afterAi(null, before, now)!, at = choose(now, choice, 1), next = revised(known, at, "R")!;
    expect(sideOf(next, at, "R")).toBe("after");
    expect([...revised(next, at, "R", true)!.letters.keys()]).toEqual(["a"]);
    const asked = { R: [{ x: 1, y: 2, text: "shorter" }], a: [{ x: 1, y: 2, text: "wider" }] };
    expect(revised({ ...next, done: asked }, at, "R", true)!.done).toEqual({ a: asked.a });
    expect(revised({ ...next, done: asked }, at, "R")!.done).toEqual(asked);
    expect([...revised(next, chooseNone(at, choice), "R")!.letters.keys()]).toEqual(["a"]);
  });

  it("take the AI's pairs back in the font too, over two turns of it and with a letter of the user's own", () => {
    const one = setKern(ai, "AV", -30), known = afterAi(null, mine, one)!, theirs = setKern(one, "To", -10), two = draw(theirs, "s", 300), own = draw(one, "X", 320);
    const once = undoAll(theirs, known), twice = undoAll(two, afterAi(known, theirs, two)!), drew = undoAll(own, afterUser(known, own)!);
    expect([once, twice, drew].map((s) => s.settings.kerns)).toEqual([{ To: -10 }, { To: -10 }, {}]);
    for (const s of [once, twice, drew]) expect(s.font).toBe(withOwn(s.font, s.settings));
  });
});

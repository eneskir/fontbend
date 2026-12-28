import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { afterAi, afterUser, keepLocked, pick, sideOf, undoAll } from "./aiLetters";
import { parseCatalog } from "./catalog";
import { setAxis, setDrawing, startEditing, withMarks, type EditorState } from "./editor";
import { drawnOutline, type Shape } from "./shapes";

const inter = startEditing(parseCatalog(catalog).fonts.find((f) => f.id === "inter")!);
const stem = (x: number): Shape[] => [{ ink: "add", nodes: [{ x: 50, y: 0 }, { x, y: 0 }, { x, y: 700 }, { x: 50, y: 700 }] }];
const draw = (s: EditorState, c: string, x: number) => setDrawing(s, c, { ...drawnOutline({ shapes: stem(x), advance: 260 })!, shapes: stem(x) });
const mine = draw(inter, "R", 100), ai = ["R", "s", "a"].reduce((s, c) => draw(s, c, 200), mine);

describe("the letters an AI changed", () => {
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
});

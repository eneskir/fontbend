import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { withAbout, setDrawing, selectFont, setAxis, withMarks, startEditing, type EditorState } from "./editor";
import { packSteps, readSteps, stepsFrom } from "./keptSteps";
import { createHistory } from "./undo";

const fonts = parseCatalog(catalog).fonts, font = (id: string) => fonts.find((f) => f.id === id)!;

/** The history after these changes, a second apart, and the state it ends in. */
function made(changes: ((s: EditorState) => EditorState)[]) {
  const history = createHistory(1000);
  let state = startEditing(font("inter")), at = 1000;
  for (const change of changes) { const before = state; state = change(state); history.record(state, before, (at += 1000)); }
  return { history, state };
}
const changes = [(s: EditorState) => setAxis(s, "wght", 700), (s: EditorState) => selectFont(s, font("fraunces")), (s: EditorState) => setAxis(s, "wght", 300)];
const weights = (list: readonly { step: Pick<EditorState, "font" | "settings"> }[]) => list.map(({ step }) => [step.font.id, step.settings.axes.wght]);

describe("kept steps", () => {
  it("come back on the next visit, those undone among them", () => {
    const { history, state } = made(changes), back = history.undo(state)!, { list, here } = history.entries(back);
    const kept = readSteps(packSteps(list, here)), again = createHistory(9000), found = stepsFrom(fonts, kept, back)!;
    again.bring(found.list, found.here);
    expect(weights(again.entries(back).list)).toEqual([["inter", undefined], ["inter", 700], ["fraunces", undefined], ["fraunces", 300]]);
    expect(again.entries(back).list.map((e) => e.at)).toEqual([1000, 2000, 3000, 4000]);
    expect(again.redo(back)!.settings.axes.wght).toBe(300);
  });

  it("bring back the name a font had", () => {
    const { history, state } = made([(s) => setAxis(s, "wght", 700), (s) => ({ ...s, name: "Harbor" })]), { list, here } = history.entries(state);
    const kept = readSteps(packSteps(list, here));
    expect(stepsFrom(fonts, kept, state)!.list.map((e) => e.step.name)).toEqual([null, null, "Harbor"]);
  });

  it("bring back each font's own maker and license, and no other's", () => {
    const about = { designer: "Firstname Lastname", license: "OFL" } as const;
    const { history, state } = made([(s) => withAbout(setAxis(s, "wght", 700), about), (s) => selectFont(s, font("fraunces"))]), { list, here } = history.entries(state);
    const kept = readSteps(packSteps(list, here));
    expect(stepsFrom(fonts, kept, state)!.list.map((e) => e.step.settings.about)).toEqual([undefined, about, undefined]);
    expect(stepsFrom(fonts, kept, withAbout(state, about))).toBeNull();
  });

  it("stand before what was done meanwhile", () => {
    const { history, state } = made(changes), { list, here } = history.entries(state), again = createHistory(9000), next = setAxis(state, "wght", 400);
    again.record(next, state, 10000);
    const found = stepsFrom(fonts, readSteps(packSteps(list, here)), again.entries(next).list[0]!.step)!;
    again.bring(found.list, found.here);
    expect(weights(again.entries(next).list).map(([, w]) => w)).toEqual([undefined, 700, undefined, 300, 400]);
    expect(again.canRedo).toBe(false);
  });

  it("stay away from another font than the one the page was left with", () => {
    const { history, state } = made(changes), { list, here } = history.entries(state);
    expect(stepsFrom(fonts, readSteps(packSteps(list, here)), startEditing(font("inter")))).toBeNull();
  });

  it("stay away from the same font with other notes, which another tab left", () => {
    const lock = (c: string) => (s: EditorState) => withMarks(s, { notes: {}, locked: [c] }), { history, state } = made([lock("R")]), { list, here } = history.entries(state), kept = readSteps(packSteps(list, here));
    expect(stepsFrom(fonts, kept, state)!.list).toHaveLength(2);
    expect(stepsFrom(fonts, kept, lock("A")(state))).toBeNull();
  });

  it("lose the oldest first where the browser's room ends", () => {
    const { history, state } = made(Array.from({ length: 40 }, (_, i) => (s: EditorState) => setAxis(s, "wght", 300 + i))), { list, here } = history.entries(state);
    const text = packSteps(list, here, 1200), kept = readSteps(text)!;
    expect(text.length).toBeLessThan(1260);
    expect(kept.list.length).toBeGreaterThan(5);
    expect(kept.list.length).toBeLessThan(41);
    expect(kept.list[kept.here]!.link).toContain("339");
  });

  it("leave text alone that can't be read", () => {
    for (const text of [null, "", "{", "null", "[]", '{"v":2,"here":0,"steps":[]}', '{"v":1,"here":0,"steps":[]}', '{"v":1,"here":0,"steps":[[1,2]]}']) expect(readSteps(text), String(text)).toBeNull();
  });
});

it("rejects history that borrows more text than the next step has", () => {
  const { history, state } = made(changes), { list, here } = history.entries(state);
  const saved = JSON.parse(packSteps(list, here));
  saved.steps[1][1] = [0, "", 1];
  expect(readSteps(JSON.stringify(saved))).toBeNull();
});

it("keeps Undo when a large undone drawing fills History", () => {
  const { history, state } = made([changes[0]!]);
  const before = history.entries(state), budget = packSteps(before.list, before.here).length;
  const drawn = setDrawing(state, "a", { d: "M0 0L100 0L100 500L0 500Z", advance: 400 });
  history.record(drawn, state, 3000);
  const { list, here } = history.entries(history.undo(drawn)!);
  const restored = stepsFrom(fonts, readSteps(packSteps(list, here, budget)), state);
  expect(restored && weights(restored.list)).toEqual(weights(before.list));
});

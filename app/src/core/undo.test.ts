import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { selectFont, setAxis, startEditing, type EditorState } from "./editor";
import { STEP_GAP_MS, STEPS_KEPT, createHistory } from "./undo";

const fonts = parseCatalog(catalog).fonts;
const inter = fonts.find((f) => f.id === "inter")!, fraunces = fonts.find((f) => f.id === "fraunces")!;

/** Runs changes through a history as the store would, each `gap` ms after the last. */
function run(start: EditorState, changes: ((s: EditorState) => EditorState)[], gap = STEP_GAP_MS + 1) {
  const history = createHistory();
  let state = start, at = 0;
  for (const change of changes) {
    const before = state;
    state = change(state);
    history.record(state, before, (at += gap));
  }
  return { history, state };
}

describe("undo", () => {
  const start = startEditing(inter);

  it("takes back a name, and nothing comes forward over one given after an undo", () => {
    const { history, state } = run(start, [(s) => setAxis(s, "wght", 700), (s) => ({ ...s, name: "Harbor" })]);
    const back = history.undo(state)!;
    expect([back.name, back.settings.axes.wght]).toEqual([null, 700]);
    const named = { ...back, name: "Marrow" };
    history.record(named, back, 1e6);
    expect(history.canRedo).toBe(false);
  });

  it("steps back and forward through changes, font switches included", () => {
    const { history, state } = run(start, [(s) => setAxis(s, "wght", 700), (s) => selectFont(s, fraunces), (s) => setAxis(s, "wght", 300)]);
    const one = history.undo(state)!;
    expect([one.font.id, one.settings.axes.wght]).toEqual(["fraunces", undefined]);
    const two = history.undo(one)!;
    expect([two.font.id, two.settings.axes.wght]).toEqual(["inter", 700]);
    expect(history.redo(two)!.font.id).toBe("fraunces");
  });

  it("makes one step of changes closer together than the gap, as a dragged slider", () => {
    const drag = [500, 520, 560, 610, 640].map((w) => (s: EditorState) => setAxis(s, "wght", w));
    const { history, state } = run(start, drag, 16);
    const back = history.undo(state)!;
    expect(back.settings).toBe(start.settings);
    expect(history.canUndo).toBe(false);
  });

  it("makes one step of one press, however slowly it drags, and two of two", () => {
    const history = createHistory(), states = [start, ...[500, 520, 560].map((w) => setAxis(start, "wght", w))];
    for (let i = 1; i < states.length; i++) history.record(states[i]!, states[i - 1]!, i * 5000, i < 3 ? 1 : 2);
    const back = history.undo(states[3]!)!;
    expect(back.settings.axes.wght).toBe(520);
    expect(history.undo(back)!.settings).toBe(start.settings);
  });

  it("keeps the sample and its text, and forgets the redo steps once a new change comes", () => {
    const { history, state } = run(start, [(s) => setAxis(s, "wght", 700)]);
    const back = history.undo({ ...state, text: "Kahve", size: 120 })!;
    expect([back.text, back.size]).toEqual(["Kahve", 120]);
    history.record(setAxis(back, "wght", 300), back, 10_000);
    expect(history.canRedo).toBe(false);
  });

  it("lists every state oldest first with when it came about, and goes to any of them in one move", () => {
    const { history, state } = run(start, [(s) => setAxis(s, "wght", 500), (s) => setAxis(s, "wght", 600), (s) => setAxis(s, "wght", 700)]);
    const { list, here } = history.entries(state);
    expect(list.map((e) => e.step.settings.axes.wght)).toEqual([undefined, 500, 600, 700]);
    expect(list.map((e) => e.at)).toEqual([0, 601, 1202, 1803]);
    expect(here).toBe(3);
    const first = history.goTo(0, state)!;
    expect(first.settings).toBe(start.settings);
    expect(history.entries(first).here).toBe(0);
    expect(history.entries(first).list.map((e) => e.at)).toEqual([0, 601, 1202, 1803]);
    const third = history.goTo(2, first)!;
    expect(third.settings.axes.wght).toBe(600);
    expect(history.goTo(2, third)).toBeNull();
  });

  it("records no step for a change that leaves the font as it was, and keeps the latest steps", () => {
    const { history } = run(start, [(s) => ({ ...s, text: "Kahve" })]);
    expect(history.canUndo).toBe(false);
    const many = run(start, Array.from({ length: STEPS_KEPT + 5 }, (_, i) => (s: EditorState) => setAxis(s, "wght", 200 + i)));
    let s: EditorState | null = many.state, steps = 0;
    while ((s = many.history.undo(s))) steps++;
    expect(steps).toBe(STEPS_KEPT);
  });
});

it("undoes a quick switch without undoing the rename", () => {
  const { history, state } = run(startEditing(inter), [
    (s) => ({ ...s, name: "New" }), () => startEditing(fraunces),
  ], 300);
  expect(history.undo(state)?.name).toBe("New");
});

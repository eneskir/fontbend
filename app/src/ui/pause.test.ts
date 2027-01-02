import { beforeEach, describe, expect, it, vi } from "vitest";
import data from "../catalog.json";
import { parseCatalog } from "../core/catalog";
import { sameWork, selectFont, setAxis, setKern, startEditing } from "../core/editor";
import { createStore } from "../store";
import { afterPause } from "./pause";

const [inter, fraunces] = ["inter", "fraunces"].map((id) => parseCatalog(data).fonts.find((f) => f.id === id)!) as [never, never];

describe("a change that waits for a pause", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("window", globalThis); });

  it("is made once the hand rests, the last one of a drag", () => {
    const store = createStore(startEditing(inter)), pause = afterPause(store, 200);
    for (const n of [-10, -20, -30]) pause.later((s) => setKern(s, "AV", n));
    expect(store.get().settings.kerns).toEqual({});
    vi.advanceTimersByTime(200);
    expect(store.get().settings.kerns).toEqual({ AV: -30 });
  });

  it("is made before the next pair is turned to", () => {
    const store = createStore(startEditing(inter)), pause = afterPause(store, 200);
    pause.later((s) => setKern(s, "AV", -30));
    pause.now();
    pause.later((s) => setKern(s, "To", -20));
    vi.advanceTimersByTime(200);
    expect(store.get().settings.kerns).toEqual({ AV: -30, To: -20 });
  });

  it("is made before another change, none of the two lost", () => {
    const store = createStore(startEditing(inter)), pause = afterPause(store, 200);
    pause.later((s) => setKern(s, "AV", -30));
    store.update((s) => setAxis(s, "wght", 700));
    expect([store.get().settings.kerns, store.get().settings.axes.wght]).toEqual([{ AV: -30 }, 700]);
  });

  it("goes to the font it was made in when another is opened at once", () => {
    const store = createStore(startEditing(inter)), pause = afterPause(store, 200), left: object[] = [];
    store.subscribe((now, before) => { if (now.font.family !== before.font.family) left.push(before.settings.kerns); });
    pause.later((s) => setKern(s, "AV", -30));
    store.update((s) => selectFont(s, fraunces));
    expect(left).toEqual([{ AV: -30 }]);
    expect(pause.waiting).toBe(false);
    vi.advanceTimersByTime(200);
    expect(store.get().settings.kerns).toEqual({});
  });
});

describe("a piece of work", () => {
  it("stays the same through its changes and is another once a font is opened, the same one too", () => {
    const start = startEditing(inter);
    expect(sameWork(start, setAxis(start, "wght", 700))).toBe(true);
    expect(sameWork(start, selectFont(start, fraunces))).toBe(false);
    expect(sameWork(start, startEditing(inter))).toBe(false);
  });
});

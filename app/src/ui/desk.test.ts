import { beforeEach, describe, expect, it, vi } from "vitest";
import data from "../catalog.json";
import drawnBreaks from "../drawnBreaks.json";
import { BLANK_SHA256 } from "../core/blank";
import { parseCatalog } from "../core/catalog";
import { withShapes, selectFont, setAxis, setDrawing, setFollows, setKit, setTweak, startEditing } from "../core/editor";
import { inter } from "../core/fixtures";
import { KIT, kitLetters } from "../core/kit";
import { withOwn } from "../core/mixing";
import { boxOf, moveNodes, oval, rectangle, roomOf, setRoom } from "../core/shapeEdit";
import { createStore, pausable } from "../store";
import { asOpened } from "./asOpened";
import { createDesk } from "./desk";
import { fontForLetters } from "./faces";

vi.mock("./faces", () => ({ fontForLetters: vi.fn(async () => inter), forgetFont: vi.fn() }));
vi.mock("./drawn", () => ({ loadStems: vi.fn(async () => null), drawnValues: (s: { settings: { axes: object } }) => s.settings.axes }));

const catalog = parseCatalog(data, drawnBreaks), font = catalog.fonts.find((f) => f.id === "inter")!;
const setUp = async (start = startEditing(font)) => {
  const store = createStore(start), desk = createDesk(store);
  desk.wake();
  await vi.waitFor(() => expect(desk.ready).toBe(true));
  return { store, desk };
};
const all = (shapes: readonly { nodes: readonly unknown[] }[]) => shapes.flatMap((s, shape) => s.nodes.map((_, node) => ({ shape, node })));

describe("the letter on the desk", () => {
  beforeEach(() => vi.stubGlobal("window", globalThis));

  it("is the font's own until a step changes it, and then a drawing of the user's", async () => {
    const { store, desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    expect(store.get().settings.drawings).toEqual({});
    const { shapes } = desk.drawn, news: string[] = [];
    desk.subscribe((n) => news.push(n));
    desk.show({ ...desk.drawn, shapes: moveNodes(shapes, [{ shape: 0, node: 0 }], 5, 0) });
    expect(store.get().settings.drawings).toEqual({});
    desk.commit();
    expect(store.get().settings.drawings.a!.shapes).toBe(desk.drawn.shapes);
    // The desk's own step does not read the letter back.
    expect(news).not.toContain("letter");
  });

  it("keeps a slider's last step when an AI is about to change the font", async () => {
    const { store, desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    desk.flush();
    expect(store.get().settings.drawings).toEqual({});
    desk.show(setRoom(desk.drawn, "left", 90));
    desk.flush();
    store.update((s) => setAxis(s, "wght", 500));
    expect(store.get().settings.drawings.a!.shapes).toBeDefined();
    expect(roomOf(desk.drawn)!.left).toBe(90);
  });

  it("follows an undo", async () => {
    const { store, desk } = await setUp(), before = store.get();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    const own = desk.drawn;
    desk.editShapes(moveNodes(own.shapes, all(own.shapes), 0, 40));
    store.update(() => before);
    expect(desk.drawn).toEqual(own);
    expect(desk.isDrawn("a")).toBe(false);
  });

  it("offers a changed foot to the other stems, and one step takes it back from all of them", async () => {
    const { store, desk } = await setUp();
    desk.open("n");
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(0));
    const letters = [..."nhmoeñ"], own = store.get();
    expect(desk.spreads(letters)).toEqual([]);
    const { nodes } = desk.drawn.shapes[0]!, node = nodes.reduce((at, p, i) => (p.y === 0 && (nodes[at]!.y !== 0 || p.x < nodes[at]!.x) ? i : at), 0);
    desk.editShapes(moveNodes(desk.drawn.shapes, [{ shape: 0, node }], -20, -30));
    const before = store.get(), offer = desk.spreads(letters);
    // The letter's own second stem ends as its first did; an accented letter follows by itself.
    expect(offer.map((o) => o.char).join("")).toBe("nhm");
    let steps = 0;
    store.subscribe(() => steps++);
    desk.spreadTo(offer.slice(1));
    expect(steps).toBe(1);
    expect(Object.keys(store.get().settings.drawings).sort().join("")).toBe("hmn");
    expect(store.get().settings.drawings.h!.shapes!.flatMap((s) => s.nodes).filter((p) => p.y === -30)).toHaveLength(2);
    expect(desk.spreads(letters).map((o) => o.char)).toEqual(["n"]);
    // A dot moved sideways looks the same after it, and is still not moved again.
    desk.open("i");
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBe(2));
    const dot = desk.drawn.shapes.findIndex((s) => s.nodes.every((p) => p.y > 500));
    desk.editShapes(moveNodes(desk.drawn.shapes, desk.drawn.shapes[dot]!.nodes.map((_, node) => ({ shape: dot, node })), 40, 0));
    const again = desk.spreads(["j"]);
    expect(again).toHaveLength(1);
    desk.spreadTo(again);
    expect(desk.spreads(["j"])).toEqual([]);
    store.update(() => before);
    store.update(() => own);
    expect(desk.spreads(letters)).toEqual([]);
  });

  it("opens the one letter an undo changed", async () => {
    const { store, desk } = await setUp(), first = store.get();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    desk.editShapes(desk.drawn.shapes.slice(0, 1));
    const later = store.get();
    desk.open("e");
    store.update(() => first);
    desk.follow(store.get(), later);
    expect(desk.char).toBe("a");
  });

  it("goes back to the letter as the font was opened with Reset, then to the font's own", async () => {
    const box = rectangle("add", { x: 100, y: 0 }, { x: 300, y: 500 }), other = rectangle("add", { x: 0, y: 0 }, { x: 50, y: 50 });
    const { store, desk } = await setUp(setDrawing(startEditing(font), "a", { d: "M100 0L100 500L300 500L300 0Z", advance: 400, shapes: [box] }));
    desk.editShapes([box, other]);
    expect(desk.changedSinceOpened).toBe(true);
    desk.reset();
    expect(store.get().settings.drawings.a!.shapes).toEqual([box]);
    expect(desk.changedSinceOpened).toBe(false);
    desk.reset();
    expect(desk.isDrawn("a")).toBe(false);
  });

  it("brings a cleared letter back with Reset", async () => {
    const box = rectangle("add", { x: 100, y: 0 }, { x: 300, y: 500 });
    const { store, desk } = await setUp(setDrawing(startEditing(font), "a", { d: "M100 0L100 500L300 500L300 0Z", advance: 400, shapes: [box] }));
    store.update((s) => setDrawing(s, "a", null));
    expect(desk.changedSinceOpened).toBe(true);
    desk.reset();
    expect(store.get().settings.drawings.a!.shapes).toEqual([box]);
  });

  it("brings the font's own letter back after it was cleared", async () => {
    const { desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    const own = desk.drawn;
    expect(desk.cleared).toBe(false);
    desk.editShapes([]);
    expect(desk.cleared).toBe(true);
    desk.reset();
    expect(desk.drawn).toEqual(own);
    expect(desk.cleared).toBe(false);
  });

  it("shows a cleared drawing empty again after a step back and forward", async () => {
    const { store, desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    const own = desk.drawn.shapes, first = store.get();
    desk.editShapes([...own, rectangle("add", { x: 100, y: 0 }, { x: 300, y: 500 })]);
    const drawn = store.get();
    desk.editShapes([]);
    const empty = store.get();
    store.update(() => drawn);
    expect(desk.drawn.shapes).toHaveLength(own.length + 1);
    store.update(() => empty);
    expect(desk.drawn.shapes).toEqual([]);
    // Back at the start, the letter is the font's own.
    store.update(() => first);
    expect(desk.drawn.shapes).toEqual(own);
  });

  it("knows where the font has no letter of its own to go back to", async () => {
    const { desk } = await setUp();
    expect(desk.hasOwn).toBe(true);
    desk.open("א");
    desk.editShapes([rectangle("add", { x: 100, y: 0 }, { x: 300, y: 500 })]);
    expect(desk.hasOwn).toBe(false);
  });

  it("brings a drawing back that Reset gave up for the font's own letter", async () => {
    const { store, desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    desk.editShapes(desk.drawn.shapes.slice(0, 1));
    const mine = store.get().settings.drawings.a;
    expect(desk.laidAside).toBeNull();
    desk.reset();
    expect(desk.isDrawn("a")).toBe(false);
    expect(desk.laidAside).toBe(mine);
    desk.reset();
    expect(store.get().settings.drawings.a).toBe(mine);
    expect(desk.laidAside).toBeNull();
  });

  it("brings a drawing back at the weight it was drawn beside", async () => {
    const { store, desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    desk.editShapes(desk.drawn.shapes.slice(0, 1));
    expect(store.get().settings.homes).toEqual({ a: 400 });
    store.update((s) => setAxis(s, "wght", 800));
    desk.reset();
    desk.reset();
    expect(store.get().settings.homes).toEqual({ a: 400 });
    // One that stays as drawn stays so.
    store.update((s) => setFollows(s, "a", false));
    desk.reset();
    desk.reset();
    expect(store.get().settings.homes).toEqual({});
  });

  it("goes back to the font's own with Reset", async () => {
    const { desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    const own = desk.drawn;
    desk.editShapes(own.shapes.slice(0, 1));
    desk.reset();
    expect(desk.drawn).toEqual(own);
  });

  it("takes its size and place from Adjust along, once", async () => {
    const box = rectangle("add", { x: 100, y: 0 }, { x: 300, y: 500 });
    const start = setTweak(setDrawing(startEditing(font), "a", { d: "M100 0L100 500L300 500L300 0Z", advance: 400, shapes: [box] }), "a", { size: 200, width: 100, up: 10, left: 5, right: 0 });
    const { store, desk } = await setUp(start);
    expect(boxOf(desk.drawn.shapes)).toEqual({ l: 205, r: 605, b: 10, t: 1010 });
    desk.editShapes(moveNodes(desk.drawn.shapes, all(desk.drawn.shapes), 1, 0));
    expect(store.get().settings.tweaks).toEqual({});
    expect(boxOf(desk.drawn.shapes)!.l).toBe(206);
  });

  it("keeps a step still under way when another letter opens", async () => {
    const { store, desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    desk.show(setRoom(desk.drawn, "left", 90));
    const drawn = desk.drawn;
    desk.open("b");
    expect(store.get().settings.drawings.a!.shapes).toBe(drawn.shapes);
    desk.open("c");
    expect(Object.keys(store.get().settings.drawings)).toEqual(["a"]);
  });

  it("starts empty in a blank alphabet, and is empty again without its last shape", async () => {
    const local = { ...font, id: "blank", local: { fileName: "Blank.ttf", sha256: BLANK_SHA256 } } as unknown as typeof font;
    const { store, desk } = await setUp(selectFont(startEditing(font), withOwn(local, {})));
    // As wide as the ready letter it is drawn over.
    const { advance } = kitLetters(KIT, {}, "a").get("a")!;
    expect(desk.drawn).toEqual({ shapes: [], advance });
    expect(desk.look("a")).toMatchObject({ advance, empty: true });
    desk.editShapes([oval("add", { x: 60, y: 0 }, { x: 460, y: 500 })]);
    expect(roomOf(desk.drawn)).toEqual({ left: 60, right: advance - 460 });
    expect(desk.look("a")).toMatchObject({ advance, empty: false });
    desk.editShapes([]);
    expect(store.get().settings.drawings).toEqual({});
    expect(desk.drawn.shapes).toEqual([]);
  });

  it("helps with the next letter of a blank alphabet: one to draw over, ones to start from, the accents", async () => {
    const local = { ...font, id: "blank", local: { fileName: "Blank.ttf", sha256: BLANK_SHA256 } } as unknown as typeof font;
    const { store, desk } = await setUp(selectFont(startEditing(font), withOwn(local, {})));
    expect([desk.untouched, desk.nib, desk.starts.map((s) => s.char)]).toEqual([true, 90, ["a"]]);
    desk.open("n");
    expect(desk.look("ñ")?.empty).not.toBe(false);
    desk.editShapes([rectangle("add", { x: 60, y: 0 }, { x: 200, y: 500 }), rectangle("add", { x: 300, y: 0 }, { x: 440, y: 500 })]);
    expect([desk.untouched, desk.nib]).toEqual([false, 140]);
    // Drawn, a letter has nothing to start from any more; its accented ones come by themselves and are not the user's.
    expect(desk.starts).toEqual([]);
    expect(desk.look("ñ")).toMatchObject({ empty: false });
    expect(desk.isDrawn("ñ")).toBe(false);
    desk.open("h");
    expect(desk.starts.map((s) => [s.char, s.ready])).toEqual([["n", false], ["h", true]]);
    expect(desk.guide).toBeTruthy();
    desk.edit(desk.starts[0]!.drawn, { shape: null, spots: [] });
    expect(store.get().settings.drawings.h!.d).toBe(store.get().settings.drawings.n!.d);
    // An accented letter opens as it came, and is the user's once it is changed.
    desk.open("ñ");
    expect(desk.drawn.shapes.length).toBeGreaterThan(2);
    expect(store.get().settings.drawings["ñ"]).toBeUndefined();
    desk.editShapes(desk.drawn.shapes.slice(0, 2));
    expect(desk.isDrawn("ñ")).toBe(true);
    // On another font there is none of it.
    store.update((s) => selectFont(s, font));
    expect([desk.guide, desk.starts, desk.untouched]).toEqual([null, [], false]);
  });

  it("reads the accented letters again once a ready alphabet stands under a drawn one", async () => {
    const local = { ...font, id: "blank", local: { fileName: "Blank.ttf", sha256: BLANK_SHA256 } } as unknown as typeof font;
    const { store, desk } = await setUp(selectFont(startEditing(font), withOwn(local, {}))), asked = vi.mocked(fontForLetters).mock;
    desk.open("O");
    desk.editShapes([oval("add", { x: 60, y: 0 }, { x: 460, y: 500 })]);
    await vi.waitFor(() => expect(asked.lastCall![0].mixed?.drawings.O).toBeDefined(), { timeout: 10_000 });
    store.update((s) => setKit(s, KIT));
    // Its own drawings and the alphabet's: the font without them is read as well.
    await vi.waitFor(() => expect(asked.calls.some(([asked]) => asked === store.get().font)).toBe(true), { timeout: 10_000 });
  });

  it("opens letters that join side by side, as the user drew each, until they are drawn together", async () => {
    const { store, desk } = await setUp();
    const f = desk.look("f")!, i = desk.look("i")!;
    desk.open("fi");
    expect(Math.abs(desk.drawn.advance - f.advance - i.advance)).toBeLessThan(1.1);
    expect(boxOf(desk.drawn.shapes)!.r).toBeGreaterThan(f.advance);
    expect(store.get().settings.drawings).toEqual({});
    expect(desk.look("fi")!.advance).toBeCloseTo(desk.drawn.advance);
    store.update((s) => setDrawing(s, "f", { d: "M100 0L100 500L300 500L300 0Z", advance: 400 }));
    expect(Math.abs(desk.look("fi")!.advance - 400 - i.advance)).toBeLessThan(1);
    desk.open("fi");
    desk.edit({ ...desk.drawn, advance: 900 });
    expect(desk.joined).toEqual(["fi"]);
    expect(desk.look("fi")!.advance).toBe(900);
  });
});

describe("a part of the page out of sight", () => {
  it("moves another letter's part only by what was new since it last followed", async () => {
    const { store, desk } = await setUp();
    desk.open("i");
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBe(2));
    const dot = desk.drawn.shapes.findIndex((s) => boxOf([s])!.b > 500), left = (c: string) => Math.max(...store.get().settings.drawings[c]!.shapes!.filter((s) => boxOf([s])!.b > 500).map((s) => boxOf([s])!.l));
    const push = () => { desk.editShapes(moveNodes(desk.drawn.shapes, desk.drawn.shapes[dot]!.nodes.map((_, node) => ({ shape: dot, node })), 40, 0)); desk.spreadTo(desk.spreads(["j"])); };
    push();
    const first = left("j");
    push();
    expect(left("j") - first).toBe(40);
  });

  it("brings back shapes changed inside the same outline with Reset", async () => {
    const box = rectangle("add", { x: 50, y: 0 }, { x: 450, y: 500 }), inner = rectangle("add", { x: 100, y: 100 }, { x: 200, y: 200 }), one = { d: "M50 0L50 500L450 500L450 0Z", advance: 500, shapes: [box] };
    const { store, desk } = await setUp(setDrawing(startEditing(font), "a", one));
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBe(1));
    desk.editShapes([box, inner]);
    expect(desk.changedSinceOpened).toBe(true);
    desk.reset();
    expect(store.get().settings.drawings.a!.shapes).toEqual([box]);
  });

  it("offers no drawing of an earlier piece of work", async () => {
    const { store, desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    desk.editShapes(moveNodes(desk.drawn.shapes, all(desk.drawn.shapes), 0, 40));
    desk.reset();
    expect(desk.laidAside).not.toBeNull();
    store.update(() => startEditing(font));
    expect(desk.laidAside).toBeNull();
  });

  it("takes back a cut that left the font's own letter without ink", async () => {
    const { desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    const before = desk.drawn.shapes;
    desk.editShapes([...before, rectangle("cut", { x: -500, y: -500 }, { x: 2000, y: 2000 })]);
    expect(desk.cleared).toBe(true);
    desk.stepBack();
    expect([desk.drawn.shapes.length, desk.cleared]).toEqual([before.length, false]);
  });

  it("shows the font's own letter again in the list once a letter without ink is left", async () => {
    const { desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    desk.editShapes([...desk.drawn.shapes, rectangle("cut", { x: -500, y: -500 }, { x: 2000, y: 2000 })]);
    expect(desk.look("a")!.d).toBe("");
    desk.open("b");
    expect(desk.look("a")!.d.length).toBeGreaterThan(100);
  });

  it("offers another shape only of a letter that is there", async () => {
    const { desk } = await setUp();
    const offers = (c: string) => { desk.open(c); return desk.another !== null; };
    expect(["a", "漢", String.fromCodePoint(0xe000)].map(offers)).toEqual([true, false, false]);
  });

  it("stops where a font file can hold no more", async () => {
    const { desk } = await setUp();
    await vi.waitFor(() => expect(desk.drawn.shapes.length).toBeGreaterThan(1));
    const before = desk.drawn;
    desk.show({ ...before, shapes: moveNodes(before.shapes, all(before.shapes), 9000, 0) });
    desk.edit({ ...before, advance: 33000 });
    expect(desk.drawn).toBe(before);
  });

  it("takes back the last point of a shape still being drawn before any step", async () => {
    const { desk } = await setUp(), back = vi.fn();
    desk.drawing(back);
    expect(desk.cleared).toBe(true);
    desk.stepBack();
    expect(back).toHaveBeenCalledOnce();
    desk.drawing(null);
    expect(desk.cleared).toBe(false);
  });

  it("hears once of all it missed", () => {
    const store = createStore(startEditing(font)), part = pausable(store), heard: string[] = [];
    part.subscribe((now, before) => heard.push(`${before.name ?? ""}>${now.name ?? ""}`));
    const name = (n: string) => store.update((s) => ({ ...s, name: n }));
    name("a");
    part.pause(true);
    part.pause(true);
    name("b");
    name("c");
    part.pause(false);
    part.pause(true);
    part.pause(false);
    name("d");
    expect(heard).toEqual([">a", "a>c", "c>d"]);
  });
});

it("resets to the first project's letter after undoing a switch", () => {
  const drawn = (advance: number) => setDrawing(startEditing(font), "a", { d: "M0 0L100 0L100 500Z", advance });
  const first = drawn(400), store = createStore(first), opened = asOpened(store), desk = createDesk(store, opened);
  store.update(() => drawn(700));
  opened.mark();
  store.update(() => first);
  expect(desk.changedSinceOpened).toBe(false);
  store.update((s) => setDrawing(s, "a", drawn(550).settings.drawings.a!));
  desk.reset();
  expect(store.get().settings.drawings.a?.advance).toBe(400);
});

it("keeps the outline on a width edit when the saved layer ends at one point", () => {
  const drawn = setDrawing(startEditing(font), "a", { d: "M100 0L100 500L300 500L300 0Z", advance: 400 });
  const store = createStore(withShapes(drawn, "61.a100,0")), desk = createDesk(store);
  desk.open("a");
  desk.edit({ ...desk.drawn, advance: 450 });
  expect(store.get().settings.drawings.a?.advance).toBe(450);
});

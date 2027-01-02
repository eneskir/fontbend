import { expect, test } from "vitest";
import data from "../catalog.json";
import { BLANK_SHA256, blankFont } from "./blank";
import { parseCatalog } from "./catalog";
import { resetAxes, resetSettings, setAxis, setDrawing, setKit, startEditing } from "./editor";
import { linkText, openLink } from "./link";
import { openedFont, readFontFile } from "./open";
import { pointAt } from "./planar";
import { drawnOutline, inkOf } from "./shapes";
import { KIT, KITS, KIT_CHARS, KIT_PARTS, KIT_RANGE, kitDrawings, kitLetters, kitText, readKit, type Kit } from "./kit";

/** The ink's box, from the outline's own points. */
const boxOf = (d: string) => {
  const n = [...d.matchAll(/-?[0-9]+/g)].map(Number), xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
  return { l: Math.min(...xs), r: Math.max(...xs), b: Math.min(...ys), t: Math.max(...ys) };
};
const chars = [...KIT_CHARS];

test("every ready alphabet, and one at each slider's end, draws every letter of the blank alphabet", () => {
  const ends = KIT_PARTS.flatMap((p): Kit[] => [{ ...KIT, [p]: KIT_RANGE[p].min }, { ...KIT, [p]: KIT_RANGE[p].max }]);
  for (const kit of [...Object.values(KITS), ...ends]) {
    const letters = kitDrawings(kit);
    expect(Object.keys(letters).sort(), kitText(kit)).toEqual([...chars].sort());
    for (const [c, { d, advance }] of Object.entries(letters)) {
      const { l, r, b, t } = boxOf(d);
      // A fraction's line reaches over the figures beside it.
      if (c !== "⁄") {
        expect(advance, `${c} ${kitText(kit)}`).toBeGreaterThan(r - l);
        expect(l, `${c} ${kitText(kit)}`).toBeGreaterThanOrEqual(0);
      }
      expect(b >= -260 && t <= 1100, `${c} ${kitText(kit)} reaches ${b} to ${t}`).toBe(true);
    }
  }
});

test("the thickest level strokes leave the lowest small letters open", () => {
  for (const round of [0, 100]) for (const small of [380, 420, 460]) {
    const kit = { ...KIT, small, bar: KIT_RANGE.bar.max, round };
    for (const c of "obdpq") {
      const inside = kitLetters(kit, {}, [c]).get(c)!.shapes.filter((s) => s.ink === "cut").flatMap((s) => s.nodes.map((p) => p.y)), ink = kitDrawings(kit)[c]!.d;
      expect(Math.max(...inside) - Math.min(...inside), `${c} ${kitText(kit)}`).toBeGreaterThanOrEqual(40);
      expect(ink.split("M").length - 1, `${c} ${kitText(kit)}`).toBe(2);
    }
  }
});

test("the numbers do what they say", () => {
  const at = (part: Partial<Kit>, c: string) => { const o = kitDrawings({ ...KIT, ...part })[c]!; return { ...boxOf(o.d), advance: o.advance }; };
  const wide = (b: { l: number; r: number }) => b.r - b.l;
  expect(wide(at({ stem: 140 }, "l"))).toBe(140);
  expect(at({ small: 560 }, "x").t).toBe(560);
  expect(at({ small: 560 }, "H").t).toBe(700);
  expect(wide(at({ width: 60 }, "n"))).toBeLessThan(wide(at({}, "n")));
  expect(wide(at({ width: 60 }, "l"))).toBe(wide(at({}, "l")));
  expect(at({ room: 150 }, "n").advance).toBeGreaterThan(at({}, "n").advance);
  // A flat top and bottom reach the lines; a round one goes over them.
  expect([at({ round: 0 }, "o").b, at({ round: 0 }, "o").t]).toEqual([0, 500]);
  expect([at({}, "o").b, at({}, "o").t]).toEqual([-11, 511]);
});

test("a curve that leaves a stem runs into it whole: no dent beside the stem, and no gap", () => {
  /** How wide the ink is at each place a level line at `y` crosses it, the letter's own points kept off the line. */
  const cuts = (d: string, y: number): number[] => {
    const xs: number[] = [];
    let x = 0, at = 0, sx = 0, sy = 0;
    const line = (x1: number, y1: number) => { if ((at < y) !== (y1 < y)) xs.push(x + ((y - at) / (y1 - at)) * (x1 - x)); [x, at] = [x1, y1]; };
    for (const [, cmd, args] of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
      const p = args!.trim().split(/ +/).map(Number);
      if (cmd === "M") [sx, sy] = [x, at] = [p[0]!, p[1]!];
      else if (cmd === "L") line(p[0]!, p[1]!);
      else if (cmd === "Z") line(sx, sy);
      else { const [x0, y0] = [x, at]; for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; line(u * u * x0 + 2 * u * t * p[0]! + t * t * p[2]!, u * u * y0 + 2 * u * t * p[1]! + t * t * p[3]!); } }
    }
    xs.sort((a, b) => a - b);
    return xs.flatMap((v, i) => (i % 2 ? [v - xs[i - 1]!] : []));
  };
  const plain = kitDrawings(KIT);
  // Halfway up, n is its two stems and nothing more; the same for u, and r is one stem.
  for (const [c, stems] of [["n", 2], ["h", 2], ["u", 2], ["m", 3], ["r", 1]] as const) expect(cuts(plain[c]!.d, 250.5).map(Math.round), c).toEqual(Array(stems).fill(90));
  // In a light, wide m no tooth stands between the two arches.
  const light = { ...KIT, stem: 38, bar: 38, width: 140, small: 400 }, m = kitDrawings(light).m!.d;
  for (let y = 200.5; y < 400; y += 5) expect(Math.min(...cuts(m, y)), `m at ${y}`).toBeGreaterThan(20);
  // A notch beside the stem leaves no tooth of ink: just under the arch there is the stem and the arch's own leg.
  for (const kit of [{ ...KITS.heavy, notch: 50 }, { ...KITS.narrow, notch: 45 }, { ...KIT, notch: 60 }]) expect(cuts(kitDrawings(kit).n!.d, kit.small + 11 - kit.bar - 3.5), kitText(kit)).toHaveLength(2);
  // With a thin second stroke or the deepest notch, d and its like are still one piece of ink around one space.
  const deepest = [KIT, ...Object.values(KITS), ...(["stem", "bar", "width", "round", "second"] as const).flatMap((k) => [{ ...KIT, [k]: KIT_RANGE[k].min }, { ...KIT, [k]: KIT_RANGE[k].max }])].map((kit) => ({ ...kit, notch: 100 }));
  for (const kit of [KITS.deco, { ...KIT, second: 20 }, { ...KIT, stem: 20 }, ...deepest]) {
    const drawn = kitDrawings(kit);
    for (const c of "abdegpq") expect(drawn[c]!.d.split("M").length - 1, `${c} ${kitText(kit)}`).toBe(2);
    for (const c of "nhmur") expect(drawn[c]!.d.split("M").length - 1, `${c} ${kitText(kit)}`).toBe(1);
  }
});

test("a letter drawn by hand is left out, and its accented letters are made from it", () => {
  const own = { c: { d: "M50 0L50 500L150 500L150 0Z", advance: 200 } }, drawn = kitDrawings(KIT, own);
  expect(drawn.c).toBeUndefined();
  expect(drawn.ç!.advance).toBe(200);
  expect(drawn.ç!.d).not.toBe(kitDrawings(KIT).ç!.d);
  expect(drawnOutline(kitLetters(KIT, own, "ç").get("ç")!)).toEqual(drawn.ç);
  expect(drawn.Ç).toEqual(kitDrawings(KIT).Ç);
});

test("an accent drawn by hand stands on every letter that wears it, over their middle and higher on a capital", () => {
  const box = (l: number, b: number, r: number, t: number) => `M${l} ${b}L${l} ${t}L${r} ${t}L${r} ${b}Z`, plain = kitDrawings(KIT);
  const drawn = kitDrawings(KIT, { "¨": { d: box(10, 640, 90, 700) + box(150, 640, 230, 700), advance: 240 }, "¸": { d: box(0, -180, 100, 5), advance: 100 } });
  const ys = (c: string) => [...drawn[c]!.d.matchAll(/-?[0-9.]+ (-?[0-9.]+)/g)].map((m) => Number(m[1]));
  expect(Math.max(...ys("ö"))).toBe(700);
  expect(drawn.ö!.advance).toBe(plain.ö!.advance);
  expect(drawn.ö!.d.startsWith(drawn.o!.d)).toBe(true);
  expect(Math.max(...ys("Ö")) - 700).toBeGreaterThan(80);
  for (const c of "şŞç") expect(Math.min(...ys(c)), c).toBe(-180);
  for (const c of "éģņoO") expect(drawn[c], c).toEqual(plain[c]);
  const own = { o: { d: box(50, 0, 250, 500), advance: 300 }, "¨": { d: box(0, 600, 100, 650), advance: 100 } };
  const marked = drawnOutline(kitLetters(KIT, own, "ö").get("ö")!);
  expect(marked).toEqual(kitDrawings(KIT, own).ö);
  expect(new Set([...marked!.d.split("Z")[1]!.matchAll(/(-?[0-9.]+) (-?[0-9.]+)/g)].map((m) => `${m[1]},${m[2]}`))).toEqual(new Set(["100,600", "100,650", "200,600", "200,650"]));
});

test("the space under an arch is highest near its middle, and the arch leaves its stem below the stem's top", () => {
  for (const kit of [KIT, { ...KIT, stem: 34, bar: 30 }, { ...KIT, stem: 118, bar: 98, width: 62 }, { ...KIT, stem: 190, bar: 140, width: 90 }, { ...KIT, stem: 110, width: 150 }]) {
    const ink = inkOf(kitLetters(kit, {}, "n").get("n")!.shapes)!, left = Math.min(...ink.flat().map((s) => s.x0)) + kit.stem, right = Math.max(...ink.flat().map((s) => s.x0)) - kit.stem;
    /** The edges the upright line at `x` crosses above the middle, from below. */
    const edges = (x: number) => ink.flat().flatMap((s) => Array.from({ length: 41 }, (_, i) => pointAt(s, i / 40))).filter((p) => Math.abs(p.x - x) < 3 && p.y > 250).map((p) => p.y).sort((a, b) => a - b);
    const free = right - left, at = Array.from({ length: 19 }, (_, i) => left + (free * (i + 1)) / 20), under = at.map((x) => edges(x)[0] ?? 0), high = Math.max(...under);
    const level = at.filter((_, i) => under[i]! > high - 1.5), middle = ((level[0]! + level.at(-1)!) / 2 - left) / free;
    expect(middle, kitText(kit)).toBeGreaterThan(0.41);
    expect(middle, kitText(kit)).toBeLessThan(0.6);
    expect(Math.max(...edges(left + 4)), kitText(kit)).toBeLessThan(kit.small);
  }
});

test("the joined outlines of Y, Q, 2, 6 and 9 have the pieces the letter has, and no slivers", () => {
  for (const kit of [KIT, { ...KIT, stem: 34, bar: 30 }, { ...KIT, stem: 118, bar: 98, width: 62 }, { ...KIT, stem: 190, bar: 140, width: 90 }, { ...KIT, stem: 110, width: 150 }]) {
    const letters = kitLetters(kit, {}, "YQ269");
    for (const [char, pieces] of [["Y", 1], ["Q", 2], ["2", 1], ["6", 2], ["9", 2]] as const) {
      const ink = inkOf(letters.get(char)!.shapes)!, name = `${char} ${kitText(kit)}`;
      expect(ink.length, name).toBe(pieces);
      for (const s of ink.flat()) { const from = pointAt(s, 0), to = pointAt(s, 1); expect(Math.hypot(to.x - from.x, to.y - from.y), `${name} at ${Math.round(from.x)},${Math.round(from.y)}`).toBeGreaterThan(3); }
    }
    expect(inkOf(letters.get("Y")!.shapes)!.flat().length, kitText(kit)).toBe(9);
  }
});

test("4's slanted stroke starts at the end of its bar", () => {
  for (const kit of [...Object.values(KITS), { ...KIT, stem: 34, bar: 30 }]) {
    const four = kitLetters(kit, {}, "4").get("4")!, ink = inkOf(four.shapes)!, edges = ink.flat(), left = Math.min(...edges.map((s) => s.x0));
    expect(ink.length, kitText(kit)).toBe(2);
    // Two corners at the left end: the bar's foot and its top, where the slanted stroke begins.
    const end = edges.filter((s) => s.x0 === left);
    expect(end.length, kitText(kit)).toBe(2);
    expect(edges.some((s) => (s.x0 === left) !== (s.x1 === left) && Math.abs(s.y1 - s.y0) > 300), kitText(kit)).toBe(true);
  }
});

test("an alphabet of square corners keeps to its lines and has no edge of a few units", () => {
  for (const [char, { shapes }] of kitLetters(KITS.square, {}, "nbdpqaesco")) {
    const edges = inkOf(shapes)!.flat(), ys = edges.flatMap((s) => [s.y0, s.y1]);
    for (const line of [0, KITS.square.small]) expect(ys.filter((y) => y !== line && Math.abs(y - line) < 4), char).toEqual([]);
    for (const s of edges) { const from = pointAt(s, 0), to = pointAt(s, 1); expect(Math.hypot(to.x - from.x, to.y - from.y), char).toBeGreaterThan(2); }
  }
});

test("a thick stroke runs into a thin one without a step in S, s and &", () => {
  for (const kit of [KITS.deco, { ...KIT, stem: 150, second: 40 }]) for (const [char, letter] of kitLetters(kit, {}, "Ss&")) {
    const edges = inkOf(letter.shapes)!.flat(), xs = edges.map((s) => s.x0), left = Math.min(...xs) + kit.stem, right = left + 0.55 * (Math.max(...xs) - left);
    // An upright edge right of the thick stroke, in the space inside, is a step.
    expect(edges.filter((s) => s.cx === null && Math.abs(s.x1 - s.x0) < 1 && s.x0 > left + 3 && s.x0 < right && Math.abs(s.y1 - s.y0) > 1).map((s) => `${char} ${Math.round(s.x0)},${Math.round(s.y0)}`)).toEqual([]);
  }
});

test("an accent is as far from a small letter as from a capital, also one drawn by hand", () => {
  const ys = (d: string) => [...d.matchAll(/-?[0-9.]+ (-?[0-9.]+)/g)].map((m) => Number(m[1]));
  const own = { "´": { d: "M10 590L10 700L90 700L90 590Z", advance: 100 } };
  for (const kit of [KIT, KITS.narrow, KITS.deco, { ...KIT, bar: 160, small: 420 }]) for (const drawn of [kitDrawings(kit), kitDrawings(kit, own)]) {
    const [small, capital] = [["z", "ź"], ["Z", "Ź"]].map(([base, worn]) => Math.min(...ys(drawn[worn!]!.d.slice(drawn[base!]!.d.length))) - Math.max(...ys(drawn[base!]!.d)));
    expect(Math.abs(small! - capital!)).toBeLessThanOrEqual(1);
  }
});

test("the numbers as text, and nothing else", () => {
  for (const kit of Object.values(KITS)) expect(readKit(kitText(kit))).toEqual(kit);
  for (const bad of ["", "90", "90,78,100,100,500,100,0", "90,78,100,100,500,100,0,100,1", "9,78,100,100,500,100,0,100", "90,78,100,100,900,100,0,100", "90,78,100,100,500,100,-1,100", "90,78,100,100,5e2,100,0,100"]) expect(readKit(bad), bad).toBeNull();
});

test("only the blank alphabet takes the numbers; a share link brings them back, and Reset leaves them", async () => {
  const fonts = parseCatalog(data).fonts, inter = startEditing(fonts[0]!);
  expect(setKit(inter, KIT)).toBe(inter);
  const read = await readFontFile(blankFont(), async (b) => b);
  if (!read.ok) throw new Error(read.problem.kind);
  const blank = openedFont(read.file, { sha256: BLANK_SHA256, fileName: "Blank.ttf", url: "blob:blank", oflTemplate: "" }), made = setKit(startEditing(blank), KITS.deco);
  expect(made.font).not.toBe(blank);
  expect(setKit(made, { ...KITS.deco })).toBe(made);
  expect(setKit(made, null).font).toBe(blank);
  const { state, opened } = openLink([blank, ...fonts], linkText(made));
  expect(state.settings.kit).toEqual(KITS.deco);
  expect(state.font).toBe(made.font);
  expect(opened).toEqual({ kind: "shared", changes: 1 });
  // On any other font they are left out, and the page says so.
  const other = openLink(fonts, `${linkText(inter)}&kit=${kitText(KIT)}`);
  expect([other.state.settings.kit, other.opened]).toEqual([null, { kind: "older", skipped: ["kit"] }]);
  const drawn = setDrawing(made, "a", { d: "M0 0L0 500L100 500L100 0Z", advance: 100 });
  expect(resetAxes(drawn).settings.drawings).toEqual({});
  expect(resetAxes(drawn).font).toBe(made.font);
  // The button leaves the letters the user drew, on this alphabet only.
  const moved = setAxis(drawn, "SOFT", 40), back = resetSettings(moved);
  expect([back.settings.axes, back.settings.drawings, back.font.id]).toEqual([{}, drawn.settings.drawings, drawn.font.id]);
  const own = setDrawing(inter, "a", { d: "M0 0L0 500L100 500L100 0Z", advance: 100 });
  expect(resetSettings(own).settings.drawings).toEqual({});
  // Weight moves the drawn letters, so the font has it once there is one.
  expect([made.font, drawn.font].map((f) => f.axes.some((a) => a.tag === "wght"))).toEqual([false, true]);
  // A Weight that was moved stays with the alphabet when the last letter drawn in it goes, and when its link is opened.
  const heavy = setAxis(drawn, "wght", 800), bare = setDrawing(heavy, "a", null), slider = (s: typeof made) => [s.settings.axes.wght, s.font.axes.some((a) => a.tag === "wght")];
  expect([bare, openLink([inter.font, made.font.mixed!.base], linkText(bare)).state].map(slider)).toEqual([[800, true], [800, true]]);
  expect(setAxis(bare, "wght", 400).settings.axes).toEqual({});
});

test("a letter drawn again leaves the rest of the alphabet as it was, and is in it at once", () => {
  const box = (w: number) => ({ d: `M0 0L0 500L${w} 500L${w} 0Z`, advance: w + 100 }), one = { o: box(300) }, two = { o: box(400) };
  const first = kitDrawings(KIT, one), second = kitDrawings(KIT, two);
  expect(second["ö"]!.advance - first["ö"]!.advance).toBe(100);
  expect(second.n).toEqual(first.n);
  expect(kitDrawings(KIT, two)).toBe(second);
  expect(kitDrawings(KIT, one)).toEqual(first);
  expect(kitDrawings(KITS.heavy, one).n).not.toEqual(first.n);
});

test("A, 2, G, J, ø and the colon keep their openings where the sliders end", () => {
  const thin: Kit = { stem: 20, bar: 20, width: 40, round: 0, small: 380, second: 20, notch: 0, room: 40 }, wide = { stem: 260, bar: 220 };
  const broken: [Kit, string][] = [[{ ...KIT, ...wide, width: 40, small: 380, round: 0, second: 20 }, "A2Gø:;"], [{ ...thin, round: 100, second: 100, stem: 20, bar: 20 }, "2"], [{ ...KIT, ...wide, small: 380 }, "ø:;"]];
  const parts = (kit: Kit, c: string) => kitDrawings(kit, {}, c)[c]!.d.match(/M/g)!.length;
  for (const [kit, all] of broken) for (const c of all) expect(parts(kit, c), `${c} ${kitText(kit)}`).toBe(parts(KIT, c));
  // The I and the J of Ĳ stand apart.
  expect(parts(broken[0]![0], "Ĳ")).toBe(2);
});

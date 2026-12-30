import { expect, it } from "vitest";
import { blankFont } from "./blank";
import { drawLetters, drawnFont, type Drawings } from "./draw";
import { kitPairs, withKitPairs } from "./evenPairs";
import { catalogFiles, shaper } from "./fixtures";
import { segments } from "./glyf";
import { kernLetters } from "./kern";
import { KIT, KITS, KIT_CHARS, kitDrawings, type Kit } from "./kit";
import { FAMILY_WEIGHTS, kitAt, kitWeight, otherPairs, weightAxis, withWeights } from "./kitWeights";
import { lettersOf } from "./letters";
import { readNames } from "./names";
import { pointAt, type Contours } from "./planar";
import { readTables, view } from "./sfnt";
import { outlineOf } from "./shapes";
import { stretchFont } from "./stretch";
import { readOutline, type Outline } from "./svg";

const make = async (kit: Kit, own: Drawings = {}) => { const { font, gids } = drawnFont(blankFont(), { ...kitDrawings(kit, own), ...own }); return withWeights(font, kit, own, gids); };

/** Where a level line enters and leaves the ink. */
function spans(ink: Contours, y: number): number[] {
  const lines = ink.flat().flatMap((s) => { const n = s.cx === null ? 1 : 8; return Array.from({ length: n }, (_, i) => [pointAt(s, i / n), pointAt(s, (i + 1) / n)] as const); });
  const xs = lines.filter(([a, b]) => a.y > y !== b.y > y).map(([a, b]) => [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y), b.y > a.y ? 1 : -1] as const).sort((a, b) => a[0] - b[0]);
  let turns = 0;
  return xs.flatMap(([x, way]) => { const was = turns !== 0; turns += way; return was !== (turns !== 0) ? [x] : []; });
}
/** How far the two edges lie from each other on average, in thousandths of an em: what one has and the other lacks, over the edge's length. */
function apart(a: Contours, b: Contours): number {
  let off = 0;
  for (let y = -240.3; y < 1000; y += 14) {
    const all = [...spans(a, y), ...spans(b, y)].sort((m, n) => m - n);
    for (let i = 0; i + 1 < all.length; i += 2) off += (all[i + 1]! - all[i]!) * 14;
  }
  return off / b.flat().reduce((n, s) => n + Math.hypot(s.x1 - s.x0, s.y1 - s.y0), 0);
}
const inkOf = (o: Outline) => segments(readOutline(o.d, 1000)!);

it.each([["one of a kind on each side", KITS.deco, 3], ["square", KITS.square, 9], ["half round with notches", { ...KIT, round: 40, second: 40, notch: 50 }, 9]])("draws each weight of the family as its own font does: %s", async (_, kit, step) => {
  const letters = lettersOf(await make(kit));
  for (const weight of FAMILY_WEIGHTS) {
    const alone = kitDrawings(kitAt(kit, weight)), off: string[] = [];
    for (const c of [...KIT_CHARS].filter((_, i) => i % step === 0)) {
      const letter = letters(c, { wght: weight })!;
      if (letter.advance !== alone[c]!.advance || apart(letter.ink, inkOf(alone[c]!)) > 0.5) off.push(`${c} ${letter.advance - alone[c]!.advance} ${apart(letter.ink, inkOf(alone[c]!)).toFixed(2)}`);
    }
    expect(off).toEqual([]);
  }
}, 60000);

it("gets heavier all the way between the weights", async () => {
  const letters = lettersOf(await make(KIT)), ink = (c: string, wght: number) => { const s = spans(letters(c, { wght })!.ink, 250.3); return s[1]! - s[0]!; };
  for (const c of "nHoI") {
    const strokes = [100, 200, 400, 500, 700, 800, 900].map((w) => ink(c, w));
    expect(strokes).toEqual([...strokes].sort((a, b) => a - b));
    expect(new Set(strokes).size).toBe(strokes.length);
  }
});

it("takes a letter drawn by hand along, with the alphabet's accent on it, and leaves the user's own symbol", async () => {
  // An n of two stems and a bar, as thick as the alphabet's own.
  const { stem } = KIT, n = { d: `M50 0L50 500L450 500L450 0L${450 - stem} 0L${450 - stem} ${500 - stem}L${50 + stem} ${500 - stem}L${50 + stem} 0Z`, advance: 500 };
  const letters = lettersOf(await make(KIT, { n, "\u{E000}": n })), thick = (c: string, wght: number) => { const s = spans(letters(c, { wght })!.ink, 200.3); return s[1]! - s[0]!; };
  expect(apart(letters("n", { wght: 400 })!.ink, inkOf(n))).toBeLessThan(0.01);
  for (const wght of FAMILY_WEIGHTS) {
    expect(Math.abs(thick("n", wght) - kitAt(KIT, wght).stem), `${wght}`).toBeLessThan(3);
    expect(Math.abs(thick("ń", wght) - thick("n", wght)), `accented ${wght}`).toBeLessThan(1.5);
    expect(apart(letters("\u{E000}", { wght })!.ink, inkOf(n))).toBeLessThan(0.01);
  }
});

it("names the axis and its weights, with the user's own as the one the font opens at", async () => {
  expect(weightAxis(KITS.heavy)).toEqual({ tag: "wght", min: 100, default: kitWeight(KITS.heavy), max: 900 });
  const tables = readTables(await make(KITS.narrow)), fvar = view(tables.get("fvar")!), names = readNames(tables.get("name")!), text = (id: number) => names.find((r) => r.id === id)?.text;
  expect([fvar.getInt32(20) / 65536, fvar.getInt32(24) / 65536, fvar.getInt32(28) / 65536, text(fvar.getUint16(34))]).toEqual([100, 700, 900, "Weight"]);
  expect(Array.from({ length: fvar.getUint16(12) }, (_, i) => [text(fvar.getUint16(36 + i * 8)), fvar.getInt32(40 + i * 8) / 65536])).toEqual([["Thin", 100], ["Regular", 400], ["Bold", 700], ["Black", 900]]);
  expect(tables.has("STAT")).toBe(true);
});

it.each([["at Regular", KIT], ["at Black", KITS.heavy], ["at Bold", KITS.narrow]])("spaces the pairs of each weight as its own font does: %s", async (_, kit) => {
  const font = withKitPairs(await make(kit), kitPairs(kit, {}), await otherPairs(kit)), widths = (row: string) => row.split(" ").map((g) => Number(/@(-?[0-9]+)/.exec(g)![1]));
  const words = ["AVATAR", "LT L4 Fz Tm", "ToyVafk", "L-F.Pa", "ÄVÁÝA", "Îi ïl fî", "“A” ‘Y’", "2026/47"];
  for (const wght of FAMILY_WEIGHTS) {
    const own = kitAt(kit, wght), alone = await shaper(withKitPairs(drawLetters(blankFont(), kitDrawings(own)), kitPairs(own, {}))), every = await shaper(font, { wght });
    for (const word of words) {
      const a = widths(every(word, "en")), b = widths(alone(word, "en"));
      expect(a.map((n, i) => (Math.abs(n - b[i]!) > 1 ? `${wght} ${word} ${i}: ${n} for ${b[i]}` : "")).filter(Boolean)).toEqual([]);
    }
  }
}, 30000);

it("takes its pairs and can still be stretched, as moving its dots needs", async () => {
  const font = withKitPairs(await make(KIT), kitPairs(KIT, {}), await otherPairs(KIT));
  expect(stretchFont(font).axes.map((a) => a.tag)).toEqual(["wght"]);
  expect(stretchFont(kernLetters(await make(KIT), { AV: -40 })).axes.map((a) => a.tag)).toEqual(["wght"]);
});

it("draws an accented letter between two weights as the letter under it", async () => {
  const inter = lettersOf(catalogFiles.find(([n]) => n.startsWith("inter."))![1]), own = Object.fromEntries([..."ag"].map((c) => { const l = inter(c, {})!; return [c, { d: outlineOf(l.ink), advance: Math.round(l.advance) }]; }));
  const letters = lettersOf(await make(KIT, own));
  for (const wght of [100, 250, 550, 800, 900]) for (const [plain, accented] of ["aá", "gğ"]) for (const y of [100.3, 180.3, 300.3]) {
    const [under, over] = [plain!, accented!].map((c) => spans(letters(c, { wght })!.ink, y));
    expect(over!.length, `${accented} ${wght} ${y}`).toBe(under!.length);
    over!.forEach((x, i) => expect(Math.abs(x - over![0]! - (under![i]! - under![0]!)), `${accented} ${wght} ${y}`).toBeLessThan(1.5));
  }
});

it("cuts nothing from a letter of the user's where the alphabet's sign lies on it", async () => {
  const inter = lettersOf(catalogFiles.find(([n]) => n.startsWith("inter."))![1])("A", {})!, letters = lettersOf(await make(KIT, { A: { d: outlineOf(inter.ink), advance: Math.round(inter.advance) } }));
  for (const wght of [400, 900]) for (const y of [3.3, 8.3, 14.3, 24.3]) {
    const [plain, signed] = [..."AĄ"].map((c) => spans(letters(c, { wght })!.ink, y));
    // Each run of the letter's ink lies inside one run of the accented letter's.
    for (let i = 0; i < plain!.length; i += 2) expect(signed!.some((x, k) => k % 2 === 0 && x <= plain![i]! + 1.5 && signed![k + 1]! >= plain![i + 1]! - 1.5), `${wght} ${y} ${plain} ${signed}`).toBe(true);
  }
});

it("keeps Bold lighter than Black where both strokes are as thick as they go", () => {
  const kit = { ...KIT, stem: 260, bar: 220, second: 20 };
  expect(kitAt(kit, 900)).toEqual(kit);
  expect(kitAt(kit, 700).stem).toBeLessThan(260);
});

/// <reference types="vite/client" />
/**
 * Writes the font files Fontbend makes from every catalog font for tools/check_made_fonts.py,
 * which runs them through OpenType Sanitizer, the checker browsers load web fonts with. It runs
 * only when that tool sets MADE_FONTS_DIR, in as many parts at once as it asks for: MADE_FONTS_PART is "0/3" to "2/3".
 */
import { beforeAll, describe, it } from "vitest";
import { fontMaker } from "./build";
import { glyphMap } from "./cmap";
import { parseCatalog } from "./catalog";
import { drawnTags, withSynthetic } from "./axis";
import { catalogFiles, only, subsetWasm } from "./fixtures";
import { loadInstancer } from "./harfbuzz";
import { readFontFile } from "./open";
import { mixLetters } from "./mix";
import { tweakLetters } from "./tweak";
import { otherPairs, weightAxis, withWeights } from "./kitWeights";
import { drawLetters, withSpaces } from "./draw";
import { evenFigures, figureOffer } from "./figures";
import { oneWidth } from "./oneWidth";
import { fillFont } from "./fill";
import { addScript } from "./addScript";
import { codingChars, codingFont, codingOffers } from "./coding";
import { livingFont, type Living } from "./living";
import { SCRIPT_IDS, scriptChars, scriptDonors, scriptOffers, type Scripts } from "./scripts";
import { SIGNS } from "./signs";
import { readTables, view, writeFont } from "./sfnt";
import { evenFont, followedIn } from "./evenPairs";
import { kernLetters } from "./kern";
import { followAccents } from "./accents";
import { blankFont } from "./blank";
import { KITS } from "./kit";
import { wholeAlphabet } from "./kitExtras";
import { kitPairs, withKitPairs } from "./evenPairs";
import { fitOutline } from "./svg";
import { letterOptions } from "./options";
import { variantKey } from "./variants";
import { toOtf } from "./otf";
import { previewFont } from "./previewFont";
import { cutTo, webParts } from "./webparts";
import data from "../catalog.json";

// Node's file functions and environment, typed here: the app's type check leaves Node's types out, and only this test writes files.
declare const process: { readonly env: Readonly<Record<string, string | undefined>> };
type Files = { mkdirSync(path: string, options: { recursive: true }): void; writeFileSync(path: string, data: Uint8Array): void };
/** A drawn letter and a drawn symbol with a hole, as a user's SVG gives them (core/draw). */
const RING = fitOutline(`<svg viewBox="0 0 10 10"><path fill-rule="evenodd" d="M5 0A5 5 0 1 1 5 10A5 5 0 1 1 5 0ZM5 3A2 2 0 1 1 5 7A2 2 0 1 1 5 3Z"/></svg>`, 700)!.outline;
const DRAWN = { b: RING, "\u{E000}": RING };
const { mkdirSync, writeFileSync } = (await import(/* @vite-ignore */ `node:${"fs"}`)) as Files;
const dir = process.env.MADE_FONTS_DIR;
const [part, parts] = (process.env.MADE_FONTS_PART ?? "0/1").split("/").map(Number) as [number, number];

// The preview font, and downloads at every axis's minimum and maximum (Serifs and Softness drawn), with the font's own axes kept variable (Serifs and Softness too),
// with every letter option made the default, with spacing and line height at their ends, with the dots of i and j moved and sized to their ends, with the maker's details,
// the same of the font as one drawing with no axes, its Weight drawn too, that drawing opened from an OTF, with letters of the next catalog font drawn in, and with each effect at its strongest. Some also as OTF.
// A test per font, so the time limit holds for one and a failure names it.
describe.skipIf(!dir)("made fonts", () => {
  const names = { family: "Test Fontbend", style: "Regular" as const };
  const fonts = parseCatalog(data).fonts;
  // This part's fonts, and the tests of no one font, which the first part runs.
  const mine = <T>(_: T, k: number) => k % parts === part, once = it.runIf(part === 0);
  let hb: Awaited<ReturnType<typeof loadInstancer>>;
  beforeAll(async () => {
    mkdirSync(dir!, { recursive: true });
    hb = await loadInstancer(subsetWasm);
  });
  const writer = (id: string) => (kind: string, bytes: Uint8Array) => {
    writeFileSync(`${dir}/${id}--${kind}.ttf`, bytes);
    if (["max", "options", "drawing-min", "mix-max", "stencil", "glitch", "living", "coding", "alphabets", "filled"].includes(kind)) writeFileSync(`${dir}/${id}--${kind}.otf`, toOtf(bytes));
  };
  it.each(fonts.map((font, k) => [font.id, font, k] as const).filter(mine))("writes the preview and downloads of %s", async (_, font, k) => {
    const file = catalogFiles.find(([f]) => f.startsWith(`${font.id}.`))![1];
    const maker = fontMaker(hb, { original: file, category: font.category, axes: font.axes });
    const own = font.axes.filter((a) => !a.synthetic);
    const write = writer(font.id);
    write("preview", previewFont(file, font.axes, font.category, []));
    write("min", maker(Object.fromEntries(font.axes.map((a) => [a.tag, a.min])), names).bytes);
    write("max", maker(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names).bytes);
    const options = letterOptions(file).map((o) => o.tag);
    if (options.length) write("options", maker({}, names, "all", { options }).bytes);
    write("spacing", maker({}, names, "all", { tracking: -100, wordSpacing: 450, leading: 80 }).bytes);
    if (own.length) write("variable-spaced", maker(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names, "all", { tracking: 300, wordSpacing: -150, leading: 300 }).bytes);
    // The font in the parts a web page loads (core/webparts), its sliders kept.
    const whole = maker(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes;
    for (const part of webParts(glyphMap(readTables(whole).get("cmap")!).keys())) write(`web-${part.id}`, cutTo(hb, whole, part.codes));
    write("dots", maker({ DOTG: 200, DOTZ: 200, DOTS: 100, wght: 900 }, names).bytes);
    write("dots-small", maker({ DOTG: -100, DOTZ: 50 }, names).bytes);
    if (own.length) write("variable-dots", maker({ ...Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), DOTG: 120, DOTZ: 140 }, names).bytes);
    write("info", maker({}, { ...names, info: { designer: "Firstname Lastname", url: "https://example.com", version: "2.5" } }).bytes);
    if (own.length) write("variable", maker(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
    // Serifs and Softness kept as sliders over their whole range, the font's own axes over their lower half.
    const drawnAxes = font.axes.filter((a) => a.synthetic === "drawn");
    if (drawnAxes.length) write("variable-drawn", maker(Object.fromEntries([...own.map((a) => [a.tag, [a.min, (a.min + a.max) / 2] as [number, number]]), ...drawnAxes.map((a) => [a.tag, [a.min, a.max] as [number, number]])]), names).bytes);
    const next = fonts[(k + 1) % fonts.length]!, donor = catalogFiles.find(([f]) => f.startsWith(`${next.id}.`))![1];
    const mixed = kernLetters(followAccents(tweakLetters(drawLetters(mixLetters(file, [{ bytes: donor, chars: "agR7" }]), DRAWN), { a: { size: 130, width: 80, up: -40, left: 20, right: 60 }, n: { size: 90, width: 120, up: 30, left: -20, right: 0 } }), new Set(["a", "g", "R", "7", "b", "n"])), { AV: -60, To: 40, "a\u{E000}": 100 }), mixMaker = fontMaker(hb, { original: mixed, category: font.category, axes: font.axes });
    write("mix-preview", previewFont(mixed, font.axes, font.category, []));
    write("mix-min", mixMaker(Object.fromEntries(font.axes.map((a) => [a.tag, a.min])), names).bytes);
    write("mix-max", mixMaker(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names).bytes);
    write("stencil", mixMaker({}, names, "all", { effect: { id: "stencil", values: [120] } }).bytes);
    write("outline", mixMaker({}, names, "all", { effect: { id: "outline", values: [80] } }).bytes);
    write("inline", maker(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names, "all", { effect: { id: "inline", values: [8] } }).bytes);
    write("shadow", mixMaker({}, names, "all", { effect: { id: "shadow", values: [150, 8] } }).bytes);
    write("glitch", maker(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names, "all", { tracking: 40, effect: { id: "glitch", values: [150, 10] } }).bytes);
    if (own.length) write("mix-variable", mixMaker(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
    // Letters the user joined in one drawing and another shape of a letter, before the font's own (core/ligatures), cut to one language, with every option on.
    write("joined", fontMaker(hb, { original: drawLetters(file, { f: RING, fi: RING, ffi: RING, "st": RING, [variantKey("a", 1)]: RING }), category: font.category, axes: font.axes })({}, names, "basic", { options }, "", "ffist").bytes);
    // The font without its pair spacing, evened out, a pair set on top that accented letters follow (core/evenPairs).
    const tables = new Map(readTables(file)); tables.delete("GPOS"); tables.delete("kern");
    const even = evenFont(writeFont(file, tables)), paired = kernLetters(even, followedIn(even, { AV: -60, To: 40 })), evenMaker = fontMaker(hb, { original: paired, category: font.category, axes: font.axes });
    write("even", evenMaker({}, names).bytes);
    if (own.length) write("even-variable", evenMaker(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
    // The font cut down to a plain keyboard's letters, the rest built back from them, its lines evened (core/fill, core/spacing).
    const filled = fontMaker(hb, { original: fillFont(only(file)), category: font.category, axes: font.axes });
    write("filled", filled({}, names, "all", { level: true }).bytes);
    if (own.length) write("filled-variable", filled(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
    // Letters that change as they repeat, by hand and from the next catalog font (core/living).
    const first = view(readTables(file).get("maxp")!).getUint16(4);
    const alive = (living: Living, other: Uint8Array | null) => fontMaker(hb, { original: livingFont(file, living, first, other), category: font.category, axes: font.axes });
    const hand = alive({ kind: "hand", amount: 100 }, null);
    write("living", hand({}, names).bytes);
    write("living-max", hand(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names, "western", { options }).bytes);
    if (own.length) write("living-variable", hand(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
    write("living-font", alive({ kind: "font", from: next.id, every: 2 }, donor)({}, names).bytes);
    // Figures of one width (core/figures).
    if (figureOffer(file) === "made") {
      const even = fontMaker(hb, { original: evenFigures(file), category: font.category, axes: font.axes });
      write("figures", even({}, names).bytes);
      write("figures-max", even(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names, "western", { options }).bytes);
      if (own.length) write("figures-variable", even(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
    }
    // Letters of one width (core/oneWidth), in the fonts that have none, the largest left out for its time.
    if (!codingOffers(file) && file.length < 1e6) {
      const one = fontMaker(hb, { original: oneWidth(file), category: font.category, axes: font.axes });
      write("one-width", one({}, names).bytes);
      write("one-width-max", one(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names, "western").bytes);
    }
    // Signs that join, and a terminal's lines and marks (core/coding).
    if (codingOffers(file)) {
      const coding = { signs: SIGNS.map((s) => s.text), zero: "slash", terminal: true } as const, coded = fontMaker(hb, { original: codingFont(file, coding), category: font.category, axes: font.axes });
      write("coding", coded({}, names).bytes);
      write("coding-max", coded(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names, "western", { options }, "", codingChars(coding)).bytes);
      write("coding-variable", coded(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
    }
    // Cyrillic and Greek for a font without them, fitted from another (core/addScript).
    const { lacks, serif } = scriptOffers(file);
    if (lacks.length) {
      const from = Object.fromEntries(lacks.map((s) => [s, scriptDonors(font, s, fonts, serif)[0]!.id])) as Scripts;
      const wider = SCRIPT_IDS.reduce((f, s) => (from[s] ? addScript(f, s, catalogFiles.find(([n]) => n.startsWith(`${from[s]}.`))![1]) : f), file), widened = fontMaker(hb, { original: wider, category: font.category, axes: font.axes });
      write("alphabets", widened({}, names).bytes);
      write("alphabets-max", widened(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names, "western", { options }, "", scriptChars(from)).bytes);
      if (own.length) write("alphabets-variable", widened(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
    }
  }, 180000);
  it.each(fonts.map((font) => [font.id, font] as const).filter(mine))("writes %s as a font of one drawing", async (_, font) => {
    const file = catalogFiles.find(([f]) => f.startsWith(`${font.id}.`))![1], own = font.axes.filter((a) => !a.synthetic), write = writer(font.id);
    // The same font as one drawing with no axes, as a font editor exports it (core/seed).
    const plain = hb.instance(file, Object.fromEntries(own.map((a) => [a.tag, a.default])), {}, null), opened = await readFontFile(plain, async (b) => b);
    if (!opened.ok) throw new Error(`${font.id} as one drawing: ${opened.problem.kind}`);
    const axes = withSynthetic([...opened.file.axes, ...(opened.file.weight ? [opened.file.weight] : [])], false), drawing = fontMaker(hb, { original: opened.file.bytes, category: null, axes });
    write("drawing-preview", previewFont(opened.file.bytes, axes, null, drawnTags(axes)));
    write("drawing", drawing({}, names).bytes);
    write("drawing-min", drawing(Object.fromEntries(axes.map((a) => [a.tag, a.min])), names).bytes);
    write("drawing-max", drawing(Object.fromEntries(axes.map((a) => [a.tag, a.max])), names, "all", { tracking: 300, leading: 300 }).bytes);
    // Weight, Serifs and Softness kept as sliders over their whole range.
    write("drawing-variable", drawing(Object.fromEntries(axes.map((a) => [a.tag, a.synthetic === "drawn" ? [a.min, a.max] as [number, number] : a.default])), names).bytes);
    // The same drawing saved as an OTF and opened again (core/cff).
    const otf = await readFontFile(toOtf(plain), async (b) => b);
    if (!otf.ok) throw new Error(`${font.id} as an OTF: ${otf.problem.kind}`);
    write("from-otf", fontMaker(hb, { original: otf.file.bytes, category: null, axes })(Object.fromEntries(axes.map((a) => [a.tag, a.max])), names).bytes);
  }, 180000);
  // The blank alphabet (core/blank) with a drawn letter, a drawn symbol and a pair spaced, and downloads at its axes' ends.
  once("writes the blank alphabet", async () => {
    const blank = await readFontFile(blankFont(), async (b) => b);
    if (!blank.ok) throw new Error(`the blank alphabet: ${blank.problem.kind}`);
    const blankAxes = withSynthetic(blank.file.axes, false), filled = kernLetters(drawLetters(blank.file.bytes, DRAWN), { bA: -40 });
    const blankMaker = fontMaker(hb, { original: filled, category: null, axes: blankAxes });
    writeFileSync(`${dir}/blank--preview.ttf`, previewFont(filled, blankAxes, null, drawnTags(blankAxes)));
    writeFileSync(`${dir}/blank--min.ttf`, blankMaker(Object.fromEntries(blankAxes.map((a) => [a.tag, a.min])), names).bytes);
    const blankMax = blankMaker(Object.fromEntries(blankAxes.map((a) => [a.tag, a.max])), names, "basic").bytes;
    writeFileSync(`${dir}/blank--max.ttf`, blankMax);
    writeFileSync(`${dir}/blank--max.otf`, toOtf(blankMax));
    // Every ready alphabet (core/kit), with its pairs (core/evenPairs), as it ships and at the axes' ends.
    for (const [id, kit] of Object.entries(KITS)) {
      const letters = wholeAlphabet(kit), alphabet = withKitPairs(withSpaces(drawLetters(blank.file.bytes, letters)), kitPairs(kit, {}, letters)), made = fontMaker(hb, { original: alphabet, category: null, axes: blankAxes });
      writeFileSync(`${dir}/blank--kit-${id}.ttf`, made({}, names).bytes);
      // The same alphabet with every weight in one file, whole, and cut to part of its range with rounded corners.
      const every = withKitPairs(withSpaces(await withWeights(drawLetters(blank.file.bytes, letters), kit)), kitPairs(kit, {}, letters), await otherPairs(kit)), sliding = fontMaker(hb, { original: every, category: null, axes: [weightAxis(kit), ...blankAxes] });
      writeFileSync(`${dir}/blank--kit-${id}-weights.ttf`, sliding({ wght: [100, 900] }, names).bytes);
      writeFileSync(`${dir}/blank--kit-${id}-weights-part.ttf`, sliding({ wght: [250, 650], SOFT: 60 }, names).bytes);
      writeFileSync(`${dir}/blank--kit-${id}-weights-one.ttf`, sliding({ wght: 550 }, names).bytes);
      writeFileSync(`${dir}/blank--kit-${id}-max.ttf`, made(Object.fromEntries(blankAxes.map((a) => [a.tag, a.max])), names).bytes);
    }
  }, 60000);
});

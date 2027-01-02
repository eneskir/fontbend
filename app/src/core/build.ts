/**
 * Turns the editor's settings into a font file, as the preview draws it (core/previewFont): Serifs
 * and Softness that moved are drawn on the shipped font's masters, the font is stretched only for
 * values past its own range, Width and Slant on axes Fontbend added (core/synth) are drawn into the
 * outlines (core/transform), and HarfBuzz pins or narrows the rest. Then the font gets its own
 * name, one style and Fontbend's signature.
 */
import { DOT_AXES, DOTP, drawnTags, HEIGHT_AXES, isBeyond, STRETCH, type Axis } from "./axis";
import { nameAxes, ownInstances } from "./axisNames";
import { balanceSettings } from "./balance";
import { drawEffect } from "./effects";
import { dotsLift, letterDots } from "./dots";
import { keepOptions } from "./options";
import { sharpen } from "./sharpen";
import { applySpacing, inColumns, ONE_WIDTH, wordShare } from "./spacing";
import type { Look } from "./settings";
import type { Category } from "./catalog";
import { TooLarge, type Instancer } from "./harfbuzz";
import { leans, pruneStat, writeNames, writeRevision, writeStyleBits, type FontInfo, type Style } from "./names";
import { drawAxes } from "./previewFont";
import type { AxisSetting } from "./settings";
import { stretchFont } from "./stretch";
import { subsetCodePoints, type Subset } from "./subsets";
import { BLANK_CHARS, openSlots } from "./blank";
import { codePoints } from "./cmap";
import { readTables, view, writeFont } from "./sfnt";
import { mergeStacked } from "./stacked";
import { slant, transformFont, type Shear } from "./transform";
import { ownWidths, tellAverage, tellCaret, tellOwnHeights } from "./tell";
import { fixTurkish } from "./turkish";

export type BuildErrorCode = "FONT_DAMAGED" | "STRETCH_FAILED" | "INSTANCE_FAILED" | "SYNTHETIC_RANGE" | "EFFECT_RANGE" | "TOO_LARGE";

export class BuildError extends Error {
  readonly code: BuildErrorCode;
  constructor(code: BuildErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** The made file, and whether Turkish text got its ligatures turned off (core/turkish). */
export type BuiltFont = { readonly bytes: Uint8Array; readonly turkishFix: boolean };

export type BuildSource = {
  /** The font file as it ships. */
  readonly original: Uint8Array;
  readonly axes: readonly Axis[];
  /** Whether Serifs fold into the strokes (core/serifs). */
  readonly category: Category | null;
  /**
   * The stretched font with its dots kept clear, as the preview made it (core/previewFont), without
   * and with each set of drawn sliders; null where no dot needs it, absent where not made yet.
   */
  readonly dotted?: Readonly<Record<string, Uint8Array | null>>;
};

/** Whether these settings reach past the font's own range, so only the stretched font can make them. */
function needsStretched(axes: readonly Axis[], settings: Readonly<Record<string, AxisSetting>>): boolean {
  return axes.some((a) => {
    if (a.synthetic) return false;
    const s = settings[a.tag];
    if (s === undefined) return false;
    return (typeof s === "number" ? [s] : s).some((v) => isBeyond(a, v));
  });
}

/** A TrueType or OpenType file whose tables all lie inside it, with the tables a font needs to be made. */
function isWholeFont(font: Uint8Array, variable: boolean): boolean {
  try {
    const version = view(font).getUint32(0);
    if (version !== 0x00010000 && version !== 0x74727565 && version !== 0x4f54544f) return false; // 1.0, "true", "OTTO"
    const t = readTables(font);
    return ["head", "name", "OS/2", "cmap", "hmtx", ...(variable ? ["fvar"] : [])].every((tag) => t.has(tag))
      && (t.has("glyf") || t.has("CFF ") || t.has("CFF2"));
  } catch {
    return false; // the table directory itself is cut off
  }
}

/**
 * The GSUB table with the fi ligatures that lose i's dot turned off for Turkish, or null when the
 * font needs no fix. A table the fix cannot rewrite (offsets past 64 KB, feature variations on the
 * ligatures, parameters of an unknown format) is left as HarfBuzz made it.
 */
function turkishFix(tables: Map<string, Uint8Array>): Uint8Array | null {
  try {
    return fixTurkish(tables).gsub;
  } catch {
    return null;
  }
}

/**
 * Width (percent) and Slant (degrees, negative leans right) as one map: the added axes' variations
 * add up to x' = a·x + b·y + c (core/synth), so both are one transform. Null when neither moves.
 */
function drawnMap(font: Uint8Array, drawn: Readonly<Record<string, number>>): Shear | null {
  const a = (drawn.wdth ?? 100) / 100, degrees = -(drawn.slnt ?? 0);
  if (a === 1 && degrees === 0) return null;
  const s = degrees === 0 ? { b: 0, c: 0 } : slant(font, degrees);
  return { a, b: s.b, c: s.c };
}

/** A step of making the font, whose failure is the settings' (a value the outlines can't take). */
function attempt<T>(step: () => T): T {
  try {
    return step();
  } catch (err) {
    if (err instanceof TooLarge) throw new BuildError("TOO_LARGE", "This font is too large to keep all these sliders. Keep one fewer.");
    throw new BuildError("INSTANCE_FAILED", `The font could not be made with these settings (${err instanceof Error ? err.message : String(err)}).`);
  }
}

/**
 * Says in OS/2 how tall the letters stand once their heights moved, as apps that match one font's size to another's
 * read there, and leaves room for the tallest, which Windows cuts off otherwise. A height kept as a slider starts at the place nearest its own.
 */
function tellHeights(os2: Uint8Array, head: Uint8Array, drawn: readonly string[], settings: Readonly<Record<string, AxisSetting>>): void {
  const v = view(os2);
  if (v.getUint16(0) >= 2) for (const [tag, at] of [["YTLC", 86], ["YTUC", 88]] as const) {
    const s = settings[tag];
    if (!drawn.includes(tag) || s === undefined) continue;
    v.setInt16(at, Math.round((v.getInt16(at) * (typeof s === "number" ? s : Math.min(s[1], Math.max(s[0], 100)))) / 100));
  }
  tellRoom(os2, head);
}

/** Leaves room for letters as tall and deep as `head` says. */
function tellRoom(os2: Uint8Array, head: Uint8Array): void {
  const v = view(os2), h = view(head);
  v.setUint16(74, Math.max(v.getUint16(74), h.getInt16(42)));
  v.setUint16(76, Math.max(v.getUint16(76), -h.getInt16(38)));
}

/** `code` is the settings in the name ("wght1100 opsz72"); `style` is what families group by; `weight`, the OpenType weight written into a font that has no Weight of its own. */
export type BuildNames = { family: string; style: Style; code?: string; menu?: string | undefined; linked?: boolean; signed?: boolean; info?: FontInfo; weight?: number };

/** Makes a font file of one source for any settings. */
/**
 * `options`: the letter options made the default (core/options); `subsetText`: the text a "text" set keeps, and `drawn`
 * the user's drawn characters every set keeps (core/subsets).
 */
export type FontMaker = (settings: Readonly<Record<string, AxisSetting>>, names: BuildNames, subset?: Subset, look?: Partial<Look>, subsetText?: string, drawn?: string) => BuiltFont;

/**
 * The maker of a source's font files. Drawing the axes Fontbend adds and stretching the font take up
 * to seconds and don't depend on the values, so each is done once and kept for the next settings.
 */
export function fontMaker(hb: Instancer, source: BuildSource): FontMaker {
  // HarfBuzz makes a font even from a cut-off file, so a damaged one is stopped here.
  if (!isWholeFont(source.original, source.axes.length > 0)) throw new BuildError("FONT_DAMAGED", "The font file arrived damaged. Reload the page and try again.");
  /** Whether its letters and its space are all as wide, asked once a space is to change. */
  let columns: boolean | null = null;
  /** The boxes of an alphabet begun empty that are still to draw. */
  let slots: ReadonlySet<number> | null = null;
  /** The font to pin, by the axes drawn on it, and the same stretched once needed. */
  const bases = new Map<string, { readonly font: Uint8Array; stretched: Uint8Array | null; dotted: Uint8Array | null | undefined; lifts?: boolean }>();
  return (settings, names, subset = "all", look = {}, subsetText = "", drawnChars = "") => {
    const options = look.options ?? [];
    if (look.effect && Object.values(settings).some(Array.isArray)) throw new BuildError("EFFECT_RANGE", "A font with an effect keeps no sliders.");
    for (const a of source.axes) {
      // Serifs, Softness and the heights are drawn as real axes (core/newaxes), so they can stay sliders; the other added axes cannot.
      if (a.synthetic && a.synthetic !== "drawn" && Array.isArray(settings[a.tag])) throw new BuildError("SYNTHETIC_RANGE", `This font has no ${a.tag} axis of its own, so ${a.tag} can only be set to one value.`);
    }
    const drawn = drawnTags(source.axes, settings), key = drawn.join();
    const kept = bases.get(key) ?? { font: attempt(() => drawAxes(source.original, drawn, source.category)), stretched: null, dotted: source.dotted?.[key] };
    bases.set(key, kept);
    // Only for values past the font's own range or to balance a Width it lacks; inside its range the
    // shipped file is used, as it keeps HVAR and MVAR exactly. Drawn axes stay at their ends.
    const stretched = () => {
      try {
        return (kept.stretched ??= stretchFont(kept.font, STRETCH, drawn).bytes);
      } catch {
        throw new BuildError("STRETCH_FAILED", "Fontbend couldn't stretch this font past its own range. Bring the values back inside it to download.");
      }
    };
    // A Width the font lacks gets its weight balanced as the preview draws it.
    const balanced = balanceSettings(source.axes, settings, stretched);
    // Letter dots are kept clear, moved and sized on the stretched font, as the preview draws them
    // (core/dots). A font whose dots never come near its letters, with its dots left as drawn, is
    // made as before: from the shipped file inside its range, which keeps HVAR and MVAR.
    const dotsFont = () => (kept.dotted === undefined ? (kept.dotted = attempt(() => letterDots(stretched(), drawn))) : kept.dotted);
    const has = (a: Axis) => source.axes.some((b) => b.tag === a.tag);
    const moved = DOT_AXES.some((a) => a !== DOTP && has(a) && settings[a.tag] !== undefined && settings[a.tag] !== a.default);
    const keepDots = has(DOTP) && (settings[DOTP.tag] ?? DOTP.default) === 1 && (kept.lifts ??= ((f) => f !== null && dotsLift(f))(dotsFont()));
    const dotted = moved || keepDots ? dotsFont() : null;
    const base = dotted ?? (needsStretched(source.axes, balanced) ? stretched() : kept.font);

    const pins: Record<string, number> = {};
    const ranges: Record<string, readonly [number, number]> = {};
    const mapped: Record<string, number> = {};
    for (const [tag, s] of Object.entries(balanced)) {
      const axis = source.axes.find((a) => a.tag === tag), synthetic = axis?.synthetic;
      // A Weight set before the alphabet changed may name a slider this font no longer has.
      if (!axis || synthetic === "switch" || synthetic === "dot") continue;
      if (synthetic === "map") mapped[tag] = s as number;
      else if (synthetic !== "drawn") {
        if (typeof s === "number") pins[tag] = s;
        else ranges[tag] = s;
      }
    }
    for (const tag of drawn) {
      const s = balanced[tag] ?? source.axes.find((a) => a.tag === tag)!.default;
      if (typeof s === "number") pins[tag] = s;
      else ranges[tag] = s;
    }
    if (dotted) for (const a of DOT_AXES) pins[a.tag] = (balanced[a.tag] as number | undefined) ?? a.default;
    const map = drawnMap(base, mapped);
    const font = map ? attempt(() => transformFont(base, map)) : base;

    // A letter not drawn yet is left out, so that a program shows it in another font and not as a box. With none drawn, the boxes are all there is.
    const open = (slots ??= openSlots(source.original)), asked = subsetCodePoints(subset, subsetText, drawnChars);
    const chars = open.size && open.size < BLANK_CHARS.length ? (asked ?? [...codePoints(readTables(source.original).get("cmap")!)]).filter((c) => !open.has(c)) : asked;
    const instance = attempt(() => hb.instance(font, pins, ranges, chars));
    const read = readTables(instance);
    // A font of one drawing (core/seed) left as drawn keeps its empty variation tables; they go.
    if (read.has("fvar") && view(read.get("fvar")!).getUint16(8) === 0) for (const tag of ["fvar", "gvar", "avar", "STAT"]) read.delete(tag);
    // A variable download keeps them: points on each other at one weight may part at another.
    let tables = drawn.length && !read.has("fvar") ? mergeStacked(read) : new Map(read);
    if (look.effect) tables = readTables(attempt(() => drawEffect(writeFont(instance, tables), look.effect!)));
    // The drawings a colour font came with (core/colour) show its letters as they were.
    const asDesigned = font === source.original && !look.effect && !Object.keys(ranges).length && Object.entries(pins).every(([tag, v]) => v === source.axes.find((a) => a.tag === tag)!.default);
    if (!asDesigned) tables.delete("SVG ");
    const need = (tag: string) => tables.get(tag) ?? (() => { throw new BuildError("INSTANCE_FAILED", `The new font file has no ${tag} table.`); })();
    tables.set("name", writeNames(need("name"), { ...names, variable: tables.has("fvar") }));
    const { os2, head } = writeStyleBits(need("OS/2"), need("head"), names.style);
    if (names.weight) view(os2).setUint16(4, names.weight);
    // The weight chosen, not the one the strokes were balanced to (core/balance).
    else if (typeof settings.wght === "number" && settings.wght !== balanced.wght) view(os2).setUint16(4, Math.min(1000, Math.max(1, Math.round(settings.wght))));
    // The font's own height axes that left their place; Fontbend's are among the drawn.
    const shifted = source.axes.filter((a) => !a.synthetic && HEIGHT_AXES.some((h) => h.tag === a.tag) && settings[a.tag] !== undefined && settings[a.tag] !== a.default).map((a) => a.tag);
    if (shifted.length || HEIGHT_AXES.some((a) => drawn.includes(a.tag))) {
      tellHeights(os2, head, drawn, balanced);
      tellOwnHeights(tables, os2, shifted.filter((tag) => pins[tag] !== undefined));
      const tops = Object.fromEntries(HEIGHT_AXES.flatMap(({ tag }) => (ranges[tag] ? [[tag, ranges[tag][1]] as const] : [])));
      // Letters may stand tallest at either end of a Weight kept as a slider.
      const ends = (ranges.wght ?? [null]).map((wght) => (wght === null ? tops : { ...tops, wght })).filter((at) => Object.keys(at).length);
      for (const at of ends) tellRoom(os2, readTables(attempt(() => hb.instance(instance, at))).get("head")!);
    }
    tables.set("OS/2", os2);
    tables.set("head", names.info?.version ? writeRevision(head, names.info.version) : head);
    const stat = tables.get("STAT") && pruneStat(tables.get("STAT")!, tables.get("fvar"));
    if (stat) tables.set("STAT", stat);
    else tables.delete("STAT");
    if (tables.has("fvar")) {
      nameAxes(tables, drawn, undefined, leans(names.style));
      tables.set("fvar", ownInstances(tables.get("fvar")!));
    }
    // A digital signature no longer matches once the font changed.
    tables.delete("DSIG");
    // Before the Turkish fix, which looks at the ligatures the options bring in too.
    const optioned = options.length && tables.get("GSUB") ? keepOptions(tables.get("GSUB")!, options) : null;
    if (optioned) tables.set("GSUB", optioned);
    // Asked of the font as it came: one cut to a few characters may lack the letters that tell. Kept as a slider, the
    // axis is in the made font, where core/spacing looks after it.
    const place = settings[ONE_WIDTH] ?? source.axes.find((a) => a.tag === ONE_WIDTH)?.default ?? 0;
    const words = !look.wordSpacing || (columns ??= inColumns(readTables(source.original))) ? 0 : look.wordSpacing * (typeof place === "number" ? wordShare(place) : 1);
    applySpacing(tables, look.tracking ?? 0, look.leading ?? null, look.level, words);
    tellAverage(tables);
    if (!tables.has("fvar")) {
      ownWidths(tables);
      if (pins.slnt) tellCaret(tables);
    }
    const turkish = turkishFix(tables);
    if (turkish) tables.set("GSUB", turkish);
    // An effect's edges are no strokes to keep whole.
    return { bytes: writeFont(instance, look.effect ? tables : sharpen(tables)), turkishFix: turkish !== null };
  };
}

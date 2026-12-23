/**
 * A family download: the font as made, then the same settings at Thin, Regular, Bold and Black,
 * each upright and leaning when italics are asked for. Every member is a font of its own whose
 * name carries its settings (core/settingsCode), so the members install side by side and apps
 * that read typographic names list them under one family (core/names).
 */
import type { Axis } from "./axis";
import type { AxisSetting } from "./settings";
import { isSloped, settingsCode } from "./settingsCode";
import type { CatalogFont } from "./catalog";
import { italicFont } from "./italic";
import { KIT_RANGE, type Kit } from "./kit";
import { withBase, withOwn } from "./mixing";

/** Thin, Regular, Bold and Black, as OpenType numbers weights. */
export const FAMILY_WEIGHTS: readonly number[] = [100, 400, 700, 900];

export type FamilyChoice = { readonly weights: boolean; readonly italics: boolean };

type Settings = Readonly<Record<string, AxisSetting>>;

/**
 * How the letters lean and stand up: the italic axis at 1 and 0, or else Slant at the user's own
 * lean (or the far end of its range) and at its default. Null when the font cannot lean.
 */
function slopes(axes: readonly Axis[], settings: Settings): { upright: Settings; lean: Settings } | null {
  const ital = axes.find((a) => a.tag === "ital");
  if (ital) return { upright: { ital: 0 }, lean: { ital: 1 } };
  const slnt = axes.find((a) => a.tag === "slnt");
  if (!slnt) return null;
  const own = settings.slnt;
  const far = Math.abs(slnt.min - slnt.default) >= Math.abs(slnt.max - slnt.default) ? slnt.min : slnt.max;
  const lean = typeof own === "number" && own !== slnt.default ? own : far;
  return lean === slnt.default ? null : { upright: { slnt: slnt.default }, lean: { slnt: lean } };
}

/** Whether a choice can add anything: Weight that is one value, a font that can lean. */
export function familyOffers(axes: readonly Axis[], settings: Settings): FamilyChoice {
  const wght = axes.find((a) => a.tag === "wght");
  return { weights: !!wght && wght.min < wght.max && typeof (settings.wght ?? wght.default) === "number", italics: slopes(axes, settings) !== null };
}

/**
 * The settings of each font the download holds, the user's own first; a member that would carry
 * the same name as an earlier one (core/settingsCode) is the same font and goes.
 */
export function familySettings(axes: readonly Axis[], settings: Settings, choice: FamilyChoice): Settings[] {
  const offers = familyOffers(axes, settings);
  const wght = axes.find((a) => a.tag === "wght");
  const weights = choice.weights && offers.weights && wght ? FAMILY_WEIGHTS.map((w) => Math.min(wght.max, Math.max(wght.min, w))) : [null];
  const slope = choice.italics ? slopes(axes, settings) : null;
  const leans = slope ? [slope.upright, slope.lean] : [{}];
  const all = [settings, ...weights.flatMap((w) => leans.map((l) => ({ ...settings, ...(w === null ? {} : { wght: w }), ...l })))];
  const seen = new Set<string>();
  return all.filter((s) => {
    const key = `${settingsCode(axes, s)}|${isSloped(axes, s)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The axes a download can keep as sliders: the font's own, and Serifs and Softness, which Fontbend draws as
 * real axes. The other added axes (a Width the font lacks, the dots) are drawn at one value.
 */
export const variableOffers = (axes: readonly Axis[]): readonly Axis[] => axes.filter((a) => (a.synthetic === undefined || a.synthetic === "drawn") && a.min < a.max);

/**
 * The settings a download is made at: each kept axis as a range, so the file keeps it as a slider. The range
 * is the one chosen in `ranges`, held inside the axis's own, or the whole axis when none is chosen or the
 * chosen one is empty.
 */
export function keptVariable(axes: readonly Axis[], settings: Readonly<Record<string, AxisSetting>>, kept: ReadonlySet<string>, ranges: Readonly<Record<string, readonly [number, number]>> = {}): Readonly<Record<string, AxisSetting>> {
  const offered = variableOffers(axes).filter((a) => kept.has(a.tag));
  const rangeOf = (a: Axis): readonly [number, number] => {
    const [lo, hi] = ranges[a.tag] ?? [a.min, a.max];
    const from = Math.max(a.min, Math.min(lo, hi)), to = Math.min(a.max, Math.max(lo, hi));
    return from < to ? [from, to] : [a.min, a.max];
  };
  return offered.length ? { ...settings, ...Object.fromEntries(offered.map((a) => [a.tag, rangeOf(a)])) } : settings;
}

/**
 * The settings with every kept slider back at one value, the user's own or the axis's default: what an OTF
 * or a UFO, which hold no sliders, is made at.
 */
export function fixedSettings(settings: Settings, own: Settings): Readonly<Record<string, number>> {
  return Object.fromEntries(Object.entries(settings).flatMap(([tag, v]): [string, number][] => {
    const one = typeof v === "number" ? v : own[tag];
    return typeof one === "number" ? [[tag, one]] : [];
  }));
}

/**
 * The font a family member other than the user's own is made from: a leaning member of a font with its own
 * italic file is drawn from that file, without the slant Fontbend would add; any other member from the font as it is.
 */
export function familyMember(font: CatalogFont, settings: Readonly<Record<string, AxisSetting>>): { font: CatalogFont; settings: Readonly<Record<string, AxisSetting>> } {
  const italic = italicFont(font);
  if (!italic || font.italicOf || !isSloped(font.axes, settings)) return { font, settings };
  const { slnt: _added, ...rest } = settings;
  return { font: withBase(font, italic), settings: rest };
}

/** The strokes of an alphabet at each weight of a family, upright and level: what a plain one has. */
const WEIGHT_STROKES: Readonly<Record<number, readonly [number, number]>> = { 100: [26, 24], 400: [90, 78], 700: [150, 122], 900: [205, 158] };

/** The weight an alphabet made from numbers (core/kit) is nearest to, by how heavy its two uprights are together. */
export function kitWeight(kit: Kit): number {
  const heavy = kit.stem * (1 + kit.second / 100) / 2, far = (w: number) => Math.abs(Math.log(heavy / WEIGHT_STROKES[w]![0]));
  return FAMILY_WEIGHTS.reduce((a, b) => (far(b) < far(a) ? b : a));
}

/**
 * The alphabet drawn at another weight: its strokes grow and shrink as a plain alphabet's do. Where the heaviest or
 * the thinnest would pass a slider's end, every step that way is made smaller, so no two weights come out the same.
 */
export function kitAt(kit: Kit, weight: number): Kit {
  const from = kitWeight(kit);
  const step = (value: number, side: 0 | 1, { min, max }: { readonly min: number; readonly max: number }) => {
    const grown = (w: number) => WEIGHT_STROKES[w]![side] / WEIGHT_STROKES[from]![side] - 1, end = grown(weight > from ? 900 : 100), last = value * (1 + end);
    const room = weight === from || (last >= min && last <= max) ? 1 : ((last > max ? max : min) / value - 1) / end;
    return Math.round(value * (1 + grown(weight) * room));
  };
  const stem = step(kit.stem, 0, KIT_RANGE.stem), bar = step(kit.bar, 1, KIT_RANGE.bar);
  // A second stroke much thinner than the first stays thick enough to be seen.
  return weight === from ? kit : { ...kit, stem, bar, second: Math.min(100, Math.max(kit.second, Math.ceil(KIT_RANGE.stem.min / stem * 100))) };
}

/** One font of a download. `weight`: the family weight an alphabet made from numbers is drawn at, when its family is asked for. */
export type Member = { readonly font: CatalogFont; readonly settings: Settings; readonly weight?: number };

/** The fonts a download holds, the user's own first. */
export function familyMembers(font: CatalogFont, settings: Settings, choice: FamilyChoice): Member[] {
  const offers = familyOffers(font.axes, settings), italics = choice.italics && offers.italics && !font.italicOf, kit = font.mixed?.kit;
  if (kit && choice.weights) {
    const own = kitWeight(kit), slopes = familySettings(font.axes, settings, { weights: false, italics });
    return [own, ...FAMILY_WEIGHTS.filter((w) => w !== own)].flatMap((weight) => slopes.map((s) => ({ font: weight === own ? font : withOwn(font, { kit: kitAt(kit, weight) }), settings: s, weight })));
  }
  return familySettings(font.axes, settings, { weights: choice.weights && offers.weights, italics }).map((s, i) => (i === 0 ? { font, settings: s } : familyMember(font, s)));
}

/** Whether the download can hold more weights: a font with a Weight slider, or an alphabet made from numbers. */
export const offersWeights = (font: CatalogFont, settings: Settings): boolean => !!font.mixed?.kit || familyOffers(font.axes, settings).weights;

/**
 * A family download: the font as made, then the same settings at Thin, Regular, Bold and Black,
 * each upright and leaning when italics are asked for. A Weight of the user's own takes the Regular's place. The members are named as one family by
 * weight and lean, its Regular, Italic, Bold and Bold Italic linked, so the B and I buttons of
 * Word and other apps use them; what else was moved is in every member's name (core/download).
 */
import type { Axis } from "./axis";
import type { AxisSetting } from "./settings";
import { isSloped, settingsCode } from "./settingsCode";
import type { CatalogFont } from "./catalog";
import type { Linked } from "./download";
import { isItalic, italicFont } from "./italic";
import { FAMILY_WEIGHTS, kitAt, kitWeight, ownAt } from "./kitWeights";
import { withBase, withOwn } from "./mixing";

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

/** The weights of a family inside the font's own range. */
const heldWeights = (wght: Axis): number[] => [...new Set(FAMILY_WEIGHTS.map((w) => Math.min(wght.max, Math.max(wght.min, w))))];

/**
 * The user's own Weight when the family has it as its Regular, so the B button finds the bold of the very font they
 * made: any weight under SemiBold that is not one of the family's already, where the font reaches Bold. Any other stays beside the family.
 */
export function ownRegular(axes: readonly Axis[], settings: Settings): number | null {
  const wght = axes.find((a) => a.tag === "wght"), own = settings.wght ?? wght?.default;
  return wght && wght.max >= 700 && typeof own === "number" && own < 600 && !heldWeights(wght).includes(own) ? own : null;
}

/** The family's weights beside the Regular's place, which the user's own may have taken. */
function familyWeights(wght: Axis, own: number | null): number[] {
  const regular = Math.min(wght.max, Math.max(wght.min, 400));
  return heldWeights(wght).map((w) => (own !== null && w === regular ? own : w));
}

/**
 * The settings of each font the download holds, the user's own first; a member that would carry
 * the same name as an earlier one (core/settingsCode) is the same font and goes.
 */
export function familySettings(axes: readonly Axis[], settings: Settings, choice: FamilyChoice): Settings[] {
  const offers = familyOffers(axes, settings);
  const wght = axes.find((a) => a.tag === "wght");
  const weights = choice.weights && offers.weights && wght ? familyWeights(wght, ownRegular(axes, settings)) : [null];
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
 * The axes a download can keep as sliders: the font's own, and Serifs, Softness and the heights, which Fontbend draws as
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

/** The range of a kept axis once `typed` is set as its start (`end` 0) or its end (1): inside the axis, and an end it passed goes to the axis's own. What can't be one leaves it as it was. */
export function typedRange(a: Axis, now: readonly [number, number], end: 0 | 1, typed: string): readonly [number, number] {
  const n = Number(typed), v = Math.max(a.min, Math.min(a.max, n));
  if (!typed.trim() || !Number.isFinite(n) || v === (end ? a.min : a.max)) return now;
  return end ? [now[0] < v ? now[0] : a.min, v] : [v, now[1] > v ? now[1] : a.max];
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

/** One font of a download. `weight`: the family weight it goes by, for an alphabet made from numbers and for a Weight of the user's own that is the family's Regular. `linked`: how it is named in a download of more than one (core/download). */
export type Member = { readonly font: CatalogFont; readonly settings: Settings; readonly weight?: number; readonly linked?: Linked };

/** The fonts a download holds, the user's own first. */
export function familyMembers(font: CatalogFont, settings: Settings, choice: FamilyChoice): Member[] {
  const all = membersOf(font, settings, choice), linked = { weights: choice.weights && offersWeights(font, settings) };
  return all.length > 1 ? all.map((m) => ({ ...m, linked })) : all;
}

function membersOf(font: CatalogFont, settings: Settings, choice: FamilyChoice): Member[] {
  const offers = familyOffers(font.axes, settings), italics = choice.italics && offers.italics && !isItalic(font), kit = font.mixed?.kit;
  if (kit && choice.weights && !font.mixed?.weights) {
    const own = kitWeight(kit), slopes = familySettings(font.axes, settings, { weights: false, italics });
    return [own, ...FAMILY_WEIGHTS.filter((w) => w !== own)].flatMap((weight) => slopes.map((s) => ({ font: weight === own ? font : withOwn(font, { kit: kitAt(kit, weight), drawings: ownAt(kit, font.mixed!.drawings, weight) }), settings: s, weight })));
  }
  const weights = choice.weights && offers.weights, own = weights ? ownRegular(font.axes, settings) : null;
  return familySettings(font.axes, settings, { weights, italics }).map((s, i) => ({
    ...(i === 0 ? { font, settings: s } : familyMember(font, s)),
    ...(own !== null && (s.wght ?? own) === own ? { weight: 400 } : {}),
  }));
}

/** The weights a family download holds beside the user's own: the four of the family, each held inside the font's own range. */
export function weightsOf(font: CatalogFont, settings: Settings): number[] {
  if (font.mixed?.kit && !font.mixed.weights) return [...FAMILY_WEIGHTS];
  const wght = font.axes.find((a) => a.tag === "wght");
  const own = ownRegular(font.axes, settings);
  return wght && familyOffers(font.axes, settings).weights ? familyWeights(wght, own).filter((w) => w !== own) : [];
}

/** Whether the download can hold more weights: a font with a Weight slider, or an alphabet made from numbers. */
export const offersWeights = (font: CatalogFont, settings: Settings): boolean => (!!font.mixed?.kit && !font.mixed.weights) || familyOffers(font.axes, settings).weights;

/** The font a download can keep sliders of: an alphabet made from numbers gets a Weight that runs through its family (core/kitWeights), any other font has its own axes. */
export const slidingFont = (font: CatalogFont): CatalogFont => (font.mixed?.kit ? withOwn(font, { weights: true }) : font);

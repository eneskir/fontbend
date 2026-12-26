/** What the user moved, in words: the line above the sample with its measured labels and break warning, and the summary on a My fonts card. */
import { TEXT } from "./colour";
import { SCRIPT_IDS } from "./scripts";
import type { CatalogFont } from "./catalog";
import { charName } from "./draw";
import { num, t, withUnit } from "../i18n";
import { breakPast, brokenLetters, DOTG, DOTS, DOTZ, type Axis } from "./axis";
import { axisValue, type EditorState } from "./editor";
import { baseFont } from "./mixing";
import { segments, type Glyph } from "./glyf";
import { axisLabel, bigSliders, cardAxis, fontAxes, formatValue, shownValue, stepFor } from "./sliders";

/**
 * Width of the glyph's first stroke from the left, a quarter of the way up its height: the
 * left stem of an H. The scan line sits a hair off whole units so it never runs through a point.
 */
export function stemWidth(glyph: Glyph): number | null {
  const tops = glyph.points.filter((p) => p.on).map((p) => p.y);
  if (tops.length === 0) return null;
  const y = Math.max(...tops) * 0.25 + 0.37;
  const crossings: { x: number; dir: number }[] = [];
  for (const contour of segments(glyph)) {
    for (const s of contour) {
      if (s.cx === null || s.cy === null) {
        if ((s.y0 <= y && y < s.y1) || (s.y1 <= y && y < s.y0)) crossings.push({ x: s.x0 + ((y - s.y0) * (s.x1 - s.x0)) / (s.y1 - s.y0), dir: Math.sign(s.y1 - s.y0) });
        continue;
      }
      // y(t) = a t² + b t + c on t in [0, 1)
      const a = s.y0 - 2 * s.cy + s.y1, b = 2 * (s.cy - s.y0), c = s.y0 - y;
      const ts = Math.abs(a) < 1e-9 ? (b === 0 ? [] : [-c / b]) : (() => {
        const disc = b * b - 4 * a * c;
        return disc < 0 ? [] : [(-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a)];
      })();
      for (const t of ts) {
        const slope = 2 * a * t + b;
        if (t < 0 || t >= 1 || slope === 0) continue;
        crossings.push({ x: (1 - t) ** 2 * s.x0 + 2 * t * (1 - t) * s.cx + t * t * s.x1, dir: Math.sign(slope) });
      }
    }
  }
  crossings.sort((p, q) => p.x - q.x);
  let winding = 0, start: number | null = null;
  for (const { x, dir } of crossings) {
    const was = winding;
    winding += dir;
    if (was === 0 && winding !== 0) start = x;
    else if (was !== 0 && winding === 0 && start !== null) return x - start;
  }
  return null;
}

/** A ruler for a setting that is not an axis, so its value shows as a slider card shows it. */
const ruler = (tag: string, min: number, max: number): Axis => ({ tag, min, default: 0, max });

/** Pairs named one by one; more are only counted. */
const PAIRS_NAMED = 6;
/** The most letters drawn by hand named one by one; more are counted. */
export const LETTERS_NAMED = 6;

/**
 * A row of what the user moved. The three below are for the history (stepChange): `key` tells the row again when its
 * words change, `made` is what the user made, which changes under the same words, `name` what it is called without them.
 */
type Moved = { readonly label: string; readonly from: string | null; readonly to: string; readonly key?: string; readonly made?: unknown; readonly name?: string };

/**
 * Every setting the user moved, named and numbered as its slider card shows it (unit, Slant's
 * sign): the big sliders first, then the dots of i and j, spacing and line height, then the
 * font's own axes in the font's order. Line height has no "from": the font's own is read from
 * its file, which the editor state does not hold.
 */
/** The font's sliders that Adjust shows first, with the scale and unit their cards have, then the dots of i and j, and those of the font's own axes. */
const cards = (font: CatalogFont) => ({
  axes: [
    ...bigSliders(font).map((b) => ({ tag: b.tag, label: axisLabel(b.tag), ...cardAxis(b), unit: b.unit })),
    { tag: DOTG.tag, label: t("adjust.dotGap"), axis: DOTG, sign: 1, unit: "" },
    { tag: DOTZ.tag, label: t("adjust.dotSize"), axis: DOTZ, sign: 1, unit: "%" },
    { tag: DOTS.tag, label: t("adjust.dotSquare"), axis: DOTS, sign: 1, unit: "%" },
  ].filter((r) => font.axes.some((a) => a.tag === r.tag)),
  own: fontAxes(font).map((a) => ({ tag: a.tag, label: axisLabel(a.tag), axis: a, sign: 1, unit: "" })),
});

/** "Weight 640": a font's values as its slider cards show them. */
export function valueList(font: CatalogFont, values: Readonly<Record<string, number>>): string[] {
  const { axes, own } = cards(font);
  return [...axes, ...own].filter((r) => values[r.tag] !== undefined).map((r) => `${r.label} ${shownValue(r.sign * values[r.tag]! + 0, r.axis, r.unit)}`);
}

/** `brief`: many letters drawn by hand are counted, where a list of what differs would name each. */
function movedAxes(state: EditorState, brief = false): Moved[] {
  const { axes, own } = cards(state.font), moved = (r: { tag: string }) => r.tag in state.settings.axes;
  const row = (r: (typeof axes)[number]) => ({
    label: r.label, from: shownValue(r.axis.default, r.axis, r.unit), to: shownValue(r.sign * axisValue(state, r.tag) + 0, r.axis, r.unit),
  });
  const { tracking, wordSpacing, leading } = state.settings;
  const by = new Map<string, string[]>();
  for (const [c, from] of Object.entries(state.settings.mix)) by.set(from, [...(by.get(from) ?? []), c]);
  const mixed = [...by].map(([from, cs]) => ({ label: t("mix.row", { chars: cs.join(" "), family: state.font.mixed?.families[from] ?? from }), from: null, to: "", key: `mix ${from}` }));
  const drawings = Object.entries(state.settings.drawings), drawn = brief && drawings.length > LETTERS_NAMED ? [{ label: t("draw.many", { n: drawings.length }), from: null, to: "" }] : drawings.map(([c, made]) => ({ label: t("draw.row", { char: charName(c) }), from: null, to: "", made, name: charName(c) }));
  const kerns = Object.entries(state.settings.kerns);
  const kerned = kerns.length > PAIRS_NAMED ? [{ label: t("kern.many", { n: kerns.length }), from: null, to: "", key: "kern", made: state.settings.kerns }]
    : kerns.map(([pair, room]) => ({ label: t("kern.row", { pair, room: num(room) }), from: null, to: "", key: `kern ${pair}`, name: pair }));
  const tweaked = Object.entries(state.settings.tweaks).map(([c, made]) => ({ label: t("tweak.row", { char: c }), from: null, to: "", made, name: c }));
  return [
    ...(state.settings.kit ? [{ label: t("kit.row"), from: null, to: "", made: state.settings.kit }] : []),
    ...mixed,
    ...drawn,
    ...tweaked,
    ...kerned,
    ...(state.settings.pairing.even && (!state.settings.kit || drawings.length) ? [{ label: t("kern.even"), from: null, to: "" }] : []),
    ...(state.settings.living ? [{ label: t("living.title"), from: null, to: state.settings.living.kind === "hand" ? `${state.settings.living.amount}%` : state.font.mixed?.families[state.settings.living.from] ?? state.settings.living.from }] : []),
    ...(state.settings.coding ? [{ label: t("coding.title"), from: null, to: "", made: state.settings.coding }] : []),
    ...SCRIPT_IDS.flatMap((s) => { const from = state.settings.scripts[s]; return from ? [{ label: t(`scripts.${s}`), from: null, to: state.font.mixed?.families[from] ?? from }] : []; }),
    ...(state.settings.fill ? [{ label: t("doctor.filled"), from: null, to: "" }] : []),
    ...(state.settings.figures ? [{ label: t("option.tnum"), from: null, to: "" }] : []),
    ...(state.settings.oneWidth ? [{ label: t("adjust.oneWidth"), from: null, to: "" }] : []),
    ...(state.settings.level ? [{ label: t("doctor.leveled"), from: null, to: "" }] : []),
    ...axes.filter(moved).map(row),
    ...(tracking !== 0 ? [{ label: t("adjust.tracking"), from: "0", to: shownValue(tracking, ruler("trk", -100, 300)) }] : []),
    ...(wordSpacing !== 0 ? [{ label: t("adjust.wordSpacing"), from: "0", to: shownValue(wordSpacing, ruler("wsp", -150, 450)) }] : []),
    ...(leading !== null ? [{ label: t("adjust.leading"), from: null, to: shownValue(leading, ruler("lh", 80, 300), "%") }] : []),
    ...own.filter(moved).map(row),
    ...(state.settings.effect ? [{ label: t(`effect.${state.settings.effect.id}`), from: null, to: [...state.settings.effect.values, ...(state.settings.effect.colours ?? []).filter((c) => c !== TEXT).map((c) => `#${c}`)].join(" / ") }] : []),
  ];
}

/** Whether the user moved anything the line above the sample names. */
export const hasChanges = (state: EditorState): boolean => movedAxes(state).length > 0;

/** "Weight 400 → 700, Width 100% → 75%, Line height 150%." */
export function changeList(state: EditorState): string {
  return movedAxes(state, true).map((r) => (r.from === null ? `${r.label} ${r.to}`.trim() : `${r.label} ${r.from} → ${r.to}`)).join(", ") + ".";
}

/** What one step of the history changed, from `before` to `now`: "Weight 400 → 700", "Font: Inter". */
export function stepChange(before: EditorState, now: EditorState): string {
  // A letter drawn, mixed in or spaced makes a font of its own out of the same one (core/mixing), which is no change of font.
  if (baseFont(now.font) !== baseFont(before.font)) return t("history.font", { family: now.font.family });
  const keyOf = (r: Moved) => r.key ?? r.label, same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const was = new Map(movedAxes(before).map((r) => [keyOf(r), r]));
  const rows = movedAxes(now), there = new Set(rows.map(keyOf));
  const changed = rows.filter((r) => { const w = was.get(keyOf(r)); return !w || w.to !== r.to || w.label !== r.label || !same(w.made, r.made); }).map((r) => {
    const w = was.get(keyOf(r)), from = w ? w.to : r.from;
    return from === null || from === "" ? `${r.label} ${r.to}`.trim() : `${r.label} ${from} → ${r.to}`;
  });
  const back = [...was].filter(([key]) => !there.has(key)).map(([, r]) => t("history.reset", { label: r.name ?? r.label }));
  const all = [...changed, ...back];
  return all.length > 0 ? all.join(", ") : t("history.other");
}

/** How many axes a My fonts card names before it counts the rest. */
const SUMMARY_AT_MOST = 2;

/** "Weight 700, Width 75%": where the moved sliders stand, for a My fonts card; "+2" counts axes past the second. */
export function settingsSummary(state: EditorState): string {
  const rows = movedAxes(state, true).map((r) => `${r.label} ${r.to}`.trim());
  return [...rows.slice(0, SUMMARY_AT_MOST), ...(rows.length > SUMMARY_AT_MOST ? [`+${rows.length - SUMMARY_AT_MOST}`] : [])].join(", ");
}

/**
 * The first axis whose value has passed its break point: the value nearest it on the slider's grid
 * that still holds, and the named letters broken where the axis is now.
 */
/** `below`: the letters break on the side under the original value, so the text says «below» the value that holds. */
export type BreakNotice = { readonly tag: string; readonly holds: number; readonly step: number; readonly below: boolean; readonly letters: readonly string[] };

export function breakNotice(state: EditorState): BreakNotice | null {
  for (const axis of state.font.axes) {
    const value = axisValue(state, axis.tag), point = breakPast(axis, value);
    if (point === null) continue;
    const step = stepFor(axis);
    // Rounded toward the original: the value named still holds and the next step breaks.
    const below = point < axis.default;
    const steps = below ? Math.ceil(point / step - 1e-9) : Math.floor(point / step + 1e-9);
    return { tag: axis.tag, holds: Math.round(steps * step * 100) / 100, step, below, letters: brokenLetters(axis, value) };
  }
  return null;
}

/** How many broken letters the notice names before it counts the rest. */
const NAMED_AT_MOST = 8;

/** "Letters break below 1: I K R i l x İ ı and 2 more."; when no named letter breaks, that they hold. */
export function breakText(notice: BreakNotice): string {
  const value = formatValue(notice.holds, notice.step), { letters } = notice;
  const [one, more, other] = notice.below
    ? (["preview.breaksBelow", "preview.breaksBelowMore", "preview.breaksBelowOther"] as const)
    : (["preview.breaksAbove", "preview.breaksAboveMore", "preview.breaksAboveOther"] as const);
  if (letters.length === 0) return t(other, { value });
  const shown = letters.slice(0, NAMED_AT_MOST).join(" ");
  return letters.length > NAMED_AT_MOST ? t(more, { value, letters: shown, n: letters.length - NAMED_AT_MOST }) : t(one, { value, letters: shown });
}

/**
 * "Line length +3%", "Strokes 1.6× thicker": the sample line's length at one size against the original's, and the stem of H
 * against the original's. A part too small to see is left out, and so are strokes not measured (null).
 */
export function measuredLabels(widthRatio: number, strokeRatio: number | null): string[] {
  const signed = (n: number) => withUnit(`${n < 0 ? "-" : "+"}${num(Math.abs(n))}`, "%");
  const percent = Math.round((widthRatio - 1) * 100);
  const line = percent === 0 ? [] : [t("summary.line", { change: signed(percent) })];
  const stroke = strokeRatio === null ? []
    : strokeRatio >= 1.05 ? [t("summary.strokesTimes", { ratio: num(Number(strokeRatio.toFixed(1)), 1) })]
    : strokeRatio <= 0.95 ? [t("summary.strokesLess", { change: withUnit(num(Math.min(99, Math.round((1 - strokeRatio) * 100))), "%") })] // a stroke still drawn is never 100% thinner
    : [];
  return [...line, ...stroke];
}

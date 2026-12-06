/** The line above the sample: what the user moved, then two measured labels for what it did to the font. */
import { num, t, withUnit } from "../i18n";
import { axisValue, type EditorState } from "./editor";
import { segments, type Glyph } from "./glyf";
import { axisLabel, bigSliders, cardAxis, fontAxes, shownValue } from "./sliders";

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

/**
 * "Weight 400 → 700, Width 100% → 75%.": every axis the user moved, named and numbered as its slider card
 * shows it (unit, Slant's sign), the big sliders first, then the font's own axes in the font's order.
 */
export function changeList(state: EditorState): string {
  const rows = [
    ...bigSliders(state.font).map((b) => ({ tag: b.tag, ...cardAxis(b), unit: b.unit })),
    ...fontAxes(state.font).map((a) => ({ tag: a.tag, axis: a, sign: 1, unit: "" })),
  ].filter((r) => r.tag in state.settings.axes);
  return rows.map((r) => `${axisLabel(r.tag)} ${shownValue(r.axis.default, r.axis, r.unit)} → ${shownValue(r.sign * axisValue(state, r.tag) + 0, r.axis, r.unit)}`).join(", ") + ".";
}

/**
 * "Line +3%", "Strokes 1.6×": the sample line's length at one size against the original's, and the stem of H
 * against the original's. A part too small to see is left out, and so are strokes not measured (null).
 */
export function measuredLabels(widthRatio: number, strokeRatio: number | null): string[] {
  const signed = (n: number) => withUnit(`${n < 0 ? "-" : "+"}${num(Math.abs(n))}`, "%");
  const percent = Math.round((widthRatio - 1) * 100);
  const line = percent === 0 ? [] : [t("summary.line", { change: signed(percent) })];
  const stroke = strokeRatio === null ? []
    : strokeRatio >= 1.05 ? [t("summary.strokesTimes", { ratio: num(Number(strokeRatio.toFixed(1)), 1) })]
    : strokeRatio <= 0.95 ? [t("summary.strokesLess", { change: signed(-Math.min(99, Math.round((1 - strokeRatio) * 100))) })] // a stroke still drawn is never 100% thinner
    : [];
  return [...line, ...stroke];
}

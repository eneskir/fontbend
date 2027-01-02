/**
 * The picture of a text set in the made font: its shapes, its colours, and the largest size the text fits its shape at.
 * Pure: `measure` stands for the canvas that draws it (ui/picture).
 */
export type Shape = {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** Room kept free at each side, in px of the picture. */
  readonly pad: { readonly x: number; readonly top: number; readonly bottom: number };
  /** Cut to the letters: no room around them and no font name. */
  readonly trim?: true;
};

const PAD = { x: 76, top: 76, bottom: 76 };
export const SHAPES = [
  { id: "square", width: 1080, height: 1080, pad: PAD },
  { id: "portrait", width: 1080, height: 1350, pad: PAD },
  // A story's own buttons and reply field lie over its top 250 px and bottom 340 px.
  { id: "story", width: 1080, height: 1920, pad: { x: 76, top: 250, bottom: 340 } },
  { id: "trim", width: 2160, height: 2160, pad: { x: 0, top: 0, bottom: 0 }, trim: true },
] as const satisfies readonly Shape[];
export type ShapeId = (typeof SHAPES)[number]["id"];

export const INKS = { dark: "#202020", light: "#F6F5F2" } as const;
export type Ink = keyof typeof INKS;

/** The grounds, each with the ink that reads on it; on the clear one (null) the user picks the ink. */
export const GROUNDS = [
  { id: "black", color: "#1B1B1A", ink: "light" },
  { id: "white", color: "#FFFFFF", ink: "dark" },
  { id: "cream", color: "#F4EFE6", ink: "dark" },
  { id: "orange", color: "#F26B3A", ink: "dark" },
  { id: "navy", color: "#1F3A8A", ink: "light" },
  { id: "clear", color: null, ink: null },
] as const satisfies readonly { id: string; color: string | null; ink: Ink | null }[];
export type GroundId = (typeof GROUNDS)[number]["id"];

/** A line's extent in em: `left` and `right` of its ink from where the line starts, `up` and `down` from its baseline. */
export type Extent = { readonly width: number; readonly left: number; readonly right: number; readonly up: number; readonly down: number };
export type Measure = (line: string) => Extent;

export type SetText = {
  readonly size: number;
  /** Each line and its baseline, from the top of the box. */
  readonly lines: readonly { readonly text: string; readonly y: number }[];
  /** The ink's box, from the left and top of the box. */
  readonly ink: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
};

const SIZE_MIN = 8;
/** The step from line to line in em; more where a mark under one line would meet one over the next. */
const STEP = 1.06, GAP = 0.05;

/** The lines the text breaks into at a width in em, or null when a word is wider than the box; `whole`: only where the user broke it, or null. */
function breakLines(text: string, width: number, measure: Measure, whole: boolean): string[] | null {
  const wide = (line: string) => { const m = measure(line); return Math.max(m.width, m.right) > width; };
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    // Several spaces side by side were typed to be seen, so a line does not break there.
    const words = paragraph.trim().split(/(?<!\s)\s(?!\s)/u).filter(Boolean).map((w) => w.replace(/\s/gu, " "));
    let line = "";
    for (const word of words) {
      if (wide(word)) return null;
      const longer = line ? `${line} ${word}` : word;
      if (line && wide(longer)) { if (whole) return null; lines.push(line); line = word; } else line = longer;
    }
    if (line) lines.push(line);
  }
  return lines;
}

function setAt(text: string, size: number, box: { width: number; height: number }, measure: Measure, leading: number | null, whole: boolean): SetText | null {
  const lines = breakLines(text, box.width / size, measure, whole);
  if (!lines || lines.length === 0) return null;
  const extents = lines.map(measure);
  // A line height the user set is the design; else the letters decide.
  const step = leading !== null ? leading / 100 : extents.reduce((s, m, i) => (i === 0 ? s : Math.max(s, extents[i - 1]!.down + m.up + GAP)), STEP);
  const first = extents[0]!.up;
  const ys = lines.map((_, i) => first + i * step);
  const bottom = Math.max(...ys.map((y, i) => y + extents[i]!.down));
  if (bottom * size > box.height) return null;
  return {
    size,
    lines: lines.map((line, i) => ({ text: line, y: ys[i]! * size })),
    ink: { left: Math.min(...extents.map((m) => m.left)) * size, right: Math.max(...extents.map((m) => m.right)) * size, top: Math.min(...ys.map((y, i) => y - extents[i]!.up)) * size, bottom: bottom * size },
  };
}

/** Lines the user broke stay whole until they would be smaller than this share of the size they have when broken further. */
const WHOLE_FROM = 0.5;

/** The text at the largest whole size it fits the box at, no word cut, in the user's own lines where there is room; null for an empty text or one that never fits. */
export function fitText(text: string, box: { width: number; height: number }, measure: Measure, leading: number | null): SetText | null {
  const known = new Map<string, Extent>();
  const once: Measure = (line) => { let m = known.get(line); if (!m) known.set(line, (m = measure(line))); return m; };
  const largest = (whole: boolean) => {
    let low = SIZE_MIN, high = Math.ceil(box.height * 3), best = setAt(text, low, box, once, leading, whole);
    if (!best) return null;
    while (high - low > 1) {
      const mid = (low + high) >> 1, at = setAt(text, mid, box, once, leading, whole);
      if (at) { best = at; low = mid; } else high = mid;
    }
    return best;
  };
  const broken = largest(false);
  // Words held together by their spaces may not fit at any size; then they are only words.
  if (!broken && /[^\S\n]{2}/u.test(text.trim())) return fitText(text.replace(/[^\S\n]+/gu, " "), box, measure, leading);
  const own = broken && text.trim().includes("\n") ? largest(true) : null;
  return own && own.size >= broken!.size * WHOLE_FROM ? own : broken;
}

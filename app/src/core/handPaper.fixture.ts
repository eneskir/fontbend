/** A printed page of the handwriting sheet, written on and photographed, for the tests. */
import { HAND_COLS, handPages, pageNumber } from "./handSheets";
import { HAND_LINES, handBox, pageSvg, SHEET, type Gray } from "./handwriting";

export type Pt = { x: number; y: number };
/** A shape written in a box, in millimetres from the box's top left: true where it has ink. */
export type Ink = (x: number, y: number) => boolean;

const { cap, x: xLine, base } = HAND_LINES;
const ring = (cx: number, cy: number, r: number, R: number): Ink => (x, y) => { const d = Math.hypot(x - cx, y - cy); return d >= r && d <= R; };
const rect = (x0: number, y0: number, x1: number, y1: number): Ink => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const disc = (cx: number, cy: number, r: number): Ink => (x, y) => Math.hypot(x - cx, y - cy) <= r;
const any = (...shapes: Ink[]): Ink => (x, y) => shapes.some((s) => s(x, y));

/** Written shapes: O a ring from the cap line to the baseline, l a stroke, i a stroke and a dot, g a bowl and a tail. */
export const WRITTEN: Record<string, Ink> = {
  O: ring(11.7, (cap + base) / 2, (base - cap) / 2 - 1.4, (base - cap) / 2),
  l: rect(11, cap, 12.4, base),
  i: any(rect(11, xLine, 12.4, base), disc(11.7, xLine - 2, 0.8)),
  g: any(ring(11.5, (xLine + base) / 2, 2.3, 3.6), rect(13.8, xLine, 15.1, base + 3)),
  ".": disc(11.7, base - 0.6, 0.6),
  x: any((x, y) => y >= xLine && y <= base && Math.abs(x - 11.7 - (y - (xLine + base) / 2) * 0.6) < 0.7, (x, y) => y >= xLine && y <= base && Math.abs(x - 11.7 + (y - (xLine + base) / 2) * 0.6) < 0.7),
};

/** The template page in millimetres: its brightness at a point, 0 black, with what was written on it. */
export const paper = (page: number, written: Record<string, Ink>, lang = "en") => printed(handPages(lang, 3)[page]!, pageNumber(lang, page), written);
/** The same of a page with a box for each of `keys`, known by `number`. */
export function printed(keys: readonly string[], number: number, written: Record<string, Ink>): (x: number, y: number) => number {
  const svg = pageSvg(keys, number, "Fontbend", "hint");
  const rects = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"( fill="#fff")?\/>/g)]
    .map((m) => ({ x: +m[1]!, y: +m[2]!, w: +m[3]!, h: +m[4]!, white: !!m[5] }));
  const outlined = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none" stroke="#000"/g)].map((m) => ({ x: +m[1]!, y: +m[2]!, w: +m[3]!, h: +m[4]! }));
  const boxes = keys.map((c, i) => ({ c, ...handBox(i) }));
  const first = handBox(0), across = handBox(1).x - first.x, down = handBox(HAND_COLS).y - first.y;
  return (x, y) => {
    // The desk, around the sheet's own margins (A4 leaves about 13 mm round the template).
    if (x < -12 || y < -12 || x > SHEET.width + 12 || y > SHEET.height + 12) return 90;
    // White shapes lie on top of black ones (the hole of the top left square).
    const hit = rects.filter((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    if (hit.length) return hit.some((r) => r.white) ? 235 : 25;
    for (const r of outlined) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h && (x < r.x + 0.3 || x > r.x + r.w - 0.3 || y < r.y + 0.3 || y > r.y + r.h - 0.3)) return 25;
    const col = Math.floor((x - first.x + 0.2) / across), row = Math.floor((y - first.y + 3.8) / down), b = col >= 0 && col < HAND_COLS && row >= 0 ? boxes[row * HAND_COLS + col] : undefined;
    if (b) {
      const u = x - b.x, v = y - b.y;
      // The label above the box, as a block of black.
      if (u >= 0 && u <= 2.2 && v >= -3.6 && v <= -1.2) return 25;
      if (u < -0.2 || v < -0.2 || u > HAND_LINES.width + 0.2 || v > HAND_LINES.height + 0.2) return 235;
      if (written[b.c]?.(u, v)) return 30;
      const frame = u < 0.15 || v < 0.15 || u > HAND_LINES.width - 0.15 || v > HAND_LINES.height - 0.15;
      if (frame || Math.abs(v - base) < 0.15) return 190;
      if (Math.abs(v - cap) < 0.1 || Math.abs(v - xLine) < 0.1) return 205;
    }
    return 235;
  };
}

/** A seeded random number in [0, 1). */
const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

/**
 * A photo of the page: `corners` are where the page's corners land, clockwise from its top left; the light
 * falls off across the image, with sensor noise. Each pixel averages four samples.
 */
export function photo(shade: (x: number, y: number) => number, width: number, height: number, corners: Pt[], seed = 1): Gray {
  const inverse = homography(corners, [{ x: 0, y: 0 }, { x: SHEET.width, y: 0 }, { x: SHEET.width, y: SHEET.height }, { x: 0, y: SHEET.height }]);
  const random = seeded(seed), data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0;
    for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const) {
      const p = apply(inverse, { x: x + dx, y: y + dy });
      sum += shade(p.x, p.y);
    }
    const light = 0.6 + 0.4 * (x / width) * (1 - 0.3 * (y / height));
    data[y * width + x] = Math.max(0, Math.min(255, (sum / 4) * light + (random() - 0.5) * 16));
  }
  return { width, height, data };
}

function homography(from: Pt[], to: Pt[]): number[] {
  const a = from.flatMap((p, i) => [[p.x, p.y, 1, 0, 0, 0, -p.x * to[i]!.x, -p.y * to[i]!.x, to[i]!.x], [0, 0, 0, p.x, p.y, 1, -p.x * to[i]!.y, -p.y * to[i]!.y, to[i]!.y]]);
  for (let c = 0; c < 8; c++) {
    const best = a.slice(c).reduce((b, row, i) => (Math.abs(row[c]!) > Math.abs(a[b]![c]!) ? i + c : b), c);
    [a[c], a[best]] = [a[best]!, a[c]!];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = a[r]![c]! / a[c]![c]!; for (let k = c; k < 9; k++) a[r]![k]! -= f * a[c]![k]!; }
  }
  return [...a.map((row, i) => row[8]! / row[i]!), 1];
}
const apply = (h: number[], p: Pt): Pt => { const w = h[6]! * p.x + h[7]! * p.y + h[8]!; return { x: (h[0]! * p.x + h[1]! * p.y + h[2]!) / w, y: (h[3]! * p.x + h[4]! * p.y + h[5]!) / w }; };

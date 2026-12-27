/**
 * Handwriting to letters: a template to print, then a photo or scan of it, written on, read back into
 * one outline per character. The template's four corner squares find and straighten the page (the hollow
 * one is its top left, so a page turned any way round reads); the boxes between the top two say which
 * page of which language it is. Each character keeps the size and the place on the line it was written at: the printed
 * baseline and cap line map to the font's. The guide lines are printed light grey, lighter than any pen,
 * and only marks darker than halfway from the paper to the corner squares count as ink.
 */
import { HAND_COLS, handPages, keysOf, OLD_COLS, OLD_PAGES, pageNumber, type HandTimes } from "./handSheets";
import { inkPath, type Contour, type Outline, type Pt } from "./svg";
import { variantOf } from "./variants";

/** The template, in millimetres: an area that fits A4 and US Letter. */
export const SHEET = { width: 184, height: 250 } as const;
const MARK = 10, HOLE = 4;
/** Where the boxes are, and the lines inside one from its top. */
type Grid = { readonly cols: number; readonly x: number; readonly y: number; readonly across: number; readonly down: number; readonly width: number; readonly height: number; readonly cap: number; readonly base: number };
const GRID: Grid = { cols: HAND_COLS, x: 1.7, y: 14.6, across: 26.2, down: 25.2, width: 23.4, height: 21, cap: 4.9, base: 16.2 };
/** Pages printed before the languages came. */
const OLD_GRID: Grid = { cols: OLD_COLS, x: 7, y: 18, across: 29, down: 27, width: 25, height: 22, cap: 5, base: 17 };
/** Cap height in millimetres, as 700 of the font's 1000. */
const tallOf = (g: Grid) => g.base - g.cap, xLine = (g: Grid) => g.base - (tallOf(g) * 500) / 700;
/** Pixels per millimetre a box is read at. */
const RES = 10;
/**
 * The code boxes. Nine bits are the page's number (core/handSheets), the lowest first, and the tenth makes the count
 * of black ones even. The old pages had the first three only, one of them black.
 */
const CODE = [81.5, 89, 96.5, 104, 119, 126.5, 134, 149, 156.5, 164].map((x) => ({ x, y: 2, size: 6 }));
const codeOf = (number: number): readonly boolean[] => {
  const bits = Array.from({ length: CODE.length - 1 }, (_, i) => ((number >> i) & 1) === 1);
  return [...bits, bits.filter(Boolean).length % 2 === 1];
};
/** What the code boxes say: a page's keys, and the grid they are in. */
function pageBy(bits: readonly boolean[]): { readonly keys: readonly string[]; readonly grid: Grid } | null {
  if (bits.filter(Boolean).length % 2) {
    const old = bits.slice(3).some(Boolean) ? undefined : OLD_PAGES[(bits[0] ? 4 : 0) + (bits[1] ? 2 : 0) + (bits[2] ? 1 : 0) - 1];
    return old ? { keys: old, grid: OLD_GRID } : null;
  }
  const keys = keysOf(bits.slice(0, -1).reduce((n, on, i) => n + (on ? 1 << i : 0), 0));
  return keys && { keys, grid: GRID };
}

/** The top left of the box of the `i`th character of a page. */
const boxAt = (g: Grid, i: number): Pt => ({ x: g.x + (i % g.cols) * g.across, y: g.y + Math.floor(i / g.cols) * g.down });
export const handBox = (i: number): Pt => boxAt(GRID, i);
export const HAND_LINES = { cap: GRID.cap, x: xLine(GRID), base: GRID.base, width: GRID.width, height: GRID.height } as const;

const MARKS: readonly Pt[] = [{ x: 0, y: 0 }, { x: SHEET.width - MARK, y: 0 }, { x: SHEET.width - MARK, y: SHEET.height - MARK }, { x: 0, y: SHEET.height - MARK }];
const markCentre = (k: number): Pt => ({ x: MARKS[k]!.x + MARK / 2, y: MARKS[k]!.y + MARK / 2 });

const xml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.codePointAt(0)};`);

/** Page `page` of a language's template as SVG, `title` and `hint` printed on it in the reader's language. */
export function templateSvg(lang: string, times: HandTimes, page: number, title: string, hint: string): string {
  const pages = handPages(lang, times);
  return pageSvg(pages[page] ?? [], pageNumber(lang, page), `${title} ${page + 1}/${pages.length}`, hint);
}

/** A page with a box for each of `keys`, known by `number`. */
export function pageSvg(keys: readonly string[], number: number, title: string, hint: string): string {
  const g = GRID, code = codeOf(number);
  const parts = [
    ...MARKS.map((m) => `<rect x="${m.x}" y="${m.y}" width="${MARK}" height="${MARK}"/>`),
    `<rect x="${(MARK - HOLE) / 2}" y="${(MARK - HOLE) / 2}" width="${HOLE}" height="${HOLE}" fill="#fff"/>`,
    ...CODE.map((b, i) => (code[i]
      ? `<rect x="${b.x}" y="${b.y}" width="${b.size}" height="${b.size}"/>`
      : `<rect x="${b.x + 0.15}" y="${b.y + 0.15}" width="${b.size - 0.3}" height="${b.size - 0.3}" fill="none" stroke="#000" stroke-width="0.3"/>`)),
    `<text x="14" y="6.5" font-size="3.2">${xml(title)}</text>`,
    `<text x="14" y="${SHEET.height - 3}" font-size="2.8">${xml(hint)}</text>`,
    ...keys.map((key, i) => {
      const b = boxAt(g, i), other = variantOf(key);
      return [
        `<text x="${b.x}" y="${b.y - 0.9}" font-size="3.2">${xml(other?.char ?? key)}${other ? `<tspan dx="1" font-size="2.4" fill="#777">${other.set + 1}</tspan>` : ""}</text>`,
        `<rect x="${b.x}" y="${b.y}" width="${g.width}" height="${g.height}" fill="none" stroke="#bbb" stroke-width="0.25"/>`,
        `<line x1="${b.x}" x2="${b.x + g.width}" y1="${b.y + g.base}" y2="${b.y + g.base}" stroke="#bbb" stroke-width="0.3"/>`,
        ...[g.cap, xLine(g)].map((y) => `<line x1="${b.x}" x2="${b.x + g.width}" y1="${b.y + y}" y2="${b.y + y}" stroke="#ccc" stroke-width="0.2" stroke-dasharray="1 1"/>`),
      ].join("");
    }),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET.width}mm" height="${SHEET.height}mm" viewBox="0 0 ${SHEET.width} ${SHEET.height}" font-family="sans-serif">${parts.join("")}</svg>`;
}

/** The longest side a photo is read at: about 13 pixels a millimetre on the template, enough for a 0.5 mm pen. */
export const MAX_SIDE = 3200;

/** An image as one brightness byte per pixel, 0 black. */
export type Gray = { readonly width: number; readonly height: number; readonly data: Uint8Array };

/** RGBA pixels (a canvas's ImageData) as brightness. */
export function grayOf(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = (rgba[4 * i]! * 299 + rgba[4 * i + 1]! * 587 + rgba[4 * i + 2]! * 114) / 1000;
  return { width, height, data };
}

export type PageRead =
  | { readonly ok: true; /** What the boxes are for: a character, or its second or third shape (core/variants). */ readonly keys: readonly string[]; readonly outlines: Readonly<Record<string, Outline>>; readonly empty: readonly string[]; readonly touching: readonly string[] }
  | { readonly ok: false; readonly problem: "notFound" | "unknownPage" | "tooDark" };

/** A projective map from template millimetres to image pixels. */
type Homography = readonly number[];

/** Reads one photographed or scanned page of the template, for a font whose cap height is `cap` thousandths of an em. */
export function readPage(img: Gray, cap = 700): PageRead {
  const found = findMarks(img);
  if (!found) return { ok: false, problem: "notFound" };
  const H = solveHomography(MARKS.map((_, k) => markCentre(k)), found);
  if (!H) return { ok: false, problem: "notFound" };
  const at = (p: Pt) => sample(img, project(H, p));
  const mean = (x: number, y: number, size: number) => {
    let sum = 0, n = 0;
    for (let i = 1; i < 5; i++) for (let j = 1; j < 5; j++) { sum += at({ x: x + (size * i) / 5, y: y + (size * j) / 5 }); n++; }
    return sum / n;
  };
  const black = mean(SHEET.width - MARK + 1, 1, MARK - 2);
  // Paper: the empty strip right of the code boxes.
  const paper = (mean(110, 1, 8) + mean(140, 1, 8)) / 2;
  if (paper - black < 40) return { ok: false, problem: "tooDark" };
  const sheet = pageBy(CODE.map((b) => mean(b.x + 1, b.y + 1, b.size - 2) < (paper + black) / 2));
  if (!sheet) return { ok: false, problem: "unknownPage" };
  const { keys, grid } = sheet, outlines: Record<string, Outline> = {}, empty: string[] = [], touching: string[] = [];
  keys.forEach((key, i) => {
    const cell = readBox(img, H, grid, boxAt(grid, i), black);
    if (!cell) { empty.push(key); return; }
    if (cell.touching) touching.push(key);
    const outline = placeOutline(cell.contours, variantOf(key)?.char ?? key, grid.base, cap / tallOf(grid));
    if (outline) outlines[key] = outline; else empty.push(key);
  });
  return { ok: true, keys, outlines, empty, touching };
}

// The page marks.

/** The centres of the four corner squares in the image, clockwise from the template's top left; null when not found. */
function findMarks(img: Gray): Pt[] | null {
  const scale = Math.max(1, Math.max(img.width, img.height) / 1200);
  const small = shrink(img, scale);
  const ink = localThreshold(small, Math.max(8, Math.round(Math.min(small.width, small.height) / 16)), 0.15);
  const minSide = Math.min(small.width, small.height) / 80;
  const squares = components(ink, small.width, small.height).filter((c) => {
    const w = c.maxX - c.minX + 1, h = c.maxY - c.minY + 1;
    const edge = c.minX === 0 || c.minY === 0 || c.maxX === small.width - 1 || c.maxY === small.height - 1;
    return !edge && w >= minSide && h >= minSide && w / h < 2 && h / w < 2 && c.area / (w * h) > 0.55;
  });
  if (squares.length < 4) return null;
  const pick = (score: (c: Blob) => number) => squares.reduce((a, b) => (score(b) > score(a) ? b : a));
  // In the image's own order: top left, top right, bottom right, bottom left.
  const corners = [pick((c) => -(c.cx + c.cy)), pick((c) => c.cx - c.cy), pick((c) => c.cx + c.cy), pick((c) => c.cy - c.cx)];
  if (new Set(corners).size !== 4) return null;
  const areas = corners.map((c) => c.area);
  if (Math.max(...areas) > 4 * Math.min(...areas)) return null;
  const hollow = corners.map((c) => isHollow(c, ink, small.width));
  if (hollow.filter(Boolean).length !== 1) return null;
  const turn = hollow.indexOf(true);
  return [0, 1, 2, 3].map((k) => {
    const c = corners[(k + turn) % 4]!;
    return { x: (c.cx + 0.5) * scale, y: (c.cy + 0.5) * scale };
  });
}

type Blob = { area: number; minX: number; maxX: number; minY: number; maxY: number; cx: number; cy: number };

/** Whether the middle of a square is paper: the template's top left square has a hole. */
function isHollow(c: Blob, ink: Uint8Array, width: number): boolean {
  const w = c.maxX - c.minX + 1, h = c.maxY - c.minY + 1;
  let paper = 0, n = 0;
  for (let y = Math.round(c.cy - h * 0.12); y <= Math.round(c.cy + h * 0.12); y++)
    for (let x = Math.round(c.cx - w * 0.12); x <= Math.round(c.cx + w * 0.12); x++) { n++; if (!ink[y * width + x]) paper++; }
  return n > 0 && paper / n > 0.5;
}

/** The image made smaller by `scale`, each pixel the mean of those it covers. */
export function shrink(img: Gray, scale: number): Gray {
  if (scale <= 1) return img;
  const width = Math.floor(img.width / scale), height = Math.floor(img.height / scale);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const x0 = Math.floor(x * scale), x1 = Math.max(x0 + 1, Math.floor((x + 1) * scale));
    const y0 = Math.floor(y * scale), y1 = Math.max(y0 + 1, Math.floor((y + 1) * scale));
    let sum = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += img.data[yy * img.width + xx]!;
    data[y * width + x] = sum / ((x1 - x0) * (y1 - y0));
  }
  return { width, height, data };
}

/** Sums of `values` over every rectangle from the origin, one row and column longer than the image. */
function integral(values: ArrayLike<number>, width: number, height: number, square = false): Float64Array {
  const out = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const v = values[y * width + x]!;
      row += square ? v * v : v;
      out[(y + 1) * (width + 1) + x + 1] = out[y * (width + 1) + x + 1]! + row;
    }
  }
  return out;
}

/** The sum over the window of radius `r` around (x, y), cut to the image, and how many pixels it holds. */
function windowSum(sums: Float64Array, width: number, height: number, x: number, y: number, r: number): [number, number] {
  const x0 = Math.max(0, x - r), x1 = Math.min(width, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(height, y + r + 1);
  const w = width + 1;
  return [sums[y1 * w + x1]! - sums[y0 * w + x1]! - sums[y1 * w + x0]! + sums[y0 * w + x0]!, (x1 - x0) * (y1 - y0)];
}

/** Ink where a pixel is darker than its neighbourhood's mean by `t` (Bradley's local mean). */
function localThreshold(img: Gray, r: number, t: number): Uint8Array {
  const sums = integral(img.data, img.width, img.height), out = new Uint8Array(img.data.length);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const [sum, n] = windowSum(sums, img.width, img.height, x, y, r);
    if (img.data[y * img.width + x]! * n < sum * (1 - t)) out[y * img.width + x] = 1;
  }
  return out;
}

/** The 8-connected groups of ink pixels, with their sizes and centres. */
function components(ink: Uint8Array, width: number, height: number): Blob[] {
  const seen = new Uint8Array(ink.length), stack: number[] = [], out: Blob[] = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue;
    const b: Blob = { area: 0, minX: width, maxX: 0, minY: height, maxY: 0, cx: 0, cy: 0 };
    seen[start] = 1; stack.push(start);
    while (stack.length) {
      const p = stack.pop()!, x = p % width, y = (p - x) / width;
      b.area++; b.cx += x; b.cy += y;
      if (x < b.minX) b.minX = x; if (x > b.maxX) b.maxX = x; if (y < b.minY) b.minY = y; if (y > b.maxY) b.maxY = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, q = ny * width + nx;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && ink[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    b.cx /= b.area; b.cy /= b.area;
    out.push(b);
  }
  return out;
}

/** The homography taking each `from` point to its `to` point, from four pairs; null when they are degenerate. */
function solveHomography(from: readonly Pt[], to: readonly Pt[]): Homography | null {
  const a: number[][] = [];
  from.forEach((p, i) => {
    const q = to[i]!;
    a.push([p.x, p.y, 1, 0, 0, 0, -p.x * q.x, -p.y * q.x, q.x]);
    a.push([0, 0, 0, p.x, p.y, 1, -p.x * q.y, -p.y * q.y, q.y]);
  });
  // Gaussian elimination with partial pivoting on the 8 × 9 system.
  for (let col = 0; col < 8; col++) {
    let best = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[best]![col]!)) best = r;
    if (Math.abs(a[best]![col]!) < 1e-9) return null;
    [a[col], a[best]] = [a[best]!, a[col]!];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = a[r]![col]! / a[col]![col]!;
      for (let k = col; k < 9; k++) a[r]![k]! -= f * a[col]![k]!;
    }
  }
  return [...a.map((row, i) => row[8]! / row[i]!), 1];
}

const project = (h: Homography, p: Pt): Pt => {
  const w = h[6]! * p.x + h[7]! * p.y + h[8]!;
  return { x: (h[0]! * p.x + h[1]! * p.y + h[2]!) / w, y: (h[3]! * p.x + h[4]! * p.y + h[5]!) / w };
};

/** The image's brightness at a point between pixel centres; paper outside the image. */
function sample(img: Gray, p: Pt): number {
  const x = p.x - 0.5, y = p.y - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const px = (xx: number, yy: number) => (xx < 0 || yy < 0 || xx >= img.width || yy >= img.height ? 255 : img.data[yy * img.width + xx]!);
  return (px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx) * (1 - fy) + (px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx) * fy;
}

// A box.

/** Room read around a box for the local threshold, and the strip inside its frame left out. */
const AROUND = 2, FRAME = 0.6;

/** The ink of one box as contours in box millimetres (y down, from the box's top left); null when empty. */
function readBox(img: Gray, H: Homography, grid: Grid, box: Pt, black: number): { contours: Pt[][]; touching: boolean } | null {
  const w = Math.round((grid.width + 2 * AROUND) * RES), h = Math.round((grid.height + 2 * AROUND) * RES);
  const gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    gray[y * w + x] = sample(img, project(H, { x: box.x - AROUND + (x + 0.5) / RES, y: box.y - AROUND + (y + 0.5) / RES }));
  // Sauvola's threshold, which follows shadows; then only marks darker than halfway to the corner squares.
  const sums = integral(gray, w, h), squares = integral(gray, w, h, true);
  const sorted = Uint8Array.from(gray).sort(), paper = sorted[Math.floor(sorted.length * 0.85)]!;
  const dark = paper - 0.45 * (paper - black);
  const inside = (x: number, y: number) => x >= (AROUND + FRAME) * RES && x < (AROUND + grid.width - FRAME) * RES && y >= (AROUND + FRAME) * RES && y < (AROUND + grid.height - FRAME) * RES;
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!inside(x, y)) continue;
    const v = gray[y * w + x]!;
    if (v >= dark) continue;
    const [s, n] = windowSum(sums, w, h, x, y, 20), [s2] = windowSum(squares, w, h, x, y, 20);
    const mean = s / n, sd = Math.sqrt(Math.max(0, s2 / n - mean * mean));
    if (v < mean * (1 + 0.22 * (sd / 128 - 1))) ink[y * w + x] = 1;
  }
  // Specks of a few pixels are paper grain or dust.
  let total = 0, touching = false;
  const seen = new Uint8Array(w * h);
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue;
    const group: number[] = [start];
    seen[start] = 1;
    for (let k = 0; k < group.length; k++) {
      const p = group[k]!, x = p % w;
      for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < ink.length && ink[q] && !seen[q] && Math.abs((q % w) - x) <= 1) { seen[q] = 1; group.push(q); }
    }
    if (group.length < 6) { for (const p of group) ink[p] = 0; continue; }
    total += group.length;
    if (group.some((p) => { const x = p % w, y = (p - x) / w; return !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1); })) touching = true;
  }
  if (total < 40) return null;
  const contours = trace(blur(ink, w, h, 0.8), w + 2, h + 2).map((c) => simplify(c, 0.5).map((p) => ({ x: (p.x - 1 + 0.5) / RES - AROUND, y: (p.y - 1 + 0.5) / RES - AROUND })));
  return { contours: contours.filter((c) => c.length >= 3), touching };
}

/** The ink as a field from 0 to 1, blurred by a Gaussian of `sigma` pixels, with a row and column of paper around it. */
function blur(ink: Uint8Array, w: number, h: number, sigma: number): { values: Float32Array } {
  const r = Math.ceil(3 * sigma), kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const total = kernel.reduce((a, b) => a + b, 0), W = w + 2, H = h + 2;
  const across = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) { const xx = x - 1 + k; if (xx >= 0 && xx < w) s += ink[y * w + xx]! * kernel[k + r]!; }
    across[(y + 1) * W + x] = s / total;
  }
  for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 1 && yy < H - 1) s += across[yy * W + x]! * kernel[k + r]!; }
    out[y * W + x] = s / total;
  }
  return { values: out };
}

/** The closed lines where the field crosses one half (marching squares), each a list of points in field pixels. */
export function trace(field: { readonly values: Float32Array }, W: number, H: number): Pt[][] {
  const v = field.values, iso = 0.5;
  const value = (x: number, y: number) => v[y * W + x]!;
  // An edge's id: horizontal edges (x, y)-(x+1, y) are even, vertical ones (x, y)-(x, y+1) odd.
  const hEdge = (x: number, y: number) => 2 * (y * W + x), vEdge = (x: number, y: number) => 2 * (y * W + x) + 1;
  const point = (id: number): Pt => {
    const cell = id >> 1, x = cell % W, y = (cell - x) / W;
    const [a, b, bx, by] = id & 1 ? [value(x, y), value(x, y + 1), x, y + 1] : [value(x, y), value(x + 1, y), x + 1, y];
    const t = (iso - a) / (b - a);
    return { x: x + (bx - x) * t, y: y + (by - y) * t };
  };
  // Each crossing edge joins the two segments of the cells on either side of it.
  const links = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    (links.get(a) ?? links.set(a, []).get(a)!).push(b);
    (links.get(b) ?? links.set(b, []).get(b)!).push(a);
  };
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const a = value(x, y) > iso, b = value(x + 1, y) > iso, c = value(x + 1, y + 1) > iso, d = value(x, y + 1) > iso;
    const T = hEdge(x, y), R = vEdge(x + 1, y), B = hEdge(x, y + 1), L = vEdge(x, y);
    const crossing = [a !== b ? T : -1, b !== c ? R : -1, c !== d ? B : -1, d !== a ? L : -1].filter((e) => e >= 0);
    if (crossing.length === 2) link(crossing[0]!, crossing[1]!);
    else if (crossing.length === 4) {
      // A saddle: the corners whose side differs from the centre's are cut off on their own.
      const centre = (value(x, y) + value(x + 1, y) + value(x + 1, y + 1) + value(x, y + 1)) / 4 > iso;
      if (a !== centre) link(L, T);
      if (b !== centre) link(T, R);
      if (c !== centre) link(R, B);
      if (d !== centre) link(B, L);
    }
  }
  const used = new Set<number>(), out: Pt[][] = [];
  for (const start of links.keys()) {
    if (used.has(start)) continue;
    const loop: Pt[] = [];
    let prev = -1, at = start;
    while (!used.has(at)) {
      used.add(at);
      loop.push(point(at));
      const next = links.get(at)!.find((n) => n !== prev && !used.has(n)) ?? -1;
      if (next < 0) break;
      prev = at; at = next;
    }
    if (loop.length >= 3) out.push(loop);
  }
  return out;
}

/** A closed line with points closer than `tolerance` to the line between their neighbours left out (Ramer-Douglas-Peucker). */
function simplify(loop: Pt[], tolerance: number): Pt[] {
  if (loop.length < 4) return loop;
  let far = 0, best = -1;
  loop.forEach((p, i) => { const d = Math.hypot(p.x - loop[0]!.x, p.y - loop[0]!.y); if (d > best) { best = d; far = i; } });
  const run = (pts: Pt[]): Pt[] => {
    if (pts.length < 3) return pts;
    const a = pts[0]!, b = pts[pts.length - 1]!, len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let worst = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i]!, d = Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
      if (d > worst) { worst = d; at = i; }
    }
    return worst <= tolerance ? [a, b] : [...run(pts.slice(0, at + 1)).slice(0, -1), ...run(pts.slice(at))];
  };
  const first = run(loop.slice(0, far + 1)), second = run([...loop.slice(far), loop[0]!]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

// Into the font.

/** Room on each side of a written character, in thousandths of an em. */
const sideOf = (c: string) => (/\p{Lu}/u.test(c) ? 50 : /\p{Ll}/u.test(c) ? 40 : /\p{N}/u.test(c) ? 45 : 60);

/** A turn sharper than this, in degrees, stays a corner; gentler ones become curves. */
const CORNER = 50;

/**
 * Contours in box millimetres as an outline: the box's baseline on the font's, its cap line at cap height,
 * the ink's left edge after the side's room. Each simplified line becomes quadratic curves through the
 * middles of its sides, its sharp turns kept as corners.
 */
function placeOutline(lines: Pt[][], c: string, base: number, unitsPerMm: number): Outline | null {
  if (!lines.length) return null;
  const all = lines.flat(), minX = Math.min(...all.map((p) => p.x)), maxX = Math.max(...all.map((p) => p.x));
  const side = sideOf(c);
  const to = (p: Pt): Pt => ({ x: Math.round((p.x - minX) * unitsPerMm + side), y: Math.round((base - p.y) * unitsPerMm) });
  const contours: Contour[] = lines.map((line) => {
    const pts = line.map(to), n = pts.length;
    const mid = (i: number): Pt => { const a = pts[i % n]!, b = pts[(i + 1) % n]!; return { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) }; };
    const sharp = pts.map((p, i) => {
      const a = pts[(i + n - 1) % n]!, b = pts[(i + 1) % n]!;
      const t1 = Math.atan2(p.y - a.y, p.x - a.x), t2 = Math.atan2(b.y - p.y, b.x - p.x);
      let turn = Math.abs(t2 - t1) * (180 / Math.PI);
      if (turn > 180) turn = 360 - turn;
      return turn > CORNER;
    });
    const segs: Contour["segs"] = [];
    for (let i = 0; i < n; i++) {
      if (sharp[i]) { segs.push({ kind: "L", to: pts[i]! }); segs.push({ kind: "L", to: mid(i) }); }
      else segs.push({ kind: "Q", c: pts[i]!, to: mid(i) });
    }
    return { start: mid(n - 1), segs };
  });
  return { d: inkPath(contours), advance: Math.round((maxX - minX) * unitsPerMm) + 2 * side };
}

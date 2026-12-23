/**
 * What a terminal draws with letters: lines and corners, blocks and shades, Braille dots, Powerline's marks for a prompt,
 * and a few arrows and signs. All are drawn here to the font's own cell, from its line's foot to its top and from edge to
 * edge, so they meet with no gap; the lines take their thickness from the font's hyphen.
 */
import { every, reach, type Dot, type Drawn, type Own, type V } from "./everywhere";

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** Lines, blocks and shades, Braille, Powerline (its first marks and the round and slanted ones added since), and signs prompts use. */
export const TERMINAL_CODES: readonly number[] = [
  ...range(0x2190, 0x2193), ...range(0x2500, 0x259f), 0x25a0, 0x25b2, 0x25b6, 0x25bc, 0x25c0, 0x25c6, 0x25cb, 0x25cf, 0x2713, 0x2717, 0x276e, 0x276f, ...range(0x2800, 0x28ff), 0xe0a0, 0xe0a2, ...range(0xe0b0, 0xe0bf),
];

/** What goes left, right, up and down from the middle of U+2500 to U+257F: 1 a light line, 2 a heavy one, 3 two; "." is drawn by hand below. */
const ARMS = ("1100 2200 0011 0022 . . . . . . . . 0101 0201 0102 0202 1001 2001 1002 2002 0110 0210 0120 0220 1010 2010 1020 2020 0111 0211 0121 0112 0122 0221 0212 0222 1011 2011 1021 1012 1022 2021 2012 2022 1101 2101 1201 2201 "
  + "1102 2102 1202 2202 1110 2110 1210 2210 1120 2120 1220 2220 1111 2111 1211 2211 1121 1112 1122 2121 1221 2112 1212 2221 2212 2122 1222 2222 . . . . 3300 0033 0301 0103 0303 3001 1003 3003 0310 0130 0330 3010 1030 3030 0311 0133 "
  + "0333 3011 1033 3033 3301 1103 3303 3310 1130 3330 3311 1133 3333 . . . . . . . 1000 0010 0100 0001 2000 0020 0200 0002 1200 0012 2100 0021").split(" ");

export type Cell = { readonly wide: V; readonly foot: V; readonly top: V; readonly thick: V };
type XY = readonly [V, V];

/** The drawing of `code` in a cell; null when it needs a sign the font lacks. `own`: the font's glyph of a character. */
export function terminalGlyph(code: number, { wide, foot, top, thick }: Cell, own: (c: string) => Own | null): Drawn | null {
  const add = (a: V, b: V, by = 1) => every((x, y) => x + y * by, a, b), zero = every(() => 0, wide), part = (v: V, by: number) => every((x) => x * by, v);
  const x = (share: number) => part(wide, share), y = (share: number) => every((f, t) => f + (t - f) * share, foot, top), cx = x(0.5), cy = y(0.5);
  const contour = (...points: readonly XY[]): Dot[] => points.map(([a, b]) => ({ x: a, y: b, on: true }));
  const rect = (l: V, r: V, b: V, t: V) => contour([l, b], [l, t], [r, t], [r, b]);
  const light = part(thick, 0.9), heavy = every((t, w) => Math.min(t * 2, w * 0.4), light, wide), double = every((t, w) => Math.min(Math.max(t * 1.1, w * 0.12), w * 0.26), light, wide);
  const across = (at: V, l: V, r: V, t: V) => rect(l, r, add(at, t, -0.5), add(at, t, 0.5)), upright = (at: V, b: V, to: V, t: V) => rect(add(at, t, -0.5), add(at, t, 0.5), b, to);
  /** Round about a middle, clockwise, or the other way for a hole: each quarter in two curves. */
  const round = (mx: V, my: V, rx: V, ry: V, hole = false): Dot[] => {
    const K = Math.tan(Math.PI / 8), dots = range(0, 7).map((i): Dot => { const a = (Math.PI / 4) * i, s = Math.hypot(1, K); return { on: false, x: add(mx, rx, Math.sin(a + Math.PI / 8) * s), y: add(my, ry, Math.cos(a + Math.PI / 8) * s) }; });
    return hole ? dots.reverse() : dots;
  };

  if (code >= 0x2500 && code < 0x2580) {
    const arms = ARMS[code - 0x2500]!;
    if (arms !== ".") return lines([...arms].map(Number) as [number, number, number, number]);
    const dashes = (n: number, t: V, down: boolean) => range(0, n - 1).map((i) => { const a = (i + 0.2) / n, b = (i + 0.8) / n; return down ? upright(cx, y(a), y(b), t) : across(cy, x(a), x(b), t); });
    if (code < 0x250c) return dashes(code < 0x2508 ? 3 : 4, code & 1 ? heavy : light, (code & 2) !== 0);
    if (code < 0x2550) return dashes(2, code & 1 ? heavy : light, (code & 2) !== 0);
    if (code < 0x2571) return [corner(code === 0x256d || code === 0x2570, code < 0x256f)];
    // The diagonals, one or both, a whole cell from corner to corner.
    const slope = every((w, f, t, k) => (k * Math.hypot(w, t - f)) / (t - f) / 2, wide, foot, top, light), rising = contour([add(zero, slope, -1), foot], [add(wide, slope, -1), top], [add(wide, slope), top], [slope, foot]), falling = contour([add(zero, slope, -1), top], [slope, top], [add(wide, slope), foot], [add(wide, slope, -1), foot]);
    return code === 0x2571 ? [rising] : code === 0x2572 ? [falling] : [rising, falling];
  }
  if (code < 0x25a0 && code >= 0x2580) {
    const n = code - 0x2580;
    if (n === 0) return [rect(zero, wide, y(0.5), top)];
    if (n <= 8) return [rect(zero, wide, foot, y(n / 8))];
    if (n < 0x10) return [rect(zero, x((0x10 - n) / 8), foot, top)];
    if (n === 0x10) return [rect(cx, wide, foot, top)];
    if (n === 0x14) return [rect(zero, wide, y(7 / 8), top)];
    if (n === 0x15) return [rect(x(7 / 8), wide, foot, top)];
    if (n < 0x14) {
      // Shades: a quarter, half and three quarters of small squares, which run on into the next cell.
      const COLUMNS = 6, ROWS = 12, filled = (c: number, r: number) => (n === 0x11 ? r % 2 === 0 && (c + r / 2) % 2 === 0 : n === 0x12 ? (c + r) % 2 === 0 : r % 2 === 1 || (c + (r >> 1)) % 2 === 0);
      return range(0, ROWS - 1).flatMap((r) => {
        const runs: [number, number][] = [];
        for (let c = 0; c < COLUMNS; c++) if (filled(c, r)) { const last = runs.at(-1); if (last && last[1] === c) last[1] = c + 1; else runs.push([c, c + 1]); }
        return runs.map(([a, b]) => rect(x(a / COLUMNS), x(b / COLUMNS), y(r / ROWS), y((r + 1) / ROWS)));
      });
    }
    // Quarters: upper left, upper right, lower left, lower right.
    const quarters = ["0010", "0001", "1000", "1011", "1001", "1110", "1101", "0100", "0110", "0111"][n - 0x16]!;
    return [...quarters].flatMap((q, i) => (q === "1" ? [rect(i % 2 ? cx : zero, i % 2 ? wide : cx, i < 2 ? cy : foot, i < 2 ? top : cy)] : []));
  }
  if (code >= 0x2800 && code < 0x2900) {
    const r = every((w, f, t) => Math.min(w * 0.14, (t - f) * 0.07), wide, foot, top), PLACES = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [0, 3], [1, 3]] as const;
    return PLACES.flatMap(([c, row], i) => ((code >> i) & 1 ? [round(x(c ? 0.75 : 0.25), y((7 - 2 * row) / 8), r, r)] : []));
  }
  if (code >= 0xe0b0 && code <= 0xe0bf) return powerline(code - 0xe0b0);
  if (code === 0xe0a0) {
    // A branch: two rings joined up the left, a third to the right that the branch bends to.
    const t = every((k, w) => Math.min(k, w * 0.11), light, wide), r = part(wide, 0.15), inner = add(r, t, -1), l = x(0.27), right = x(0.75), low = y(0.15), high = y(0.85), side = y(0.7);
    const ring = (mx: V, my: V) => [round(mx, my, r, r), round(mx, my, inner, inner, true)];
    return [...ring(l, low), ...ring(l, high), ...ring(right, side), line(t, [l, add(low, inner)], [l, add(high, inner, -1)]), line(t, [right, add(side, inner, -1)], [right, add(cy, wide, -0.1)], [l, add(cy, wide, -0.42)])];
  }
  if (code === 0xe0a2) {
    const l = x(0.16), r = x(0.84), b = y(0.18), t = y(0.52), out = part(wide, 0.24), in_ = every((a, k) => Math.max(a * 0.4, a - k), out, light), arch = y(0.62);
    return [rect(l, r, b, t), round(cx, arch, out, out), round(cx, arch, in_, in_, true), rect(add(cx, out, -1), add(cx, in_, -1), t, arch), rect(add(cx, in_), add(cx, out), t, arch)];
  }

  // Signs in the middle of the letters: as high as the font's plus or its arrows' head sits.
  const plus = own("+"), about = plus?.drawn.length ? reach(plus.drawn) : null, at = about ? every((a, b) => (a + b) / 2, about.b, about.t) : cy, half = part(wide, 0.36), sign = every((k, w) => Math.min(k, w * 0.22), thick, wide);
  const side = (dx: number, dy: number, by = 1): XY => [add(cx, half, dx * by), add(at, half, dy * by)];
  switch (code) {
    case 0x25a0: return [contour(side(-1, -1), side(-1, 1), side(1, 1), side(1, -1))];
    case 0x25b2: return [contour(side(-1.1, -0.95), side(0, 0.95), side(1.1, -0.95))];
    case 0x25bc: return [contour(side(-1.1, 0.95), side(1.1, 0.95), side(0, -0.95))];
    case 0x25b6: return [contour(side(-0.95, -1.1), side(-0.95, 1.1), side(0.95, 0))];
    case 0x25c0: return [contour(side(0.95, -1.1), side(-0.95, 0), side(0.95, 1.1))];
    case 0x25c6: return [contour(side(-1.15, 0), side(0, 1.15), side(1.15, 0), side(0, -1.15))];
    case 0x25cf: return [round(cx, at, half, half)];
    case 0x25cb: { const inner = every((a, t) => Math.max(a * 0.3, a - t), half, light); return [round(cx, at, half, half), round(cx, at, inner, inner, true)]; }
    case 0x2713: return [line(sign, side(-1.05, 0), side(-0.35, -0.8), side(1.05, 1.05))];
    case 0x2717: return [line(sign, side(-0.95, -0.95), side(0.95, 0.95)), line(sign, side(-0.95, 0.95), side(0.95, -0.95))];
    case 0x276f: return [line(sign, side(-0.5, 1.15), side(0.5, 0), side(-0.5, -1.15))];
    case 0x276e: return [line(sign, side(0.5, 1.15), side(-0.5, 0), side(0.5, -1.15))];
    case 0x2190: case 0x2191: case 0x2192: case 0x2193: {
      // Along (ax, ay): the shaft, then the two sides of the head.
      const [ax, ay] = ([[-1, 0], [0, 1], [1, 0], [0, -1]] as const)[code - 0x2190]!, to = (along: number, off: number) => side(ax * along - ay * off, ay * along + ax * off, 1.12);
      return [line(sign, to(-1, 0), to(0.95, 0)), line(sign, to(0.32, 0.68), to(1, 0), to(0.32, -0.68))];
    }
    default: return null;
  }

  /** A line `t` thick through two points or more, clockwise, its corners sharp. */
  function line(t: V, ...through: readonly XY[]): Dot[] {
    /** Half the thickness to the left of the way from one point to the next. */
    const left = through.slice(1).map(([bx, by], i): XY => {
      const [ax, ay] = through[i]!;
      return [every((a, b, c, d, k) => ((b - d) / Math.hypot(c - a, d - b)) * (k / 2), ax, ay, bx, by, t), every((a, b, c, d, k) => ((c - a) / Math.hypot(c - a, d - b)) * (k / 2), ax, ay, bx, by, t)];
    });
    const off = through.map((_, i): XY => {
      const before = left[i - 1], after = left[i];
      if (!before || !after) return (before ?? after)!;
      // Where the two sides meet: along the sum of both, as far as each lies from the middle.
      const far = every((ax, ay, bx, by) => (ax * ax + ay * ay) / (ax * ax + ay * ay + ax * bx + ay * by), before[0], before[1], after[0], after[1]);
      return [every((a, b, k) => (a + b) * k, before[0], after[0], far), every((a, b, k) => (a + b) * k, before[1], after[1], far)];
    });
    const along = (by: 1 | -1) => through.map(([px, py], i): XY => [add(px, off[i]![0], by), add(py, off[i]![1], by)]);
    return contour(...along(1), ...along(-1).reverse());
  }

  /** Lines from the cell's edges to its middle; each goes on until it meets the line it joins. */
  function lines([l, r, u, d]: [number, number, number, number]): Drawn {
    const size = (w: number) => (w === 2 ? heavy : light), out: Dot[][] = [];
    /** One arm: `edge` its end at the cell's edge, `sign` the way to it from the middle, `a` and `b` what goes up (or right) and down (or left) across it, `on` what runs on past the middle. */
    const arm = (w: number, edge: V, sign: 1 | -1, middle: V, cross: V, on: number, a: number, b: number, flat: boolean) => {
      if (!w) return;
      const bar = (at: V, end: V, t: V) => out.push(flat ? (sign > 0 ? across(at, end, edge, t) : across(at, edge, end, t)) : sign > 0 ? upright(at, end, edge, t) : upright(at, edge, end, t));
      if (w === 3) {
        // Two lines: each stops at the double line it turns into, or goes round the outside of the corner.
        for (const [s, near, far] of [[1, a, b], [-1, b, a]] as const) {
          const end = near === 3 ? add(add(middle, double, sign), light, -0.5 * sign) : near || on ? middle : far === 3 ? add(add(middle, double, -sign), light, -0.5 * sign) : far ? add(middle, size(far), -0.5 * sign) : middle;
          bar(add(cross, double, s), end, light);
        }
        return;
      }
      const t = size(w), wall = Math.max(a, b);
      const end = on ? middle : a === 3 && b === 3 ? add(middle, double, sign) : wall === 3 ? add(add(middle, double, -sign), light, -0.5 * sign) : wall ? add(middle, size(wall), -0.5 * sign) : middle;
      bar(cross, end, t);
    };
    arm(l, zero, -1, cx, cy, r, u, d, true);
    arm(r, wide, 1, cx, cy, l, u, d, true);
    arm(u, top, 1, cy, cx, d, r, l, false);
    arm(d, foot, -1, cy, cx, u, r, l, false);
    return out;
  }

  /** A round corner: from the cell's right (or left) edge to its foot (or top). */
  function corner(toRight: boolean, down: boolean): Dot[] {
    const sx = toRight ? 1 : -1, sy = down ? -1 : 1, r = every((w, f, t) => Math.min(w, t - f) / 2, wide, foot, top), mx = add(cx, r, sx), my = add(cy, r, sy), K = Math.tan(Math.PI / 8);
    /** The quarter from beside the vertical line to beside the level one, about (mx, my). */
    const quarter = (rad: V): Dot[] => {
      const p = (a: number, b: number, on: boolean): Dot => ({ on, x: add(mx, rad, -sx * a), y: add(my, rad, -sy * b) }), h = Math.SQRT1_2;
      return [p(1, 0, true), p(1, K, false), p(h, h, true), p(K, 1, false), p(0, 1, true)];
    };
    const outer = quarter(add(r, light, 0.5)), inner = quarter(add(r, light, -0.5)), edge = toRight ? wide : zero, end = down ? foot : top, half = part(light, 0.5);
    const ring = [{ on: true, x: add(cx, half, -sx), y: end }, ...outer, { on: true, x: edge, y: add(cy, half, -sy) }, { on: true, x: edge, y: add(cy, half, sy) }, ...inner.reverse(), { on: true, x: add(cx, half, sx), y: end }];
    return sx * sy < 0 ? ring : ring.reverse();
  }

  /** The marks between the parts of a prompt: arrowheads, half rounds and slants, filled or as a line. */
  function powerline(n: number): Drawn {
    const tall = every((f, t) => t - f, foot, top);
    if (n < 4) {
      const [near, far] = n < 2 ? [zero, wide] : [wide, zero];
      if (n % 2 === 0) return [n < 2 ? contour([near, foot], [near, top], [far, cy]) : contour([near, foot], [far, cy], [near, top])];
      // The line lies inside the cell: its inner edge a stroke in from the outer one, along the cell's side and at the point.
      const slant = every((w, h, t) => t * Math.hypot(w, h / 2), wide, tall, light), inside = every((s, w) => s / w, slant, wide), point = every((s, h) => (s * 2) / h, slant, tall);
      const ring: XY[] = [[near, top], [far, cy], [near, foot], [near, add(foot, inside)], [add(far, point, n < 2 ? -1 : 1), cy], [near, add(top, inside, -1)]];
      return [contour(...(n < 2 ? ring : ring.reverse()))];
    }
    if (n < 8) {
      const right = n < 6, near = right ? zero : wide, sx = right ? 1 : -1, r = part(tall, 0.5), K = Math.tan(Math.PI / 8), h = Math.SQRT1_2;
      const arc = (rx: V, ry: V): Dot[] => ([[0, 1, true], [K, 1, false], [h, h, true], [1, K, false], [1, 0, true], [1, -K, false], [h, -h, true], [K, -1, false], [0, -1, true]] as const).map(([a, b, on]) => ({ on, x: add(near, rx, sx * a), y: add(cy, ry, b) }));
      const outer = arc(wide, r), ring = n % 2 === 0 ? outer : [...outer, ...arc(add(wide, light, -1), add(r, light, -1)).reverse()];
      return [right ? ring : ring.reverse()];
    }
    const slope = every((w, h, t) => (t * Math.hypot(w, h)) / h / 2, wide, tall, light), falling = contour([zero, top], [slope, top], [add(wide, slope), foot], [add(wide, slope, -1), foot]), rising = contour([add(zero, slope, -1), foot], [add(wide, slope, -1), top], [add(wide, slope), top], [slope, foot]);
    const corners = { bl: [zero, foot], tl: [zero, top], tr: [wide, top], br: [wide, foot] } as const;
    return [[contour(corners.bl, corners.tl, corners.br)], [falling], [contour(corners.bl, corners.tr, corners.br)], [rising], [contour(corners.bl, corners.tl, corners.tr)], [rising], [contour(corners.tl, corners.tr, corners.br)], [falling]][n - 8]!;
  }
}

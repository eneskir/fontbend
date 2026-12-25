/**
 * Outlines filled into pixels and written as a PNG, for a program without a page to show what it made. Every pixel's
 * ink is the exact share of it the shape covers, added up along each row; shapes run one way round and holes the other,
 * as in a font, and ink that lies over ink counts once.
 */
import type { Segment } from "../core/glyf";
import { crc32 } from "../core/zip";

export type Ink = readonly [red: number, green: number, blue: number];
/** Where a shape's origin stands in the picture, y down, and how large it is drawn; the shape itself has y up. */
export type Place = { readonly x: number; readonly y: number; readonly size: number };
export type Pixels = {
  readonly width: number;
  readonly height: number;
  fill(contours: readonly (readonly Segment[])[], place: Place, ink: Ink): void;
  /** A straight stroke, `wide` pixels wide, in the picture's own coordinates. */
  stroke(x0: number, y0: number, x1: number, y1: number, wide: number, ink: Ink): void;
  /** Red, green and blue of a pixel. */
  at(x: number, y: number): Ink;
  png(deflate: (bytes: Uint8Array) => Uint8Array): Uint8Array;
};

/** Adds one straight edge to `sums`: what it covers in each pixel of its rows, and what it leaves to those on its right. */
function edge(sums: Float32Array, wide: number, x0: number, y0: number, x1: number, y1: number) {
  if (y0 === y1) return;
  const way = y0 < y1 ? 1 : -1;
  if (way < 0) [x0, y0, x1, y1] = [x1, y1, x0, y0];
  const lean = (x1 - x0) / (y1 - y0);
  let x = x0;
  for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
    const high = Math.min(y + 1, y1) - Math.max(y, y0), next = x + lean * high, d = high * way, left = Math.min(x, next), right = Math.max(x, next);
    const first = Math.floor(left), last = Math.ceil(right), row = y * wide;
    if (last <= first + 1) {
      const over = d * ((x + next) / 2 - first);
      sums[row + first]! += d - over;
      sums[row + first + 1]! += over;
    } else {
      const step = 1 / (right - left), from = left - first, to = right - last + 1, a = (step * (1 - from) ** 2) / 2, z = (step * to ** 2) / 2;
      sums[row + first]! += d * a;
      if (last === first + 2) sums[row + first + 1]! += d * (1 - a - z);
      else {
        const b = step * (1.5 - from);
        sums[row + first + 1]! += d * (b - a);
        for (let i = first + 2; i < last - 1; i++) sums[row + i]! += d * step;
        sums[row + last - 1]! += d * (1 - b - (last - first - 3) * step - z);
      }
      sums[row + last]! += d * z;
    }
    x = next;
  }
}

export function pixels(width: number, height: number, ground: Ink = [255, 255, 255]): Pixels {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < rgb.length; i++) rgb[i] = ground[i % 3]!;

  const fill: Pixels["fill"] = (contours, { x, y, size }, ink) => {
    const lines: number[][] = [];
    for (const c of contours) for (const s of c) {
      const ax = x + s.x0 * size, ay = y - s.y0 * size, bx = x + s.x1 * size, by = y - s.y1 * size;
      if (s.cx === null || s.cy === null) { lines.push([ax, ay, bx, by]); continue; }
      // As many straight pieces as keep the curve within a twentieth of a pixel.
      const cx = x + s.cx * size, cy = y - s.cy * size, n = 1 + Math.floor(Math.sqrt(Math.hypot(ax - 2 * cx + bx, ay - 2 * cy + by) * 5));
      let px = ax, py = ay;
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t, qx = i === n ? bx : u * u * ax + 2 * u * t * cx + t * t * bx, qy = i === n ? by : u * u * ay + 2 * u * t * cy + t * t * by;
        lines.push([px, py, qx, qy]);
        px = qx; py = qy;
      }
    }
    if (!lines.length) return;
    let left = Infinity, top = Infinity, right = -Infinity, foot = -Infinity;
    for (const [ax, ay, bx, by] of lines as [number, number, number, number][]) {
      left = Math.min(left, ax, bx); right = Math.max(right, ax, bx); top = Math.min(top, ay, by); foot = Math.max(foot, ay, by);
    }
    const x0 = Math.floor(left) - 1, y0 = Math.floor(top), wide = Math.ceil(right) - x0 + 3, high = Math.ceil(foot) - y0 + 1, sums = new Float32Array(wide * high);
    for (const [ax, ay, bx, by] of lines as [number, number, number, number][]) edge(sums, wide, ax - x0, ay - y0, bx - x0, by - y0);
    for (let r = Math.max(0, -y0); r < Math.min(high, height - y0); r++) {
      let sum = 0;
      for (let c = 0; c < wide; c++) {
        sum += sums[r * wide + c]!;
        const px = x0 + c, share = Math.min(1, Math.abs(sum));
        if (share < 0.002 || px < 0 || px >= width) continue;
        const i = ((y0 + r) * width + px) * 3;
        for (let k = 0; k < 3; k++) rgb[i + k] = Math.round(rgb[i + k]! + (ink[k]! - rgb[i + k]!) * share);
      }
    }
  };

  return {
    width, height, fill,
    stroke(x0, y0, x1, y1, wide, ink) {
      const l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = (-(y1 - y0) / l) * (wide / 2), ny = ((x1 - x0) / l) * (wide / 2);
      const at = [[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]] as const;
      fill([at.map(([x, y], i) => ({ x0: x, y0: -y, cx: null, cy: null, x1: at[(i + 1) % 4]![0], y1: -at[(i + 1) % 4]![1] }))], { x: 0, y: 0, size: 1 }, ink);
    },
    at: (x, y) => [rgb[(y * width + x) * 3]!, rgb[(y * width + x) * 3 + 1]!, rgb[(y * width + x) * 3 + 2]!],
    png(deflate) {
      const rows = new Uint8Array(height * (width * 3 + 1));
      for (let y = 0; y < height; y++) rows.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
      const chunk = (name: string, data: Uint8Array) => {
        const out = new Uint8Array(data.length + 12), v = new DataView(out.buffer);
        v.setUint32(0, data.length);
        out.set(new TextEncoder().encode(name), 4); out.set(data, 8);
        v.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
        return out;
      };
      const head = new Uint8Array(13), v = new DataView(head.buffer);
      v.setUint32(0, width); v.setUint32(4, height);
      head.set([8, 2, 0, 0, 0], 8); // eight bits each of red, green and blue
      const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflate(rows)), chunk("IEND", new Uint8Array(0))];
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    },
  };
}

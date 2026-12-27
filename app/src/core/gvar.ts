/** Writing gvar from tuples whose deltas are given point by point (transform.ts, synth.ts). */
import type { Glyph } from "./glyf";
import { view } from "./sfnt";
import { encodeDeltas, farthest, fitting, pointsLength, weight } from "./stretch";
import { deltasFor } from "./variation";

/** A tuple to write: its region (F2Dot14), the points it lists (null: all, phantoms included) and their deltas. */
export type Written = {
  readonly peak: readonly number[];
  readonly start: readonly number[] | null;
  readonly end: readonly number[] | null;
  readonly points: readonly number[] | null;
  readonly dx: readonly number[];
  readonly dy: readonly number[];
};

const EMBEDDED_PEAK = 0x8000, INTERMEDIATE = 0x4000, PRIVATE_POINTS = 0x2000, SHARED_POINTS = 0x8000;

function fail(why: string): never {
  throw new Error(`gvar: ${why}`);
}

/** The shared peaks of a gvar table. */
export function sharedPeaks(gvar: Uint8Array): number[][] {
  const v = view(gvar), axisCount = v.getUint16(4), at = v.getUint32(8);
  return Array.from({ length: v.getUint16(6) }, (_, i) => Array.from({ length: axisCount }, (_, k) => v.getInt16(at + (i * axisCount + k) * 2)));
}

/** Half the room for a glyph's headers (core/stretch `fitting`): the axes added after this step fill the rest. */
const HALF = 0x7fff;

/** A whole gvar table: `shared` peaks, and more where a glyph's headers take half their room without them, are referenced by index wherever a tuple's peak equals one. */
export function writeGvar(axisCount: number, shared: readonly (readonly number[])[], glyphs: readonly (readonly Written[])[]): Uint8Array {
  const indexed = () => { const index = new Map<string, number>(); shared.forEach((peak, i) => { const key = peak.join(); if (!index.has(key)) index.set(key, i); }); return index; };
  let sharedIndex = indexed();
  if (glyphs.some((list) => headerSizes(list, sharedIndex).reduce((n, x) => n + x, 0) > HALF)) {
    shared = [...shared, ...oftenest(glyphs, sharedIndex)].slice(0, 0x1000);
    sharedIndex = indexed();
  }
  const data = glyphs.map((list) => (list.length ? encodeGlyph(list, sharedIndex) : new Uint8Array(0)));
  const tuplesAt = 20 + (glyphs.length + 1) * 4;
  const header = tuplesAt + shared.length * axisCount * 2;
  const out = new Uint8Array(header + data.reduce((n, d) => n + d.length, 0));
  const w = view(out);
  w.setUint16(0, 1); w.setUint16(2, 0); w.setUint16(4, axisCount);
  w.setUint16(6, shared.length); w.setUint32(8, tuplesAt);
  w.setUint16(12, glyphs.length); w.setUint16(14, 1); w.setUint32(16, header);
  shared.forEach((peak, i) => peak.forEach((x, k) => w.setInt16(tuplesAt + (i * axisCount + k) * 2, x)));
  let at = 0;
  data.forEach((d, g) => { w.setUint32(20 + g * 4, at); out.set(d, header + at); at += d.length; });
  w.setUint32(20 + glyphs.length * 4, at);
  return out;
}

function encodeGlyph(list: readonly Written[], sharedIndex: ReadonlyMap<string, number>): Uint8Array {
  const fits = fitting(headerSizes(list, sharedIndex), (i) => weighed(list[i]!));
  if (fits) list = list.filter((_, i) => fits[i]);
  const { headers, bodies } = encodeTuples(list, sharedIndex);
  const out: number[] = [];
  const u16 = (x: number) => out.push((x >> 8) & 0xff, x & 0xff);
  u16(list.length);
  u16(4 + headers.length);
  for (const b of headers) out.push(b);
  for (const b of bodies) out.push(b);
  if (out.length & 1) out.push(0);
  return Uint8Array.from(out);
}

/** How many bytes each tuple's header takes. */
const headerSizes = (list: readonly Written[], sharedIndex: ReadonlyMap<string, number>) => list.map((w) => 4 + w.peak.length * ((sharedIndex.has(w.peak.join()) ? 0 : 2) + (w.start && w.end ? 4 : 0)));

/** The peaks more than one tuple has that are not shared yet, the most used first. */
function oftenest(glyphs: readonly (readonly Written[])[], sharedIndex: ReadonlyMap<string, number>): (readonly number[])[] {
  const uses = new Map<string, { readonly peak: readonly number[]; n: number }>();
  for (const list of glyphs) for (const { peak } of list) {
    const key = peak.join(), use = uses.get(key);
    if (use) use.n++; else if (!sharedIndex.has(key)) uses.set(key, { peak, n: 1 });
  }
  return [...uses.values()].filter((u) => u.n > 1).sort((x, y) => y.n - x.n).map((u) => u.peak);
}

const weighed = (w: Written) => weight(w.dx.reduce((most, x, i) => Math.max(most, Math.abs(x), Math.abs(w.dy[i]!)), 0), w.peak);

/** Tuple headers and their serialized data, each tuple with its own point numbers. */
function encodeTuples(list: readonly Written[], sharedIndex: ReadonlyMap<string, number>): { headers: number[]; bodies: number[] } {
  const headers: number[] = [], bodies: number[] = [];
  const u16 = (out: number[], x: number) => out.push((x >> 8) & 0xff, x & 0xff);
  for (const w of list) {
    const body = [...encodePoints(w.points), ...encodeDeltas(w.dx), ...encodeDeltas(w.dy)];
    if (body.length > 0xffff) fail("tuple data too large");
    const shared = sharedIndex.get(w.peak.join());
    u16(headers, body.length);
    u16(headers, (shared ?? EMBEDDED_PEAK) | (w.start ? INTERMEDIATE : 0) | PRIVATE_POINTS);
    if (shared === undefined) for (const x of w.peak) u16(headers, x);
    if (w.start && w.end) for (const x of [...w.start, ...w.end]) u16(headers, x);
    for (const b of body) bodies.push(b);
  }
  return { headers, bodies };
}

/**
 * The table with `extra` axes added after the old ones, at 0 in every old region, and `added`
 * tuples (regions over all the axes) put after a glyph's own. Old variation data is copied as it
 * is: only peaks and intermediate regions written in it grow, so this is fast on large fonts.
 * A glyph in `replaced` drops its own data for the tuples given (a glyph whose outline was rewritten).
 * `count`: the font's glyph count when glyphs were added after the old ones, which have no data of their own.
 */
export function widenGvar(gvar: Uint8Array, extra: number, added: ReadonlyMap<number, readonly Written[]>, replaced: ReadonlyMap<number, readonly Written[]> = new Map(), count?: number): Uint8Array {
  const v = view(gvar), axes = v.getUint16(4), total = axes + extra, sharedCount = v.getUint16(6);
  const old = v.getUint16(12), glyphs = count ?? old, long = (v.getUint16(14) & 1) === 1, dataAt = v.getUint32(16), tuplesAt = v.getUint32(8);
  const offset = (g: number): number => (g > old ? offset(old) : long ? v.getUint32(20 + g * 4) : v.getUint16(20 + g * 2) * 2);
  // Each glyph's data as byte pieces, the old ones views into the table, joined once at the end.
  const parts: Uint8Array[][] = [];
  const word = (x: number) => Uint8Array.of((x >> 8) & 0xff, x & 0xff);
  const size = (pieces: readonly Uint8Array[]) => pieces.reduce((n, p) => n + p.length, 0);
  const padded = (pieces: Uint8Array[]) => (size(pieces) & 1 ? [...pieces, new Uint8Array(1)] : pieces);
  for (let g = 0; g < glyphs; g++) {
    const from = dataAt + offset(g), to = dataAt + offset(g + 1);
    const more = added.get(g) ?? [];
    const own = replaced.get(g);
    if (own) {
      const list = [...own, ...more];
      parts.push(list.length ? [encodeGlyph(list, new Map())] : []);
      continue;
    }
    if (from === to && !more.length) { parts.push([]); continue; }
    const counted = from === to ? 0 : v.getUint16(from), count = counted & 0x0fff;
    const serialized = from === to ? to : from + v.getUint16(from + 2);
    // The old data ends after its shared points and each tuple's data; a padding byte may follow, which the new data must not keep.
    const points = counted & SHARED_POINTS ? pointsLength(gvar, serialized) : 0;
    let end = serialized + points, at = from + 4, grownSize = 0;
    for (let t = 0; t < count; t++) {
      const flags = v.getUint16(at + 2), sets = (flags & EMBEDDED_PEAK ? 1 : 0) + (flags & INTERMEDIATE ? 2 : 0);
      end += v.getUint16(at);
      grownSize += 4 + sets * total * 2;
      at += 4 + sets * axes * 2;
    }
    const headers = new Uint8Array(grownSize);
    at = from + 4;
    for (let t = 0, w = 0; t < count; t++) {
      const sets = (v.getUint16(at + 2) & EMBEDDED_PEAK ? 1 : 0) + (v.getUint16(at + 2) & INTERMEDIATE ? 2 : 0);
      headers.set(gvar.subarray(at, at + 4), w);
      at += 4; w += 4;
      for (let k = 0; k < sets; k++) {
        headers.set(gvar.subarray(at, at + axes * 2), w);
        at += axes * 2; w += total * 2;
      }
    }
    const fresh = encodeTuples(more, new Map());
    if (4 + headers.length + fresh.headers.length > 0xffff || count + more.length > 0x0fff) {
      parts.push(thinned(counted & SHARED_POINTS, [...pairs(count, headers, gvar.subarray(serialized + points, end), total), ...pairs(more.length, Uint8Array.from(fresh.headers), Uint8Array.from(fresh.bodies), total)], gvar.subarray(serialized, serialized + points)));
      continue;
    }
    parts.push(padded([word((counted & 0xf000) | (count + more.length)), word(4 + headers.length + fresh.headers.length),
      headers, Uint8Array.from(fresh.headers), gvar.subarray(serialized, end), Uint8Array.from(fresh.bodies)]));
  }
  const newTuplesAt = 20 + (glyphs + 1) * 4, header = newTuplesAt + sharedCount * total * 2;
  const out = new Uint8Array(header + parts.reduce((n, d) => n + size(d), 0));
  const w = view(out);
  w.setUint16(0, 1); w.setUint16(2, 0); w.setUint16(4, total);
  w.setUint16(6, sharedCount); w.setUint32(8, newTuplesAt);
  w.setUint16(12, glyphs); w.setUint16(14, 1); w.setUint32(16, header);
  for (let i = 0; i < sharedCount; i++) for (let k = 0; k < axes; k++) w.setInt16(newTuplesAt + (i * total + k) * 2, v.getInt16(tuplesAt + (i * axes + k) * 2));
  let pos = 0;
  parts.forEach((pieces, g) => {
    w.setUint32(20 + g * 4, pos);
    for (const p of pieces) { out.set(p, header + pos); pos += p.length; }
  });
  w.setUint32(20 + glyphs * 4, pos);
  return out;
}

/** Each tuple's header and data, out of all of them written one after another. */
function pairs(count: number, headers: Uint8Array, bodies: Uint8Array, axes: number): { readonly header: Uint8Array; readonly body: Uint8Array }[] {
  const v = view(headers);
  let at = 0, from = 0;
  return Array.from({ length: count }, () => {
    const size = v.getUint16(at), flags = v.getUint16(at + 2), next = at + 4 + ((flags & EMBEDDED_PEAK ? 2 : 0) + (flags & INTERMEDIATE ? 4 : 0)) * axes;
    const pair = { header: headers.subarray(at, next), body: bodies.subarray(from, from + size) };
    at = next; from += size;
    return pair;
  });
}

/** A glyph's data of the tuples there is room for (core/stretch `fitting`). */
function thinned(shared: number, all: readonly { readonly header: Uint8Array; readonly body: Uint8Array }[], points: Uint8Array): Uint8Array[] {
  const kept = fitting(all.map((t) => t.header.length), (i) => {
    const { header, body } = all[i]!, v = view(header), flags = v.getUint16(2);
    // A peak in the table's shared list is one of the font's own, which stay longest.
    const peak = flags & EMBEDDED_PEAK ? Array.from({ length: (header.length - 4) / (flags & INTERMEDIATE ? 6 : 2) }, (_, k) => v.getInt16(4 + k * 2)) : [];
    return weight(farthest(flags & PRIVATE_POINTS ? body.subarray(pointsLength(body, 0)) : body), peak);
  });
  const left = kept ? all.filter((_, i) => kept[i]) : all, words = new Uint8Array(4);
  view(words).setUint16(0, shared | left.length);
  view(words).setUint16(2, 4 + left.reduce((n, t) => n + t.header.length, 0));
  const pieces = [words, ...left.map((t) => t.header), points, ...left.map((t) => t.body)];
  return pieces.reduce((n, p) => n + p.length, 0) & 1 ? [...pieces, new Uint8Array(1)] : pieces;
}

/** The part of one axis a font keeps, in F2Dot14: a place is the same twice. */
export type Reach = readonly [number, number];

/**
 * The table without the tuples that change nothing anywhere in `kept` (one reach per axis), the rest copied as it is:
 * what a font of fewer sliders needs of a large one. The same table where every tuple counts.
 */
export function withinReach(gvar: Uint8Array, kept: readonly Reach[]): Uint8Array {
  const v = view(gvar), axes = v.getUint16(4), glyphs = v.getUint16(12), long = (v.getUint16(14) & 1) === 1, dataAt = v.getUint32(16), sharedAt = v.getUint32(8);
  const offset = (g: number): number => (long ? v.getUint32(20 + g * 4) : v.getUint16(20 + g * 2) * 2);
  /** Whether a tuple, whose peak and region stand at these places, counts anywhere in reach (core/variation `scalar`). */
  const counts = (peak: number, region: number | null) => kept.every(([from, to], k) => {
    const p = v.getInt16(peak + k * 2);
    if (p === 0 || (from <= p && p <= to)) return true;
    const lo = region === null ? Math.min(p, 0) : v.getInt16(region + k * 2), hi = region === null ? Math.max(p, 0) : v.getInt16(region + (axes + k) * 2);
    return lo > p || p > hi || (lo < 0 && hi > 0) || (to < p ? to > lo : from < hi);
  });
  const parts: Uint8Array[][] = [];
  let dropped = false;
  for (let g = 0; g < glyphs; g++) {
    const from = dataAt + offset(g), to = dataAt + offset(g + 1);
    if (from === to) { parts.push([]); continue; }
    const counted = v.getUint16(from), count = counted & 0x0fff, headers: Uint8Array[] = [], bodies: Uint8Array[] = [];
    let at = from + 4, body = from + v.getUint16(from + 2);
    const points = gvar.subarray(body, body + (counted & SHARED_POINTS ? pointsLength(gvar, body) : 0));
    body += points.length;
    for (let t = 0; t < count; t++) {
      const size = v.getUint16(at), index = v.getUint16(at + 2), own = index & EMBEDDED_PEAK, start = at + 4 + (own ? axes * 2 : 0), next = start + (index & INTERMEDIATE ? axes * 4 : 0);
      if (counts(own ? at + 4 : sharedAt + (index & 0x0fff) * axes * 2, index & INTERMEDIATE ? start : null)) { headers.push(gvar.subarray(at, next)); bodies.push(gvar.subarray(body, body + size)); }
      at = next;
      body += size;
    }
    if (headers.length === count) { parts.push([gvar.subarray(from, to)]); continue; }
    dropped = true;
    if (!headers.length) { parts.push([]); continue; }
    const start = 4 + headers.reduce((n, h) => n + h.length, 0), words = new Uint8Array(4);
    view(words).setUint16(0, (counted & 0xf000) | headers.length);
    view(words).setUint16(2, start);
    const pieces = [words, ...headers, points, ...bodies];
    parts.push(pieces.reduce((n, p) => n + p.length, 0) & 1 ? [...pieces, new Uint8Array(1)] : pieces);
  }
  if (!dropped) return gvar;
  const tuples = v.getUint16(6) * axes * 2, tuplesAt = 20 + (glyphs + 1) * 4, header = tuplesAt + tuples;
  const out = new Uint8Array(header + parts.reduce((n, all) => n + all.reduce((m, p) => m + p.length, 0), 0)), w = view(out);
  out.set(gvar.subarray(0, 14));
  w.setUint32(8, tuplesAt); w.setUint16(14, 1); w.setUint32(16, header);
  out.set(gvar.subarray(sharedAt, sharedAt + tuples), tuplesAt);
  let at = 0;
  parts.forEach((pieces, g) => { w.setUint32(20 + g * 4, at); for (const p of pieces) { out.set(p, header + at); at += p.length; } });
  w.setUint32(20 + glyphs * 4, at);
  return out;
}

/** Packed point numbers; null (every point) is a count of 0. */
function encodePoints(points: readonly number[] | null): number[] {
  if (!points) return [0];
  const out: number[] = points.length < 128 ? [points.length] : [0x80 | (points.length >> 8), points.length & 0xff];
  let i = 0, last = 0;
  while (i < points.length) {
    const words = points[i]! - last > 255;
    let j = i;
    while (j < points.length && j - i < 128 && (points[j]! - (j ? points[j - 1]! : 0) > 255) === words) j++;
    out.push((words ? 0x80 : 0) | (j - i - 1));
    for (let k = i; k < j; k++) {
      const d = points[k]! - last;
      last = points[k]!;
      if (words) out.push((d >> 8) & 0xff, d & 0xff);
      else out.push(d);
    }
    i = j;
  }
  return out;
}

/**
 * The tuple listing only `points` when readers would infer every other point's delta within half
 * a unit, else listing every point. `glyph` is the outline readers infer from (null for a
 * composite, whose unlisted parts stay put); `n` counts its points, phantoms follow.
 */
export function sparseOrFull(
  region: Pick<Written, "peak" | "start" | "end">, points: readonly number[] | null,
  dx: readonly number[], dy: readonly number[], n: number, glyph: Glyph | null,
): Written {
  const full = { ...region, points: null, dx, dy };
  if (!points) return full;
  const listed = new Set(points);
  for (let i = 0; i < n + 4; i++) {
    if (listed.has(i)) continue;
    if (i >= n || !glyph) { if (dx[i] !== 0 || dy[i] !== 0) return full; }
  }
  const sparse = { ...region, points: [...points], dx: points.map((p) => dx[p] ?? 0), dy: points.map((p) => dy[p] ?? 0) };
  if (glyph) {
    const [ix, iy] = deltasFor({ peak: [], start: null, end: null, points: sparse.points, dx: sparse.dx, dy: sparse.dy }, glyph);
    for (let i = 0; i < n; i++) if (!listed.has(i) && (Math.abs(ix[i]! - dx[i]!) > 0.5 || Math.abs(iy[i]! - dy[i]!) > 0.5)) return full;
  }
  return sparse;
}

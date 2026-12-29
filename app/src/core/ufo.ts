/**
 * A made TTF as a UFO 3 folder, the open format font editors draw in: every glyph's own points and
 * parts, untouched, with the spacing, the pair kerning and the font's names and license. Features
 * other than pair kerning (ligatures, letter options, language forms) are not in it: a compiled
 * font does not hold the source they were written in.
 */
import { glyphMap } from "./cmap";
import { layersOf, TEXT } from "./colour";
import type { Drawings } from "./draw";
import { glyphData, outline, segments, type Glyph } from "./glyf";
import { glyphNames } from "./glyphNames";
import { coverage, readGsub } from "./gsub";
import { oldPairs } from "./kern";
import { advances, nameText } from "./otf";
import { united, type Contours } from "./planar";
import { readTables, view } from "./sfnt";
import { edgeOf, inkOf, type Drawn, type Node, type Shape } from "./shapes";
import type { Pt } from "./svg";
import { plainOffset, readSource, XY_VALUES } from "./transform";
import type { ZipEntry } from "./zip";

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[^\t\n\r\x20-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");
const num = (n: number) => String(Number(n.toFixed(5)));

type Plist = string | number | boolean | readonly Plist[] | { readonly [key: string]: Plist };
/** A number written `{ real: n }` would need a type of its own; UFO takes whole and decimal numbers by how they look. */
function plistValue(v: Plist, pad: string): string {
  if (typeof v === "string") return `${pad}<string>${xml(v)}</string>`;
  if (typeof v === "number") return Number.isInteger(v) ? `${pad}<integer>${v}</integer>` : `${pad}<real>${num(v)}</real>`;
  if (typeof v === "boolean") return `${pad}<${v}/>`;
  const deep = `${pad}  `;
  if (Array.isArray(v)) return v.length ? `${pad}<array>\n${v.map((x: Plist) => plistValue(x, deep)).join("\n")}\n${pad}</array>` : `${pad}<array/>`;
  const keys = Object.entries(v as { readonly [key: string]: Plist });
  return keys.length ? `${pad}<dict>\n${keys.map(([k, x]) => `${deep}<key>${xml(k)}</key>\n${plistValue(x, deep)}`).join("\n")}\n${pad}</dict>` : `${pad}<dict/>`;
}
const plist = (v: Plist) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
${plistValue(v, "")}
</plist>
`;

/** Names Windows keeps for devices, which no file may have. */
const DEVICE = /^(con|prn|aux|nul|clock\$|com[1-9]|lpt[1-9])$/i;

/** UFO's own way from glyph names to file names, told apart where capitals and small letters are not. */
export function glifNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const stem = name.replace(/^\./, "_").replace(/[A-Z]/g, "$&_").split(".").map((p) => (DEVICE.test(p) ? `_${p}` : p)).join(".");
    let file = `${stem}.glif`;
    for (let n = 1; used.has(file.toLowerCase()); n++) file = `${stem}${String(n).padStart(15, "0")}.glif`;
    used.add(file.toLowerCase());
    return file;
  });
}

const EXTENSION = 9, PAIR = 2, X_ADVANCE = 4;
const bits = (f: number) => { let n = 0; for (let b = f; b; b &= b - 1) n++; return n; };

/** The class of every glyph a class definition lists; the rest are class 0. */
function classes(v: DataView, at: number, count: number): Uint16Array {
  const out = new Uint16Array(count);
  if (v.getUint16(at) === 1) {
    const first = v.getUint16(at + 2), n = v.getUint16(at + 4);
    for (let i = 0; i < n; i++) if (first + i < count) out[first + i] = v.getUint16(at + 6 + i * 2);
  } else {
    const n = v.getUint16(at + 2);
    for (let i = 0; i < n; i++) {
      const r = at + 4 + i * 6, end = v.getUint16(r + 2), k = v.getUint16(r + 4);
      for (let g = v.getUint16(r); g <= end && g < count; g++) out[g] = k;
    }
  }
  return out;
}

/** What the font's pair kerning does: for each first glyph it moves, the room it adds before every other glyph. */
export function kernRows(gpos: Uint8Array | undefined, count: number): Map<number, Int16Array> {
  const rows = new Map<number, Int16Array>();
  if (!gpos) return rows;
  const g = readGsub(gpos, EXTENSION), v = view(gpos);
  const lookups = new Set(g.features.filter((f) => f.tag === "kern").flatMap((f) => f.lookups));
  for (const l of [...lookups].sort((a, b) => a - b)) {
    const lookup = g.lookups[l];
    if (!lookup || lookup.type !== PAIR || !("at" in lookup)) continue;
    // The first subtable that knows a pair settles it.
    const settled = new Map<number, Uint8Array>();
    for (const at of lookup.at) {
      const covered = coverage(v, at + v.getUint16(at + 2)), f1 = v.getUint16(at + 4), f2 = v.getUint16(at + 6);
      const size = (bits(f1) + bits(f2)) * 2, room = bits(f1 & (X_ADVANCE - 1)) * 2;
      const value = (p: number) => (f1 & X_ADVANCE ? v.getInt16(p + room) : 0);
      const paired = v.getUint16(at) === 1;
      const second = paired ? null : classes(v, at + v.getUint16(at + 10), count), first = paired ? null : classes(v, at + v.getUint16(at + 8), count);
      const wide = paired ? 0 : v.getUint16(at + 14);
      covered.forEach((left, i) => {
        if (left >= count) return;
        const done = settled.get(left) ?? new Uint8Array(count), row = rows.get(left) ?? new Int16Array(count);
        settled.set(left, done);
        rows.set(left, row);
        const put = (right: number, n: number) => { if (right < count && !done[right]) { done[right] = 1; row[right] = row[right]! + n; } };
        if (paired) {
          const set = at + v.getUint16(at + 10 + i * 2), n = v.getUint16(set);
          for (let k = 0; k < n; k++) { const p = set + 2 + k * (2 + size); put(v.getUint16(p), value(p + 2)); }
        } else {
          const start = at + 16 + first![left]! * wide * size;
          for (let right = 0; right < count; right++) put(right, value(start + second![right]! * size));
        }
      });
    }
  }
  for (const [left, row] of rows) if (row.every((n) => n === 0)) rows.delete(left);
  return rows;
}

/** Puts the keys whose rows are the same together, each group in key order. */
function alike(keys: readonly number[], row: (k: number) => Int16Array): number[][] {
  const groups = new Map<number, number[][]>();
  for (const k of keys) {
    const r = row(k);
    let hash = 0;
    for (let i = 0; i < r.length; i++) hash = (Math.imul(hash, 31) + r[i]!) | 0;
    const near = groups.get(hash) ?? [];
    const same = near.find((g) => { const o = row(g[0]!); return r.every((n, i) => n === o[i]); });
    if (same) same.push(k); else near.push([k]);
    groups.set(hash, near);
  }
  return [...groups.values()].flat().sort((a, b) => a[0]! - b[0]!);
}

/** The kerning as UFO keeps it: glyphs that kern the same way in a group, and the room between two groups or glyphs. */
function kerning(tables: ReadonlyMap<string, Uint8Array>, names: readonly string[]) {
  const rows = kernRows(tables.get("GPOS"), names.length);
  if (!rows.size) for (const [left, pairs] of oldPairs(tables)) rows.set(left, Int16Array.from(names, (_, right) => pairs.get(right) ?? 0));
  const lefts = [...rows.keys()].sort((a, b) => a - b);
  const firsts = alike(lefts, (k) => rows.get(k)!);
  // One row per group of firsts is enough to tell the seconds apart.
  const columns = names.map((_, right) => Int16Array.from(firsts, (g) => rows.get(g[0]!)![right]!));
  const seconds = alike(names.map((_, i) => i).filter((i) => columns[i]!.some((n) => n !== 0)), (k) => columns[k]!);
  const groups: Record<string, string[]> = {};
  const label = (side: 1 | 2, g: readonly number[]) => {
    if (g.length === 1) return names[g[0]!]!;
    const name = `public.kern${side}.${names[g[0]!]!}`;
    groups[name] = g.map((k) => names[k]!);
    return name;
  };
  const right = seconds.map((g) => ({ name: label(2, g), at: g[0]! }));
  const pairs: Record<string, Record<string, number>> = {};
  for (const g of firsts) {
    const row = rows.get(g[0]!)!;
    pairs[label(1, g)] = Object.fromEntries(right.filter((r) => row[r.at] !== 0).map((r) => [r.name, row[r.at]!]));
  }
  return { groups, pairs };
}

/** One glyph's file: its width, characters, and its points or parts as the font stores them. */
function glif(tables: Map<string, Uint8Array>, gid: number, names: readonly string[], width: number, chars: readonly number[], hand: readonly string[] | null): string {
  const found = readSource(glyphData(tables, gid)), lines: string[] = [];
  // UFO places parts by numbers only, so a letter whose parts hang on each other's points is written out whole.
  const whole = found.kind === "composite" && found.parts.some((p) => !(p.flags & XY_VALUES)) ? outline(tables, gid) : null;
  const source = whole ? { kind: "simple" as const, glyph: whole } : found;
  if (hand) lines.push(...hand);
  else if (source.kind === "composite") {
    for (const p of source.parts) {
      const [a, b, c, d] = p.m, [x, y] = plainOffset(p, p.dx, p.dy);
      const put = (name: string, n: number, usual: number) => (n === usual ? "" : ` ${name}="${num(n)}"`);
      lines.push(`    <component base="${names[p.gid]!}"${put("xScale", a!, 1)}${put("xyScale", b!, 0)}${put("yxScale", c!, 0)}${put("yScale", d!, 1)}${put("xOffset", x, 0)}${put("yOffset", y, 0)}/>`);
    }
  } else if (source.kind === "simple") {
    const { points, ends } = source.glyph;
    let first = 0;
    for (const last of ends) {
      const ring = points.slice(first, last + 1);
      first = last + 1;
      if (!ring.length) continue;
      lines.push("    <contour>", ...ring.map((p, i) => {
        const type = !p.on ? "" : ring.at(i - 1)!.on ? ' type="line"' : ' type="qcurve"';
        return `      <point x="${p.x}" y="${p.y}"${type}/>`;
      }), "    </contour>");
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<glyph name="${names[gid]!}" format="2">
  <advance width="${width}"/>
${chars.map((c) => `  <unicode hex="${c.toString(16).toUpperCase().padStart(4, "0")}"/>\n`).join("")}  <outline>
${lines.map((l) => `${l}\n`).join("")}  </outline>
</glyph>
`;
}

/** What the font says of itself: its names, license, heights and weight. */
function fontInfo(tables: ReadonlyMap<string, Uint8Array>): Plist {
  const head = view(tables.get("head")!), hhea = view(tables.get("hhea")!), os2 = view(tables.get("OS/2")!), post = view(tables.get("post")!);
  const text: Record<string, string> = {};
  for (const [key, ...ids] of [["familyName", 16, 1], ["styleName", 17, 2], ["copyright", 0], ["trademark", 7], ["postscriptFontName", 6], ["postscriptFullName", 4],
    ["openTypeNameDesigner", 9], ["openTypeNameDesignerURL", 12], ["openTypeNameManufacturer", 8], ["openTypeNameManufacturerURL", 11],
    ["openTypeNameDescription", 10], ["openTypeNameLicense", 13], ["openTypeNameLicenseURL", 14]] as const) {
    const found = ids.map((id) => nameText(tables, id)).find(Boolean);
    if (found) text[key] = found;
  }
  const [major = "1", minor = "0"] = (/(\d+)\.(\d+)/.exec(nameText(tables, 5)) ?? []).slice(1);
  const heights = os2.byteLength >= 90 && os2.getUint16(0) >= 2 ? { xHeight: os2.getInt16(86), capHeight: os2.getInt16(88) } : {};
  const type = os2.getUint16(8), width = os2.getUint16(6);
  return {
    ...text,
    versionMajor: Number(major), versionMinor: Number(minor.padEnd(3, "0").slice(0, 3)),
    unitsPerEm: head.getUint16(18), ascender: hhea.getInt16(4), descender: hhea.getInt16(6), ...heights,
    italicAngle: post.getInt32(4) / 65536,
    openTypeHheaAscender: hhea.getInt16(4), openTypeHheaDescender: hhea.getInt16(6), openTypeHheaLineGap: hhea.getInt16(8),
    openTypeOS2TypoAscender: os2.getInt16(68), openTypeOS2TypoDescender: os2.getInt16(70), openTypeOS2TypoLineGap: os2.getInt16(72),
    openTypeOS2WinAscent: os2.getUint16(74), openTypeOS2WinDescent: os2.getUint16(76),
    openTypeOS2WeightClass: os2.getUint16(4), ...(width >= 1 && width <= 9 ? { openTypeOS2WidthClass: width } : {}),
    // Whether the typo heights set the line, and the embedding bits; the other selection bits follow the style.
    openTypeOS2Selection: os2.getUint16(62) & 0x80 ? [7] : [],
    openTypeOS2Type: Array.from({ length: 16 }, (_, b) => b).filter((b) => type & (1 << b)),
    openTypeOS2VendorID: String.fromCharCode(...tables.get("OS/2")!.subarray(58, 62)),
    postscriptUnderlinePosition: post.getInt16(8), postscriptUnderlineThickness: post.getInt16(10), postscriptIsFixedPitch: post.getUint32(12) !== 0,
  };
}

/** The letters in two colours, where the tools that make fonts from a UFO look for them (ufo2ft). */
function colours(tables: ReadonlyMap<string, Uint8Array>, names: readonly string[]): Record<string, Plist> {
  const letters = [...layersOf(tables)], palette = [...new Set(letters.flatMap(([, l]) => l.map((x) => x.colour)))].filter((c) => c !== TEXT);
  if (!letters.length) return {};
  return {
    "com.github.googlei18n.ufo2ft.colorPalettes": [palette.map((c) => [...[0, 2, 4].map((k) => parseInt(c.slice(k, k + 2), 16) / 255), 1])],
    // 65535 stands for the colour the text is set in.
    "com.github.googlei18n.ufo2ft.colorLayers": Object.fromEntries(letters.map(([g, l]) => [names[g]!, l.map((x) => [names[x.gid]!, x.colour === TEXT ? 0xffff : palette.indexOf(x.colour)])])),
  };
}

/** Twice the area the edges hold, ink on the left counted up, and how far they reach. */
function measured(ink: Contours) {
  let area = 0, l = Infinity, b = Infinity, r = -Infinity, t = -Infinity;
  for (const s of ink.flat()) {
    const cx = s.cx ?? (s.x0 + s.x1) / 2, cy = s.cy ?? (s.y0 + s.y1) / 2;
    // The triangle to the middle, and the curve's two thirds of the triangle over it.
    area += s.x0 * s.y1 - s.x1 * s.y0 + (2 / 3) * ((cx - s.x0) * (s.y1 - s.y0) - (cy - s.y0) * (s.x1 - s.x0));
    for (const p of [0, 0.25, 0.5, 0.75]) {
      const q = 1 - p, x = q * q * s.x0 + 2 * p * q * cx + p * p * s.x1, y = q * q * s.y0 + 2 * p * q * cy + p * p * s.y1;
      l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); t = Math.max(t, y);
    }
  }
  return { area, sides: [l, b, r, t] };
}

/** Whether two edges hold the same letter, up to the rounding of a font's points. */
function sameInk(a: Contours, b: Contours): boolean {
  const p = measured(a), q = measured(b);
  return Math.abs(Math.abs(p.area) - Math.abs(q.area)) <= 0.004 * Math.abs(p.area) && p.sides.every((n, i) => Math.abs(n - q.sides[i]!) <= 1.5);
}

/**
 * A letter drawn by hand as its own shapes, cubic curves and all, ink clockwise as in the letters around it; null when
 * the font's letter is another by now (a slider or an effect moved it), or shapes that cut need a joined edge.
 */
function handContours({ shapes, advance }: Drawn, glyph: Glyph, em: number, width: number): string[] | null {
  const whole = shapes.filter((s) => s.nodes.length > 1), k = em / 1000;
  if (!whole.length || Math.abs(advance * k - width) > 1) return null;
  const turned = whole.map((s): Shape => {
    return measured([edgeOf(s)]).area > 0 === (s.ink === "add") ? { ...s, nodes: [...s.nodes].reverse().map(({ in: a, out: b, ...n }): Node => ({ ...n, ...(b && { in: b }), ...(a && { out: a }) })) } : s;
  });
  const ink = inkOf(shapes), one = united(turned.map(edgeOf));
  const made = segments(glyph).map((c) => c.map((s) => ({ x0: s.x0 / k, y0: s.y0 / k, x1: s.x1 / k, y1: s.y1 / k, cx: s.cx === null ? null : s.cx / k, cy: s.cy === null ? null : s.cy / k })));
  if (!ink || !one || !sameInk(ink, one) || !sameInk(ink, made)) return null;
  const put = (p: Pt, more = "") => `      <point x="${num(Math.round(p.x * k))}" y="${num(Math.round(p.y * k))}"${more}/>`;
  return turned.flatMap(({ nodes }) => ["    <contour>", ...nodes.flatMap((n, i) => {
    const before = nodes.at(i - 1)!, next = nodes[(i + 1) % nodes.length]!;
    const curve = before.out || n.in, onward = n.out || next.in;
    return [put(n, ` type="${curve ? "curve" : "line"}"${n.smooth ? ' smooth="yes"' : ""}`), ...(onward ? [put(n.out ?? n), put(next.in ?? next)] : [])];
  }), "    </contour>"]);
}

/** The UFO's files, each under `folder` ("MySans.ufo"); `hand` holds the letters the user drew, by character. */
export function toUfo(ttf: Uint8Array, folder: string, hand: Drawings = {}): ZipEntry[] {
  const tables = readTables(ttf);
  if (tables.has("fvar")) throw new Error("toUfo: a font that still has sliders");
  const names = glyphNames(tables), files = glifNames(names), widths = advances(tables);
  const chars = names.map((): number[] => []);
  const em = view(tables.get("head")!).getUint16(18), byHand = new Map<number, readonly string[]>();
  for (const [c, g] of glyphMap(tables.get("cmap")!)) {
    chars[g]?.push(c);
    const { shapes, advance = 0 } = hand[String.fromCodePoint(c)] ?? {}, glyph = shapes && outline(tables, g), own = glyph && handContours({ shapes, advance }, glyph, em, widths[g]!);
    if (own) byHand.set(g, own);
  }
  const { groups, pairs } = kerning(tables, names);
  const encoder = new TextEncoder();
  const file = (name: string, text: string): ZipEntry => ({ name: `${folder}/${name}`, bytes: encoder.encode(text) });
  return [
    file("metainfo.plist", plist({ creator: "com.fontbend", formatVersion: 3 })),
    file("fontinfo.plist", plist(fontInfo(tables))),
    file("layercontents.plist", plist([["public.default", "glyphs"]])),
    file("lib.plist", plist({ "public.glyphOrder": names, ...colours(tables, names) })),
    ...(Object.keys(groups).length ? [file("groups.plist", plist(groups))] : []),
    ...(Object.keys(pairs).length ? [file("kerning.plist", plist(pairs))] : []),
    file("glyphs/contents.plist", plist(Object.fromEntries(names.map((n, i) => [n, files[i]!])))),
    ...names.map((_, g) => file(`glyphs/${files[g]!}`, glif(tables, g, names, widths[g]!, chars[g]!.sort((a, b) => a - b), byHand.get(g) ?? null))),
  ];
}

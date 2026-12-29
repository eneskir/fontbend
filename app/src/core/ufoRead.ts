/** A UFO (versions 1 to 3), the open folder format font editors share, read into a font source (core/source). */
import type { Drawn } from "./curves";
import type { SourceFont, SourceGlyph, SourcePart } from "./source";
import type { Pt } from "./svg";

export type Files = ReadonlyMap<string, Uint8Array>;
type Node = { readonly tag: string; readonly attrs: Readonly<Record<string, string>>; readonly children: Node[]; text: string };

const ENTITY: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
  const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : -1;
  return code >= 0 ? (code <= 0x10ffff ? String.fromCodePoint(code) : "") : ENTITY[name ?? ""] ?? all;
});

/** The XML's outermost element. Only the entities every XML file has are known, so a file can't grow by its own. */
export function parseXml(text: string): Node {
  const root: Node = { tag: "", attrs: {}, children: [], text: "" }, open = [root];
  const parts = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\/([\w.:-]+)\s*>|<([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const [, cdata, close, tag, attrs, empty, chars] of text.matchAll(parts)) {
    const top = open.at(-1)!;
    if (cdata !== undefined) top.text += cdata;
    else if (chars !== undefined) top.text += plain(chars);
    else if (close !== undefined) { if (open.length < 2 || open.pop()!.tag !== close) throw new Error(`XML: </${close}> closes nothing`); }
    else if (tag !== undefined) {
      const node: Node = { tag, attrs: Object.fromEntries([...(attrs ?? "").matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1]!, plain(m[2] ?? m[3] ?? "")])), children: [], text: "" };
      top.children.push(node);
      if (!empty) open.push(node);
    }
  }
  if (open.length !== 1 || !root.children[0]) throw new Error("XML: cut short");
  return root.children[0];
}

export type Value = string | number | boolean | readonly Value[] | { readonly [key: string]: Value };
const isDict = (v: Value | undefined): v is { readonly [key: string]: Value } => typeof v === "object" && !Array.isArray(v);

/** A property list's value. */
export function parsePlist(text: string): Value {
  const read = (n: Node): Value => {
    if (n.tag === "dict") return Object.fromEntries(n.children.flatMap((k, i) => (k.tag === "key" && n.children[i + 1] ? [[k.text, read(n.children[i + 1]!)] as const] : [])));
    if (n.tag === "array") return n.children.map(read);
    if (n.tag === "integer" || n.tag === "real") return Number(n.text);
    return n.tag === "true" ? true : n.tag === "false" ? false : n.text;
  };
  const root = parseXml(text);
  if (root.tag !== "plist" || !root.children[0]) throw new Error("not a property list");
  return read(root.children[0]);
}

/** A point of a source's contour: how the line or curve that ends there runs, or null off the curve. */
export type SourcePoint = Pt & { readonly type: "move" | "line" | "curve" | "qcurve" | null };

/** A contour from its points, each segment told by the point it ends at; null for a lone point, which marks a place and draws nothing. */
export function contourOf(points: readonly SourcePoint[]): Drawn | null {
  if (points.length < 2) return null;
  const middle = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const first = points[0]!.type === "move" ? 0 : points.findIndex((p) => p.type !== null);
  // TrueType contours may have no point on the curve at all; one lies halfway between any two.
  const start: SourcePoint = first < 0 ? { ...middle(points.at(-1)!, points[0]!), type: "qcurve" } : points[first]!;
  const rest = first < 0 ? [...points, start] : [...points.slice(first + 1), ...points.slice(0, first), ...(start.type === "move" ? [] : [start])];
  const segs: Drawn["segs"] = [];
  let off: Pt[] = [];
  for (const p of rest) {
    const to = { x: p.x, y: p.y };
    if (p.type === null) { off.push(to); continue; }
    if (!off.length || p.type === "line" || p.type === "move") segs.push({ to });
    else if (p.type === "curve" && off.length === 2) segs.push({ a: off[0]!, b: off[1]!, to });
    else if (p.type === "curve" && off.length > 2) throw new Error("a curve with more than two handles");
    else segs.push({ c: off, to });
    off = [];
  }
  return { start: { x: start.x, y: start.y }, segs };
}

function readGlif(text: string, name: string): SourceGlyph {
  const root = parseXml(text), find = (tag: string) => root.children.find((c) => c.tag === tag);
  const num = (n: Node | undefined, key: string, usual: number) => { const v = Number(n?.attrs[key] ?? usual); if (!Number.isFinite(v)) throw new Error(`${name}: ${key} is not a number`); return v; };
  const contours: Drawn[] = [], parts: SourcePart[] = [];
  for (const c of find("outline")?.children ?? []) {
    if (c.tag === "component" && c.attrs.base) parts.push({ base: c.attrs.base, m: [num(c, "xScale", 1), num(c, "xyScale", 0), num(c, "yxScale", 0), num(c, "yScale", 1), num(c, "xOffset", 0), num(c, "yOffset", 0)] });
    if (c.tag !== "contour") continue;
    const type = (t: string | undefined): SourcePoint["type"] => (t === "move" || t === "line" || t === "curve" || t === "qcurve" ? t : null);
    const drawn = contourOf(c.children.filter((p) => p.tag === "point").map((p) => ({ x: num(p, "x", 0), y: num(p, "y", 0), type: type(p.attrs.type) })));
    if (drawn) contours.push(drawn);
  }
  return { name, chars: root.children.flatMap((c) => (c.tag === "unicode" && /^[0-9a-f]{1,6}$/i.test(c.attrs.hex ?? "") ? [parseInt(c.attrs.hex!, 16)] : [])), width: num(find("advance"), "width", 0), contours, parts };
}

/** Name numbers and the fontinfo keys that hold them, UFO 3's first and UFO 1's after. */
const NAMES: readonly (readonly [number, ...string[]])[] = [[0, "copyright"], [7, "trademark"], [8, "openTypeNameManufacturer", "vendorURL"], [9, "openTypeNameDesigner", "designer"], [10, "openTypeNameDescription"],
  [11, "openTypeNameManufacturerURL"], [12, "openTypeNameDesignerURL", "designerURL"], [13, "openTypeNameLicense", "license"], [14, "openTypeNameLicenseURL", "licenseURL"]];

/** The folders in `files` that are UFOs, by path ("Sources/MySans-Bold.ufo/", or "" for the files themselves). */
export const ufoFolders = (files: Files): string[] =>
  [...files.keys()].filter((f) => /(^|\/)metainfo\.plist$/.test(f) && !f.startsWith("__MACOSX/")).map((f) => f.slice(0, -"metainfo.plist".length)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));

/** The UFO in the folder `at`, its main layer. `features` is whether it has feature code, which is not read. */
export function readUfo(files: Files, at: string): { source: SourceFont; features: boolean } {
  const decoder = new TextDecoder(), text = (name: string) => { const f = files.get(at + name); return f ? decoder.decode(f) : null; };
  const dict = (name: string) => { const t = text(name), v = t === null ? {} : parsePlist(t); return isDict(v) ? v : {}; };
  const info = dict("fontinfo.plist"), contents = text("glyphs/contents.plist");
  if (contents === null) throw new Error("a UFO without glyphs");
  const list = parsePlist(contents), lib = dict("lib.plist");
  if (!isDict(list)) throw new Error("a UFO without a glyph list");
  const skip = new Set(Array.isArray(lib["public.skipExportGlyphs"]) ? (lib["public.skipExportGlyphs"] as readonly Value[]) : []);
  const order = Array.isArray(lib["public.glyphOrder"]) ? (lib["public.glyphOrder"] as readonly Value[]).map(String) : [];
  const names = [...new Set([...order.filter((n) => n in list), ...Object.keys(list)])];
  const all = names.map((name) => {
    const glif = text(`glyphs/${String(list[name])}`);
    if (glif === null) throw new Error(`the glyph ${name} is missing`);
    return readGlif(glif, name);
  });
  // Glyphs kept out of the font stay only where they are parts of others, without a character of their own.
  const named = new Map(all.map((g) => [g.name, g])), used = new Set<string>();
  const use = (name: string) => { if (used.has(name)) return; used.add(name); for (const p of named.get(name)?.parts ?? []) use(p.base); };
  for (const g of all) if (!skip.has(g.name)) use(g.name);
  const glyphs = all.filter((g) => used.has(g.name)).map((g) => (skip.has(g.name) ? { ...g, chars: [] } : g));

  const num = (key: string) => (typeof info[key] === "number" && Number.isFinite(info[key]) ? info[key] : null), str = (...keys: string[]) => keys.map((k) => info[k]).find((v): v is string => typeof v === "string" && v !== "") ?? "";
  const em = num("unitsPerEm") ?? 1000, groups = dict("groups.plist"), first = new Map<string, string[]>(), second = new Map<string, string[]>(), pairs: [string, string, number][] = [];
  const members = (name: string) => { const g = groups[name]; return Array.isArray(g) ? g.map(String) : null; };
  for (const [a, row] of Object.entries(dict("kerning.plist"))) {
    if (!isDict(row)) continue;
    // A name is a group where one has it, as UFO 1 and 2 leave open.
    const left = a in list ? null : members(a);
    if (left) first.set(a, left);
    for (const [b, room] of Object.entries(row)) {
      const right = b in list ? null : members(b);
      if (right) second.set(b, right);
      if (typeof room === "number" && (left || a in list) && (right || b in list)) pairs.push([a, b, room]);
    }
  }
  const styleMap = str("styleMapStyleName"), allowed = info.openTypeOS2Type;
  return {
    features: /(^|[;}])\s*(feature|lookup|include)\b/m.test((text("features.fea") ?? "").replace(/#.*/g, "")),
    source: {
      family: str("openTypeNamePreferredFamilyName", "familyName"), style: str("openTypeNamePreferredSubfamilyName", "styleName"), em,
      ascender: num("openTypeHheaAscender") ?? num("ascender") ?? em * 0.8, descender: num("openTypeHheaDescender") ?? num("descender") ?? -em * 0.2, lineGap: num("openTypeHheaLineGap") ?? 0,
      xHeight: num("xHeight"), capHeight: num("capHeight"), weight: num("openTypeOS2WeightClass") ?? (/bold/.test(styleMap) ? 700 : 400), italicAngle: num("italicAngle") ?? 0,
      italic: /italic/.test(styleMap) || (num("italicAngle") ?? 0) !== 0, widthClass: num("openTypeOS2WidthClass") ?? 5,
      fsType: Array.isArray(allowed) ? allowed.reduce<number>((all, bit) => (typeof bit === "number" && bit >= 0 && bit < 16 ? all | (1 << bit) : all), 0) : 0,
      fixedPitch: info.postscriptIsFixedPitch === true, underline: { at: num("postscriptUnderlinePosition"), thick: num("postscriptUnderlineThickness") },
      version: `${num("versionMajor") ?? 1}.${String(num("versionMinor") ?? 0).padStart(3, "0")}`,
      names: new Map(NAMES.map(([id, ...keys]) => [id, str(...keys)])), glyphs, kerning: { first, second, pairs },
    },
  };
}

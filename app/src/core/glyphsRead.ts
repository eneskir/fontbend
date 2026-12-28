/** A Glyphs file (format 2 or 3), read into a font source (core/source): one of its masters, the regular one where there is one. */
import type { Drawn } from "./curves";
import type { SourceFont, SourceGlyph, SourcePart } from "./source";
import { contourOf, type SourcePoint } from "./ufoRead";

type Value = string | readonly Value[] | Dict;
type Dict = { readonly [key: string]: Value };
const isDict = (v: Value | undefined): v is Dict => typeof v === "object" && !Array.isArray(v);
const listOf = (v: Value | undefined): readonly Value[] => (Array.isArray(v) ? v as readonly Value[] : []);
const dicts = (v: Value | undefined): Dict[] => listOf(v).filter(isDict);
const textOf = (v: Value | undefined): string => (typeof v === "string" ? v : "");
const numOf = (v: Value | undefined): number | null => (typeof v === "string" && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

const BACKSLASH = String.fromCharCode(92);
const ESCAPED: Readonly<Record<string, string>> = { n: "\n", t: "\t", r: "\r" };

/** The older property list NeXT made, in which Glyphs keeps its files: every value a text, a list or a dictionary. */
export function parseOpenStep(text: string): Value {
  let at = 0;
  const fail = (): never => { throw new Error(`a Glyphs file that breaks off at ${at}`); };
  const skip = () => {
    for (;;) {
      while (at < text.length && text.charCodeAt(at) <= 32) at++;
      if (text.startsWith("//", at)) { const end = text.indexOf("\n", at); at = end < 0 ? text.length : end; }
      else if (text.startsWith("/*", at)) { const end = text.indexOf("*/", at); at = end < 0 ? text.length : end + 2; }
      else return;
    }
  };
  const take = (c: string) => { skip(); if (text[at] !== c) fail(); at++; };
  const quoted = (): string => {
    let out = "";
    for (at++; text[at] !== '"'; at++) {
      if (at >= text.length) fail();
      if (text[at] !== BACKSLASH) { out += text[at]; continue; }
      const code = /^U([0-9a-f]{4})/i.exec(text.slice(at + 1, at + 6)), octal = /^[0-7]{3}/.exec(text.slice(at + 1, at + 4));
      if (code) { out += String.fromCharCode(parseInt(code[1]!, 16)); at += 5; }
      else if (octal) { out += String.fromCharCode(parseInt(octal[0], 8)); at += 3; }
      else { at++; out += ESCAPED[text[at]!] ?? text[at] ?? ""; }
    }
    at++;
    return out;
  };
  const word = (): string => {
    skip();
    if (text[at] === '"') return quoted();
    const from = at;
    while (at < text.length && !/[\s;,=(){}"]/.test(text[at]!)) at++;
    if (at === from) fail();
    return text.slice(from, at);
  };
  const value = (depth: number): Value => {
    if (depth > 100) fail();
    skip();
    if (text[at] === "{") {
      const out: Record<string, Value> = Object.create(null) as Record<string, Value>;
      for (at++, skip(); text[at] !== "}"; skip()) { const key = word(); take("="); out[key] = value(depth + 1); take(";"); }
      at++;
      return out;
    }
    if (text[at] === "(") {
      const out: Value[] = [];
      for (at++, skip(); text[at] !== ")"; skip()) { out.push(value(depth + 1)); skip(); if (text[at] === ",") at++; else if (text[at] !== ")") fail(); }
      at++;
      return out;
    }
    if (text[at] === "<") { const from = at; at = text.indexOf(">", at) + 1; if (!at) fail(); return text.slice(from, at); }
    return word();
  };
  const root = value(0);
  skip();
  if (at < text.length) fail();
  return root;
}

/** Whether the text may be a Glyphs file: a dictionary, whose keys may come in any order, after a comment or none. */
export const isGlyphs = (text: string): boolean => /^(?:\s|\/\/.*\n|\/\*[^]*?\*\/)*\{(?:\s|\/\/.*\n|\/\*[^]*?\*\/)*(?:"[^"]*"|[\w.]+)\s*=/.test(text.slice(0, 400));

const WEIGHTS: readonly (readonly [RegExp, number])[] = [[/thin|hairline/i, 100], [/(extra|ultra)\s*light/i, 200], [/light/i, 300], [/(semi|demi)\s*bold/i, 600], [/(extra|ultra)\s*bold/i, 800], [/bold/i, 700], [/black|heavy/i, 900], [/medium/i, 500]];

const POINT: Readonly<Record<string, SourcePoint["type"]>> = { line: "line", l: "line", curve: "curve", c: "curve", qcurve: "qcurve", q: "qcurve", offcurve: null, o: null };
/** A node: `"10 20 LINE SMOOTH"` in format 2, `(10,20,ls)` in format 3. */
function pointOf(node: Value, glyph: string): SourcePoint {
  const [x, y, kind = ""] = typeof node === "string" ? node.split(" ") : listOf(node).slice(0, 3).map(textOf), name = kind.toLowerCase().replace(/^([lcoq])s$/, "$1");
  if (!(name in POINT) || numOf(x) === null || numOf(y) === null) throw new Error(`${glyph}: a point Fontbend can't read`);
  return { x: Number(x), y: Number(y), type: POINT[name]! };
}

function partOf(c: Dict): SourcePart {
  const base = textOf(c.ref) || textOf(c.name), numbers = (textOf(c.transform).match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number);
  if (numbers.length === 6) return { base, m: numbers as unknown as SourcePart["m"] };
  const pair = (v: Value | undefined, usual: number) => { const [a, b] = listOf(v); return [numOf(a) ?? usual, numOf(b) ?? usual] as const; };
  const [x, y] = pair(c.pos, 0), [sx, sy] = pair(c.scale, 1), [lean] = pair(c.slant, 0), turn = ((numOf(c.angle) ?? 0) * Math.PI) / 180;
  const cos = Math.round(Math.cos(turn) * 1e9) / 1e9, sin = Math.round(Math.sin(turn) * 1e9) / 1e9, k = Math.tan((lean * Math.PI) / 180) * sy;
  return { base, m: [sx * cos, sx * sin, k * cos - sy * sin, k * sin + sy * cos, x, y] };
}

/** Name numbers, and what format 3 and format 2 call them. */
const NAMES: readonly (readonly [number, string, string])[] = [[0, "copyrights", "copyright"], [7, "trademarks", "trademark"], [8, "manufacturers", "manufacturer"], [9, "designers", "designer"], [10, "descriptions", "description"],
  [11, "manufacturerURL", "manufacturerURL"], [12, "designerURL", "designerURL"], [13, "licenses", "license"], [14, "licenseURL", "licenseURL"]];

/** The Glyphs file's source. `masters` is how many it has; `features` whether it has feature code, which is not read. */
export function readGlyphs(text: string): { source: SourceFont; masters: number; features: boolean } {
  const font = parseOpenStep(text);
  if (!isDict(font)) throw new Error("not a Glyphs file");
  const three = Number(textOf(font[".formatVersion"]) || 2) >= 3, masters = dicts(font.fontMaster);
  const styleOf = (m: Dict) => textOf(m.name) || [m.width, m.weight, m.custom].map(textOf).filter((s) => s && s !== "Regular").join(" ") || "Regular";
  const master = masters.find((m) => /^(regular|roman|book|normal)$/i.test(styleOf(m))) ?? masters[0];
  if (!master) throw new Error("a Glyphs file without a master");
  const id = textOf(master.id), style = styleOf(master);

  const custom = (d: Dict, name: string) => dicts(d.customParameters).find((p) => textOf(p.name) === name)?.value;
  const metric = (type: string, old: string) => {
    const at = dicts(font.metrics).findIndex((m) => textOf(m.type) === type);
    return numOf(master[old]) ?? (at < 0 ? null : numOf(dicts(master.metricValues)[at]?.pos) ?? 0);
  };
  const said = (plural: string, single: string): string => {
    const p = dicts(font.properties).find((x) => textOf(x.key) === plural), values = dicts(p?.values);
    return textOf(p?.value) || textOf((values.find((v) => /^(dflt|ENG)$/.test(textOf(v.language))) ?? values[0])?.value) || textOf(font[single]) || textOf(custom(font, single));
  };

  const groups = { first: new Map<string, string[]>(), second: new Map<string, string[]>() };
  const glyphs = dicts(font.glyphs).flatMap((g): SourceGlyph[] => {
    const name = textOf(g.glyphname), layer = dicts(g.layers).find((l) => textOf(l.layerId) === id);
    if (!name || !layer) return [];
    const join = (side: Map<string, string[]>, group: string, prefix: string) => { if (group) side.set(prefix + group, [...(side.get(prefix + group) ?? []), name]); };
    join(groups.first, textOf(g.kernRight) || textOf(g.rightKerningGroup), "@MMK_L_");
    join(groups.second, textOf(g.kernLeft) || textOf(g.leftKerningGroup), "@MMK_R_");
    const shapes = [...dicts(layer.shapes), ...dicts(layer.paths), ...dicts(layer.components)];
    const contours = shapes.filter((s) => "nodes" in s).map((s) => contourOf(listOf(s.nodes).map((n) => pointOf(n, name)))).filter((c): c is Drawn => c !== null);
    const codes = Array.isArray(g.unicode) ? listOf(g.unicode).map(textOf) : textOf(g.unicode).split(",");
    return [{ name, width: numOf(layer.width) ?? 600, contours, parts: shapes.filter((s) => "ref" in s || ("name" in s && !("nodes" in s))).map(partOf),
      // Glyphs kept out of the font may still be parts of others, so they stay, without a character of their own.
      chars: textOf(g.export) === "0" ? [] : codes.filter((c) => (three ? /^\d{1,7}$/ : /^[0-9a-f]{4,6}$/i).test(c)).map((c) => parseInt(c, three ? 10 : 16)) }];
  });

  const kerning = [font.kerningLTR, font.kerning].map((k) => (isDict(k) ? k[id] : undefined)).find(isDict) ?? {}, pairs: [string, string, number][] = [];
  for (const [a, row] of Object.entries(kerning)) for (const [b, room] of Object.entries(isDict(row) ? row : {})) {
    const n = numOf(room);
    if (n !== null && (!a.startsWith("@") || groups.first.has(a)) && (!b.startsWith("@") || groups.second.has(b))) pairs.push([a, b, n]);
  }

  const em = numOf(font.unitsPerEm) ?? 1000, code = (key: string) => dicts(font[key]).some((f) => textOf(f.code).trim() !== "" && textOf(f.disabled) !== "1");
  return {
    masters: masters.length, features: code("features") || dicts(font.featurePrefixes).some((f) => textOf(f.disabled) !== "1" && /(^|[;}])\s*(feature|lookup|include)\b/m.test(textOf(f.code).replace(/#.*/g, ""))),
    source: {
      family: textOf(font.familyName), style, em, ascender: numOf(custom(master, "hheaAscender")) ?? metric("ascender", "ascender") ?? em * 0.8, descender: numOf(custom(master, "hheaDescender")) ?? metric("descender", "descender") ?? -em * 0.2,
      lineGap: numOf(custom(master, "hheaLineGap")) ?? 0, xHeight: metric("x-height", "xHeight"), capHeight: metric("cap height", "capHeight"), weight: WEIGHTS.find(([re]) => re.test(style))?.[1] ?? 400,
      // Glyphs counts a lean to the right above zero, fonts below it.
      italicAngle: -(metric("italic angle", "italicAngle") ?? 0) || 0, version: `${numOf(font.versionMajor) ?? 1}.${String(numOf(font.versionMinor) ?? 0).padStart(3, "0")}`,
      names: new Map(NAMES.map(([n, plural, single]) => [n, said(plural, single)])), glyphs, kerning: { ...groups, pairs },
    },
  };
}

/**
 * How tall the letters stand: capitals (YTUC), small letters (YTLC), the parts of small letters above them (YTAS) and
 * below the line (YTDE), each in percent of the font's own, on axes Fontbend adds where a font has none. The baseline
 * stays. A letter's level strokes keep their thickness and move whole; the white between them, and upright and slanted
 * strokes, take the change up. Widths, figures and signs stay as they are.
 *
 * Drawn at every master of the font (masters.ts), whose own heights and strokes count there. Of the axes Fontbend
 * added before, only a Weight makes masters: what Serifs and Softness do to a letter is added to these as it is.
 */
import { HEIGHT_AXES } from "./axis";
import { glyphMap } from "./cmap";
import { flatten } from "./flatten";
import { glyphData, outline, rings, type Glyph } from "./glyf";
import { coverage, readGsub, readLigatures, singleTarget, type Gsub } from "./gsub";
import { sharedPeaks, writeGvar, type Written } from "./gvar";
import { rewriteLayout } from "./layout";
import { endTuples, type Drawing } from "./masters";
import { STRAIGHT, advanceOffset, fvarTags, grown, lsbOffset, withNewAxes, writeGlyphs } from "./newaxes";
import { inkRuns, polygons } from "./polygons";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple, fullDeltas, pointCount, readSource, XY_VALUES, type Source } from "./transform";
import { deltasFor, outlineAt, readTuples, type Tuple } from "./variation";
import type { Span } from "./varstore";

/** Where a master's letters reach: the tops of x, H and d, and the foot of p. */
type Reach = { readonly small: number; readonly capital: number; readonly tall: number; readonly deep: number };
type Tag = (typeof HEIGHT_AXES)[number]["tag"];
/** What a glyph is drawn as: a capital, or a small letter, with whether its stem goes below the line. */
type Role = { readonly capital: boolean; readonly deep: boolean };
/** A height's new place: heights in rising order, each with how far it moves; between two the move goes over evenly. */
type Moves = readonly (readonly [y: number, by: number])[];

/** The letters whose own strokes go below the line, by the letter under their accents; a cedilla or a tail under any other stays. */
const DEEP = new Set("gjȷpqyþŋɡɣβγζηξρςφχψμруфцщџјђћқңҳһ");
/** Glyphs these features bring are small capitals or raised figures, which keep their size. */
const SMALL = new Set(["smcp", "c2sc", "pcap", "c2pc", "unic", "sups", "subs", "sinf", "ordn", "numr", "dnom"]);

const LETTER = /\p{Lu}|\p{Ll}/u;
const COLUMNS = 14; // where a letter is cut from top to foot to find its level strokes
const LEVEL = 0.4; // how much a level stroke's edges may rise for each unit to the side
const THICK = 0.42; // of the letter's height at most, a level stroke's thickness
const WHITE = 0.4; // of itself at least, what is left of the white in a letter made lower, before its strokes give way
const NEAR = 0.1; // of a letter's height, how far from its top or foot an accent still goes with that end
const ASCENDS = 0.9, REACHES = 0.6; // of the way from x to d, how far up a letter with an ascender goes, and one that only reaches over the others, as t

/** The font with the height axes it lacks. `tags`: the axes wanted; `added`: those Fontbend drew before that make no masters. */
export function heights(font: Uint8Array, tags: readonly string[], added: readonly string[]): Uint8Array {
  const tables = apart(readTables(font)), fvar = tables.get("fvar"), gvar = tables.get("gvar"), cmap = tables.get("cmap");
  if (!fvar || !gvar || !cmap) return font;
  const had = fvarTags(fvar), axes = HEIGHT_AXES.filter((a) => tags.includes(a.tag) && !had.includes(a.tag));
  if (!axes.length) return font;
  const maxp = tables.get("maxp")!, hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), old = had.length, total = old + axes.length;
  const count = view(maxp).getUint16(4), skipped = had.flatMap((t, k) => (added.includes(t) ? [k] : []));
  const sources = Array.from({ length: count }, (_, g) => readSource(glyphData(tables, g)));
  const map = glyphMap(cmap), reach = reachOf(tables, sources, map), roles = rolesOf(tables, sources, map, reach([]));
  const post = tables.get("post"), lean = post ? Math.tan((-view(post).getInt32(4) / 65536) * (Math.PI / 180)) : 0;

  const glyphs = sources.map((source, g): Written[] => {
    const tuples = readTuples(gvar, g, pointCount(source) + 4);
    const kept = tuples.map((t) => ({ ...t, peak: grown(t.peak, total), start: grown(t.start, total), end: grown(t.end, total) }));
    const role = roles.get(g);
    if (!role || source.kind === "empty") return kept;
    const own = tuples.filter((t) => skipped.every((k) => t.peak[k] === 0));
    const left = view(glyphData(tables, g)!).getInt16(2) - hmtx.getInt16(lsbOffset(hhea, g)), frame = { left, right: left + hmtx.getUint16(advanceOffset(hhea, g)) };
    // A part's place in a composite varies as a point does.
    const drawn: Glyph = source.kind === "simple" ? source.glyph : { points: source.parts.map((p) => ({ x: p.dx, y: p.dy, on: true })), ends: [source.parts.length - 1] };
    const full = source.kind === "simple" ? own : own.map((t): Tuple => { const [dx, dy] = fullDeltas(t, source); return { ...t, points: null, dx, dy }; });
    const seen = looks(role);
    return [...kept, ...axes.flatMap((a, k) => ([[1, a.max], [-1, a.min]] as const).flatMap(([sign, end]) => {
      const draw = source.kind === "simple" ? letter(a.tag, role, end / a.default, reach, seen, lean) : placed(a.tag, role, end / a.default, reach, tables, source, lean);
      return draw && !still(draw(drawn, frame, []), drawn) ? endTuples(drawn, full, draw, { axis: old + k, total, sign }, frame) : [];
    }))];
  });

  const out = withNewAxes(tables, axes, axes.map(() => STRAIGHT));
  out.set("gvar", writeGvar(total, sharedPeaks(gvar).map((p) => grown(p, total)), glyphs));
  const ends = endsOf(out, old, new Set(roles.keys()));
  for (const [tag, data] of rewriteLayout(tables, (store) => ({
    point: (x, _y, xr) => ({ x, xr }),
    move: (x, _y, xr) => ({ x, xr }),
    format: (f) => f,
    caret: null,
    base(gid, y, yr) {
      const letter = ends(gid);
      if (!store || !letter) return yr;
      // An accent at or near an end of a letter goes with that end, one on its body with the part it sits on.
      const { foot, top, moves } = letter, up = top > foot ? Math.min(1, Math.max(0, ((y - foot) / (top - foot) - NEAR) / (1 - 2 * NEAR))) : 1, row = store.row(yr);
      for (const m of moves) {
        const region = store.region(m.spans);
        row.set(region, (row.get(region) ?? 0) + m.foot + (m.top - m.foot) * up);
      }
      return store.item(row);
    },
  }), axes.length)) out.set(tag, data);
  return writeFont(font, out);
}

type Ends = { readonly foot: number; readonly top: number; readonly moves: readonly { readonly spans: readonly Span[]; readonly foot: number; readonly top: number }[] };

/** A letter's foot and top, and how far each goes on the axes from `old` on; null for a glyph that is no letter or stays. */
function endsOf(tables: Map<string, Uint8Array>, old: number, letters: ReadonlySet<number>): (gid: number) => Ends | null {
  const gvar = tables.get("gvar")!, known = new Map<number, Ends | null>();
  const read = (gid: number): Ends | null => {
    const f = letters.has(gid) ? flatten(tables, gvar, gid) : null;
    if (!f?.glyph.points.length) return null;
    const ys = f.glyph.points.map((p) => p.y), foot = Math.min(...ys), top = Math.max(...ys), at = [ys.indexOf(foot), ys.indexOf(top)] as const;
    const moves = f.tuples.filter((t) => t.peak.some((p, k) => k >= old && p !== 0)).flatMap((t) => {
      const [, dy] = deltasFor(t, f.glyph), by = { foot: dy[at[0]]!, top: dy[at[1]]! };
      return by.foot || by.top ? [{ ...by, spans: t.peak.map((p, k): Span => [t.start?.[k] ?? Math.min(p, 0), p, t.end?.[k] ?? Math.max(p, 0)]) }] : [];
    });
    return moves.length ? { foot, top, moves } : null;
  };
  return (gid) => {
    if (!known.has(gid)) known.set(gid, read(gid));
    return known.get(gid)!;
  };
}

/** The tables with an outline of its own for each letter that borrows a figure's, as Cyrillic З may from 3, so that the letter moves and the figure stays. */
function apart(tables: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const gvar = tables.get("gvar"), cmap = tables.get("cmap"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx");
  if (!gvar || !cmap || !hhea || !hmtx) return tables;
  const map = glyphMap(cmap), figures = new Set([...map].filter(([c]) => /\p{N}/u.test(String.fromCodePoint(c))).map(([, g]) => g));
  const own = new Map([...map].flatMap(([c, g]) => {
    const s = LETTER.test(String.fromCodePoint(c)) && !figures.has(g) ? readSource(glyphData(tables, g)) : null;
    const f = s?.kind === "composite" && s.parts.some((p) => figures.has(p.gid)) ? flatten(tables, gvar, g) : null;
    return f ? [[g, f] as const] : [];
  }));
  if (!own.size) return tables;
  const out = new Map(tables), count = view(tables.get("maxp")!).getUint16(4), shared = sharedPeaks(gvar);
  writeGlyphs(tables, out, new Map([...own].map(([g, f]) => {
    const data = encodeSimple(f.glyph, true), origin = view(glyphData(tables, g)!).getInt16(2) - view(hmtx).getInt16(lsbOffset(hhea, g));
    return [g, { data, lsb: view(data).getInt16(2) - origin }];
  })));
  out.set("gvar", writeGvar(view(gvar).getUint16(4), shared, Array.from({ length: count }, (_, g) => own.get(g)?.tuples ?? readTuples(gvar, g, pointCount(readSource(glyphData(tables, g))) + 4))));
  return out;
}

const still = (to: readonly { readonly x: number; readonly y: number }[], from: Glyph) => to.every((p, i) => p.x === from.points[i]!.x && p.y === from.points[i]!.y);

/** Where the font's letters reach at a master's coordinates. */
function reachOf(tables: Map<string, Uint8Array>, sources: readonly Source[], map: ReadonlyMap<number, number>): (coords: readonly number[]) => Reach {
  const gvar = tables.get("gvar")!, em = view(tables.get("head")!).getUint16(18);
  const tall = (chars: string, most: 1 | -1, none: number) => {
    const g = [...chars].map((c) => map.get(c.codePointAt(0)!)).find((id) => id !== undefined && sources[id]?.kind === "simple"), source = g === undefined ? null : sources[g]!;
    if (g === undefined || source?.kind !== "simple") return () => none;
    const tuples = readTuples(gvar, g, source.glyph.points.length + 4);
    return (coords: readonly number[]) => {
      const ys = (coords.length ? outlineAt(source.glyph, tuples, coords) : source.glyph).points.map((p) => p.y);
      return most > 0 ? Math.max(...ys) : Math.min(...ys);
    };
  };
  const x = tall("xzvn", 1, em * 0.5), H = tall("HIET", 1, em * 0.7), d = tall("dlbh", 1, em * 0.75), p = tall("pqyg", -1, -em * 0.2), known = new Map<string, Reach>();
  return (coords) => {
    const key = coords.join(), was = known.get(key);
    if (was) return was;
    const made = { small: x(coords), capital: H(coords), tall: d(coords), deep: p(coords) };
    known.set(key, made);
    return made;
  };
}

/** What each glyph is drawn as: by its character, else by the glyph it stands in for, else by the letter it is a part of. */
function rolesOf(tables: Map<string, Uint8Array>, sources: readonly Source[], map: ReadonlyMap<number, number>, at: Reach): Map<number, Role> {
  const roles = new Map<number, Role>();
  for (const [code, g] of map) {
    const c = String.fromCodePoint(code);
    if (!/[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Armenian}]/u.test(c) || !LETTER.test(c)) continue;
    const capital = /\p{Lu}/u.test(c), base = c.normalize("NFD")[0]!;
    roles.set(g, { capital, deep: !capital && (DEEP.has(base) || c === "ƒ") });
  }
  const gsub = tables.get("GSUB");
  if (gsub) stand(readGsub(gsub), roles);
  // A part no text asks for by itself, such as a stem two letters share.
  for (let more = true; more;) {
    more = false;
    for (const [g, role] of [...roles]) {
      const source = sources[g];
      if (source?.kind !== "composite") continue;
      for (const p of source.parts) {
        const o = roles.has(p.gid) ? null : outline(tables, p.gid);
        if (!o?.points.length) continue;
        // An accent stands over the letter, in it (Ŀ), or under the line.
        const ys = o.points.map((q) => q.y + p.dy), tall = role.capital ? at.capital : at.small;
        if (Math.min(...ys) > tall * 0.2 || Math.max(...ys) < tall / 2) continue;
        roles.set(p.gid, role);
        more = true;
      }
    }
  }
  return roles;
}

/** Gives the glyphs a rule puts in the place of letters what those letters are. */
function stand(g: Gsub, roles: Map<number, Role>): void {
  const v = view(g.bytes), small = new Set(g.features.filter((f) => SMALL.has(f.tag)).flatMap((f) => f.lookups));
  for (let more = true; more;) {
    more = false;
    const give = (from: number, to: number) => { const role = roles.get(from); if (role && !roles.has(to)) { roles.set(to, role); more = true; } };
    g.lookups.forEach((l, i) => {
      if (small.has(i) || !("at" in l)) return;
      if (l.type === 1) for (const at of l.at) coverage(v, at + v.getUint16(at + 2)).forEach((from, k) => give(from, singleTarget(v, at, from, k)));
      if (l.type === 4) for (const at of l.at) for (const { glyph, parts } of readLigatures(v, at)) if (parts.every((p) => roles.get(p)?.capital === roles.get(parts[0]!)?.capital)) give(parts[0]!, glyph);
    });
  }
}

/** What the moves need to know of a glyph at a master, read once there for all axes. */
type Look = { readonly top: number; readonly foot: number; readonly body: number; readonly strokes: readonly (readonly [number, number])[] };
function looks(role: Role): (glyph: Glyph, at: Reach, coords: readonly number[]) => Look {
  const known = new Map<string, Look>();
  return (glyph, at, coords) => {
    const key = coords.join(), was = known.get(key);
    if (was) return was;
    const ys = glyph.points.map((p) => p.y);
    const made = { top: Math.max(...ys), foot: Math.min(...ys), body: body(glyph, at.small), strokes: levels(glyph, (role.capital ? at.capital : at.small) * THICK) };
    known.set(key, made);
    return made;
  };
}

/** How a letter of `role` moves at one end of an axis; null where the axis leaves it. */
function letter(tag: Tag, role: Role, times: number, reach: (coords: readonly number[]) => Reach, look: ReturnType<typeof looks>, lean: number): Drawing | null {
  if (role.capital !== (tag === "YTUC") || (tag === "YTDE" && !role.deep)) return null;
  return (glyph, _frame, coords = []) => {
    const at = reach(coords), { top, foot, body, strokes } = look(glyph, at, coords), over = (share: number) => body >= at.small + share * (at.tall - at.small);
    let moves: Moves = [];
    if (tag === "YTUC") moves = zone(strokes, 0, at.capital, 0, (times - 1) * at.capital);
    else if (tag === "YTLC") {
      const by = (times - 1) * at.small;
      moves = zone(strokes, 0, at.small, 0, by);
      // The ascender stays where it is, so the stretch over the small letters gives what they take.
      if (over(REACHES)) moves = [...moves, ...zone(strokes, moves.at(-1)![0], Math.max(moves.at(-1)![0], Math.min(top, at.tall)), by, 0)];
    } else if (tag === "YTAS") {
      if (!over(ASCENDS)) return glyph.points;
      const from = Math.max(at.small, ...strokes.filter(([lo, hi]) => lo <= at.small && hi >= at.small).map(([, hi]) => hi));
      moves = zone(strokes, from, Math.max(from, Math.min(top, at.tall)), 0, (times - 1) * at.tall);
    } else {
      if (foot > at.deep / 2) return glyph.points;
      moves = zone(strokes, Math.max(foot, at.deep), 0, (times - 1) * at.deep, 0);
    }
    return moved(glyph, moves, lean);
  };
}

/** How the parts of a composite of `role` move: an accent rides on its letter, which moves by itself. */
function placed(tag: Tag, role: Role, times: number, reach: (coords: readonly number[]) => Reach, tables: Map<string, Uint8Array>, source: Source & { kind: "composite" }, lean: number): Drawing | null {
  if (tag === "YTDE" || role.capital !== (tag === "YTUC")) return null;
  const at = reach([]), boxes = source.parts.map((p) => {
    const o = outline(tables, p.gid), ys = o?.points.map((q) => q.y * p.m[3] + p.dy) ?? [];
    return ys.length ? { foot: Math.min(...ys), top: Math.max(...ys) } : { foot: 0, top: 0 };
  });
  const over = (share: number) => boxes.some((b) => b.foot < at.small / 2 && b.top >= at.small + share * (at.tall - at.small));
  if ((tag === "YTLC" && over(REACHES)) || (tag === "YTAS" && !over(ASCENDS))) return null;
  const rides = source.parts.map((p, k) => (p.flags & XY_VALUES) !== 0 && (p.m[3] < 0 ? tag !== "YTAS" && boxes[k]!.foot < at.small / 2
    : tag === "YTUC" ? boxes[k]!.foot >= at.capital * 0.9 : tag === "YTLC" ? boxes[k]!.foot >= at.small * 0.95 : boxes[k]!.foot >= at.small && boxes[k]!.top >= at.tall * 0.95));
  if (!rides.some(Boolean)) return null;
  return (glyph, _frame, coords = []) => {
    const now = reach(coords), by = (times - 1) * (tag === "YTUC" ? now.capital : tag === "YTLC" ? now.small : now.tall);
    return glyph.points.map((p, k) => (rides[k] ? { x: p.x + by * lean, y: p.y + by } : p));
  };
}

/** The top of the contours that stand on the line, an accent's left out. */
function body(glyph: Glyph, small: number): number {
  return Math.max(-Infinity, ...rings(glyph).flatMap((ring) => { const ys = ring.map((i) => glyph.points[i]!.y); return Math.min(...ys) < small * 0.9 ? [Math.max(...ys)] : []; }));
}

/** Where a letter has level strokes no thicker than `thick`, foot to top, from the lowest up; those that meet are one. */
function levels(glyph: Glyph, thick: number): [number, number][] {
  const polys = polygons(glyph), xs = glyph.points.map((p) => p.x), l = Math.min(...xs), w = Math.max(...xs) - l, near = w * 0.02;
  const found: [number, number][] = [];
  for (let k = 0; k < COLUMNS; k++) {
    const x = l + ((k + 0.5) / COLUMNS) * w + 0.1, before = inkRuns(polys, x - near, "x"), after = inkRuns(polys, x + near, "x");
    for (const [lo, hi] of inkRuns(polys, x, "x")) {
      if (hi - lo > thick) continue;
      const a = before.find((r) => r[0] < hi && r[1] > lo), b = after.find((r) => r[0] < hi && r[1] > lo), most = LEVEL * 2 * near;
      if (a && b && Math.abs(a[0] - b[0]) <= most && Math.abs(a[1] - b[1]) <= most) found.push([Math.min(lo, a[0], b[0]), Math.max(hi, a[1], b[1])]);
    }
  }
  found.sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const [lo, hi] of found) {
    const last = out.at(-1);
    if (last && lo <= last[1]) last[1] = Math.max(last[1], hi); else out.push([lo, hi]);
  }
  return out;
}

/** The moves from `lo`, which goes `first`, up to `hi`, which goes `last`: whole strokes between, the white over evenly. */
function zone(strokes: readonly (readonly [number, number])[], lo: number, hi: number, first: number, last: number): Moves {
  const inside = strokes.flatMap(([a, b]): [number, number][] => (Math.min(b, hi) - Math.max(a, lo) > 0 ? [[Math.max(a, lo), Math.min(b, hi)]] : []));
  const ink = inside.reduce((n, [a, b]) => n + b - a, 0), white = hi - lo - ink, more = last - first;
  if (!(hi > lo)) return [[lo, first]];
  // The white gives first; strokes only what it lacks, or all of it where there is no white.
  const byWhite = white <= 0 ? 0 : more < 0 ? Math.max(more, -(1 - WHITE) * white) : more, byInk = more - byWhite;
  const out: [number, number][] = [[lo, first]];
  let y = lo, by = first;
  const go = (to: number, share: number) => { if (to > y) { by += share * (to - y); y = to; out.push([y, by]); } };
  for (const [a, b] of inside) { go(a, white > 0 ? byWhite / white : 0); go(b, ink > 0 ? byInk / ink : 0); }
  go(hi, white > 0 ? byWhite / white : 0);
  return out;
}

/** Every point moved up or down by its height, along the letters' lean, and smooth curves kept smooth. */
function moved(glyph: Glyph, moves: Moves, lean: number): { x: number; y: number }[] {
  const by = (y: number) => {
    if (y <= moves[0]![0]) return moves[0]![1];
    const k = moves.findIndex(([at]) => at >= y);
    if (k < 0) return moves.at(-1)![1];
    const [y0, a] = moves[k - 1]!, [y1, b] = moves[k]!;
    return a + ((y - y0) / (y1 - y0)) * (b - a);
  };
  const pts = glyph.points, to = pts.map((p) => { const d = by(p.y); return { x: p.x + d * lean, y: p.y + d }; });
  for (const ring of rings(glyph)) ring.forEach((i, k) => {
    const a = ring[(k + ring.length - 1) % ring.length]!, b = ring[(k + 1) % ring.length]!, p = pts[i]!, u = { x: p.x - pts[a]!.x, y: p.y - pts[a]!.y }, v = { x: pts[b]!.x - p.x, y: pts[b]!.y - p.y };
    if (!p.on || pts[a]!.on || pts[b]!.on) return;
    const lu = Math.hypot(u.x, u.y), lv = Math.hypot(v.x, v.y);
    if (!lu || !lv || (u.x * v.x + u.y * v.y) / (lu * lv) < 0.995) return;
    // On the line between its two handles again, as far along as it was.
    const t = lu / (lu + lv);
    to[i] = { x: to[a]!.x + t * (to[b]!.x - to[a]!.x), y: to[a]!.y + t * (to[b]!.y - to[a]!.y) };
  });
  return to;
}

/**
 * What a trained eye would say first of a font, in numbers: strokes thicker or thinner than their neighbours', an edge
 * that crosses itself, letters that miss the line, curves that bend too sharply beside a notch, points a shape doesn't need, a dot that reads as an
 * accent, letters and figures hard to tell apart, pairs that stand out. The limits are what well-made open fonts keep to, so what is told of is worth a look.
 */
import type { Segment } from "../core/glyf";
import { needed } from "../core/fewest";
import { lettersOf, type Letter } from "../core/letters";
import { examine } from "../core/doctor";
import type { Shaper } from "../core/shaper";
import { readTables, view } from "../core/sfnt";
import { edgeOf, outlineOf, type Shape } from "../core/shapes";
import { ownWay, roomBetween, unevenPairs } from "../core/uneven";

type Contours = NonNullable<Letter["ink"]>;
export type Finding = { readonly kind: "missing" | "undrawn" | "crossed" | "place" | "stroke" | "height" | "accent" | "arch" | "step" | "waist" | "gap" | "foot" | "dark" | "radius" | "points" | "dot" | "alike" | "pair" | "width"; /** The letter or letters it is about. */ readonly of: string; readonly say: string };

const CAPITALS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"], SMALL = [..."abcdefghijklmnopqrstuvwxyz"], FIGURES = [..."0123456789"], MARKS = [...".,'’-"];
/** Letters whose upright strokes are thin ones where a font has thick and thin, and those with none. */
const THIN = new Set("NMUu"), SLANTED = new Set("AVWXYvwxykzZ74");
/** Letters whose ends are round, even where a serif or a cut makes a piece of one level. */
const ROUND = new Set("CGOSQUacegors");
/** Letters with two bowls that meet at a waist. */
const WAISTED = ["B", "3", "8"];
/** How much an upright stroke may differ from those of its group, as a share. */
const STROKE = 0.16, SPINE = 0.22, LIGHT = 0.6;
/** How much thicker a level stroke may be, dots are none, and g has many. */
const LEVEL = 0.35, NO_LEVEL = new Set("gijvwxkyVWXKYM");
/** In letters of thick and thin strokes, where level ones are under this share of the upright ones, the flag of 5 and the foot of 2 are up to twice as thick as a bar. */
const HAIR = 0.65, FLAGS = 1;
/** How far a round top may go past the line a flat one stands on, and how far off a flat one may be before it reads as another height, in thousandths of an em. */
const PAST = 26, ANOTHER = 40;
/** The share of a letter's ink that may lie outside its width; the hooks of f and j do. */
const OUTSIDE = 0.45;
/** How high over the baseline a letter's foot may be. */
const FLOATS = 250;
/** An inward corner sharper than this, in degrees, is a waist; curves beside it bend no tighter than this radius, within this distance. */
const NOTCH = 75, BEND = 42, BESIDE = 60;
/** A dot whose top rises by more than this share of its width is no level one; an accent is as good as the same shape when both share this much. */
const RISES = 0.14, ALIKE = 0.5;
/** The most ink that letters and figures easily read for each other share in good fonts, regular to bold, and how much more in heavier ones. */
const MIXED = { "06": 0.89, "08": 0.845, "09": 0.88, "68": 0.845, "89": 0.815, DO: 0.91, uv: 0.72 }, HEAVY = 180, HEAVIER = 0.045;
/** Where the space under an arch may be highest, as shares of its width from the stem the arch grows out of. */
const PEAK = [0.4, 0.75] as const;
/** A letter leans where its stem moves this far sideways for each unit up; the space in it is highest further on then. */
const LEANS = 0.08, ITALIC = 0.12;
/** A step in an edge is an edge this long at most, in thousandths of an em, across two that run the same way within this many degrees. */
const STEP = [1.5, 16] as const, SAME_WAY = 25, SMOOTH = 12;
/** Two parts of a letter nearer to each other than this were meant to meet; how far a serif may hang out further on one side. */
const GAP = 6, UNEVEN = 5;
/** The most of the space around an asterisk that may be ink; the room accents keep from what stands beside them. */
const FILLED = 0.85, CLEAR = 15;
/** The most pairs named. */
const PAIRS = 12;
/** Letters whose thick stroke is no straight stem: it is measured across the way it runs, and an upright edge in them may be the end of a serif. */
const CURVED = new Set("SsCcGe2356");
/** Letters where strokes run together in many places. */
const MANY = new Set("Qg");
/** Letters that stand on a point, and how far past the line that may reach. */
const POINTED = new Set("AVWvwMN"), POINT = 16;
/** Pairs of the rarest letters are named only where they stand out by this much, in thousandths of an em. */
const RARE = /[jqx]/i, RARELY = 60;

const n = Math.round, middle = (ns: readonly number[]) => [...ns].sort((a, b) => a - b)[ns.length >> 1] ?? 0;

/** Every finding, the missing letters first. `shapes`: how a letter was drawn, for the points it takes; `tight`: its radii that had no room; `own`: letters that follow no other one. */
export function check(font: Uint8Array, shape: Shaper, shapes: Readonly<Record<string, readonly Shape[]>> = {}, tight: Tight = {}, own: readonly string[] = []): Finding[] {
  const em = view(readTables(font).get("head")!).getUint16(18), k = 1000 / em, letterAt = lettersOf(font);
  const known = new Map<string, Contours>(), wide = new Map<string, number>();
  for (const c of [...CAPITALS, ...SMALL, ...FIGURES, ...MARKS, "í", "ı"]) { const l = letterAt(c, {}); if (l?.ink.length) { known.set(c, l.ink); wide.set(c, l.advance); } }
  // Where O has small round corners, a tight curve beside a waist is one more of them.
  const square = known.has("O") && known.get("O")!.flat().some((s) => s.cx !== null && bendOf(s) < BEND * 1.5);
  const odd = unlike(wide), even = odd.length > 0 || new Set([..."imWo"].map((c) => n(wide.get(c) ?? 0))).size === 1;
  return [...missing(font), ...undrawn(shapes, own), ...odd, ...crossed(shapes), ...outside(known, wide, shapes), ...signs(known, shapes), ...strokes(known, even), ...light(known), ...levels(known), ...heights(known, shapes), ...[..."nhu"].flatMap((c) => (known.has(c) ? arch(c, known.get(c)!) : [])), ...WAISTED.flatMap((c) => (known.has(c) ? waist(c, known.get(c)!, square) : [])), ...[...known].flatMap(([c, ink]): Finding[] => { const at = step(ink); return at ? [{ kind: "step", of: c, say: `its edge has a small step at ${n(at.x)},${n(at.y)}; let the two shapes meet there in one point` }] : []; }), ...[...known].flatMap(([c, ink]) => (/[a-z0-9]/i.test(c) ? gaps(c, ink) : [])), ...feet(known), ...dark(letterAt("*", {})?.ink ?? []), ...dot(known), ...alike(known), ...radii(tight), ...points(shapes), ...pairs(font, shape, known, wide, k), ...(even ? [] : meeting(font, shape, k))];
}

/** The sizes a letter drawn into a font has to match, in the words of the help. */
export function measures(font: Uint8Array): string {
  const at = lettersOf(font), ink = (c: string) => at(c, {})?.ink ?? [], said = (what: string, v: number | null) => (v === null ? [] : [`${what} ${n(v)}`]);
  const high = (c: string) => (ink(c).length ? boxOf(ink(c)).top : null);
  return [...said("stem of H", ink("H").length ? upright(ink("H")) : null), ...said("of n", ink("n").length ? upright(ink("n")) : null), ...said("H stands", high("H")), ...said("x", high("x")), ...said("h", high("h"))].join(", ");
}

/** The few letters of another width in a font where all the rest share one. */
function unlike(wide: ReadonlyMap<string, number>): Finding[] {
  const all = [...CAPITALS, ...SMALL, ...FIGURES].filter((c) => wide.has(c)), most = middle(all.map((c) => n(wide.get(c)!))), off = all.filter((c) => n(wide.get(c)!) !== most);
  return off.length && off.length <= all.length / 10 ? off.map((c) => ({ kind: "width" as const, of: c, say: `${n(wide.get(c)!)} wide, where the other letters are ${most}; a font of one width needs them all alike` })) : [];
}

function missing(font: Uint8Array): Finding[] {
  const f = examine(font).find((f) => f.kind === "letters");
  if (f?.kind !== "letters") return [];
  const all = [...f.missing, ...f.never], shown = all.slice(0, 40).join("");
  return [{ kind: "missing", of: shown, say: `${all.length === 1 ? "this character is" : `these ${all.length > shown.length ? `and ${all.length - shown.length} more ` : ""}characters are`} not in the font${f.languages.length ? `; needed for ${f.languages.slice(0, 6).join(", ")}${f.languages.length > 6 ? ` and ${f.languages.length - 6} more` : ""}` : ""}` }];
}

/** Letters and figures left as the font or alphabet it was started from has them, where most were drawn anew. */
function undrawn(shapes: Readonly<Record<string, readonly Shape[]>>, own: readonly string[]): Finding[] {
  const all = [...CAPITALS, ...SMALL, ...FIGURES], left = all.filter((c) => !shapes[c]);
  if (left.length >= all.length / 2) return [];
  const rare = own.filter((c) => !shapes[c]);
  return [
    ...(left.length ? [{ kind: "undrawn" as const, of: left.join(""), say: "you drew most letters and figures, these come as they are from what you started with; see that they fit beside yours" }] : []),
    ...(rare.length ? [{ kind: "undrawn" as const, of: rare.join(""), say: "these follow none of yours and come as they are from what you started with; see that they fit beside yours" }] : []),
  ];
}

type Met = { readonly x: number; /** How far the edge moves sideways for each unit up. */ readonly lean: number };
/** Where a level line meets the edges, from the left. */
function met(ink: Contours, y: number): Met[] {
  const out: Met[] = [];
  for (const s of ink.flat()) {
    if (s.cx === null || s.cy === null) {
      if ((s.y0 <= y) !== (s.y1 <= y)) out.push({ x: s.x0 + ((y - s.y0) / (s.y1 - s.y0)) * (s.x1 - s.x0), lean: (s.x1 - s.x0) / (s.y1 - s.y0) });
      continue;
    }
    const a = s.y0 - 2 * s.cy + s.y1, b = 2 * (s.cy - s.y0), c = s.y0 - y, d = b * b - 4 * a * c;
    if (d < 0) continue;
    for (const t of Math.abs(a) < 1e-9 ? [-c / b] : [(-b + Math.sqrt(d)) / (2 * a), (-b - Math.sqrt(d)) / (2 * a)]) {
      if (!(t >= 0 && t < 1)) continue;
      const dx = 2 * (1 - t) * (s.cx - s.x0) + 2 * t * (s.x1 - s.cx), dy = 2 * (1 - t) * (s.cy - s.y0) + 2 * t * (s.y1 - s.cy);
      if (dy) out.push({ x: (1 - t) ** 2 * s.x0 + 2 * t * (1 - t) * s.cx + t * t * s.x1, lean: dx / dy });
    }
  }
  return out.sort((p, q) => p.x - q.x);
}

const boxOf = (ink: Contours) => { const ys = ink.flat().flatMap((s) => (s.cy === null ? [s.y0] : [s.y0, s.y1, reach(s)])); return { top: Math.max(...ys), low: Math.min(...ys) }; };
/** Where a curve turns back in height, or its start where it does not. */
const reach = (s: Segment): number => { const c = s.cy!, d = s.y0 - 2 * c + s.y1, t = d ? (s.y0 - c) / d : 0; return t > 0 && t < 1 ? (1 - t) ** 2 * s.y0 + 2 * t * (1 - t) * c + t * t * s.y1 : s.y0; };

/** Drawn letters whose ink lies for a good part outside the room they take, or off the line they stand on. */
function outside(known: ReadonlyMap<string, Contours>, wide: ReadonlyMap<string, number>, shapes: Readonly<Record<string, readonly Shape[]>>): Finding[] {
  return [...known].flatMap(([c, ink]): Finding[] => {
    const xs = ink.flat().map((s) => s.x0), l = Math.min(...xs), r = Math.max(...xs), room = wide.get(c)!, out = Math.max(0, -l) + Math.max(0, r - room);
    const { top, low } = boxOf(ink);
    if (shapes[c] && /[A-Za-z0-9]/.test(c) && (low > FLOATS || top < 0)) return [{ kind: "place", of: c, say: `it stands at ${n(low)} to ${n(top)}, ${top < 0 ? "under" : "high over"} the baseline at 0` }];
    return shapes[c] && out > (r - l) * OUTSIDE ? [{ kind: "place", of: c, say: `its ink goes from ${n(l)} to ${n(r)} and its width from 0 to ${n(room)}, so it stands in the letter beside it` }] : [];
  });
}

/** Accents drawn alone that stand in the small letters instead of over them. */
function signs(known: ReadonlyMap<string, Contours>, shapes: Readonly<Record<string, readonly Shape[]>>): Finding[] {
  const small = line(known, [..."xzvwyuimnr"]);
  return small === null ? [] : [..."`´ˆ˜¯˘˙¨˚˝ˇ"].flatMap((c): Finding[] => {
    const low = shapes[c]?.length ? boxOf(shapes[c]!.filter((s) => s.ink === "add").map(edgeOf)).low : Infinity;
    return low < small ? [{ kind: "accent", of: c, say: `it starts at ${n(low)}, inside the small letters, which are ${small} high; draw it where it stands over one, from about ${small + 50}` }] : [];
  });
}

/** The thickest upright stroke of a letter that is as thick for as long as it is wide, `whole`: without a break; null for one without. */
function upright(ink: Contours, whole = false): number | null {
  const { top, low } = boxOf(ink), found: { readonly w: number; readonly i: number }[] = [];
  for (let i = 2; i < 19; i++) {
    const at = met(ink, low + ((top - low) * i) / 20 + 0.37);
    for (let j = 0; j + 1 < at.length; j += 2) if (Math.abs(at[j]!.lean - at[j + 1]!.lean) < 0.08 && Math.abs(at[j]!.lean) < 0.35) found.push({ w: at[j + 1]!.x - at[j]!.x, i });
  }
  // A line that met a bar is as thick for a short way only; the two ends of s are not one long stroke.
  const long = (w: number) => { let run = 0, most = 0; const at = new Set(found.filter((v) => Math.abs(v.w - w) < w * 0.06).map((v) => v.i)); for (let i = 2; i < 19; i++) most = Math.max(most, (run = at.has(i) ? run + 1 : whole ? 0 : run)); return most; };
  return found.map(({ w }) => w).sort((a, b) => b - a).find((w) => (long(w) * (top - low)) / 20 > w) ?? null;
}

/** The letter without its dot, which is as thick as it likes. */
const bodyOf = (c: string, ink: Contours): Contours => { if (!/[ij]/.test(c)) return ink; const { top } = boxOf([ink.reduce((a, b) => (boxOf([b]).low < boxOf([a]).low ? b : a))]); return ink.filter((ring) => boxOf([ring]).low < top); };

/**
 * The thickest stroke of a letter, straight across the way it runs: from places along its edge to the edge facing them,
 * where these run side by side for `run` times as long as they lie apart. Level strokes are none of these.
 */
export function thickest(ink: Contours, run = 1): number | null {
  const lines = ink.map((ring) => ring.flatMap((s) => { const long = Math.hypot(s.x1 - s.x0, s.y1 - s.y0), steps = Math.max(1, Math.ceil(long / 12)); return Array.from({ length: steps }, (_, i) => placeOn(s, i / steps)); }));
  const edges = lines.flatMap((line) => line.map((a, i) => { const b = line[(i + 1) % line.length]!, long = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { a, b, long, x: (b.x - a.x) / long, y: (b.y - a.y) / long }; }));
  const found: { readonly w: number; readonly long: number }[] = [];
  for (const e of edges) {
    if (Math.abs(e.y) < LYING) continue;
    const p = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
    // Both ways across: ink is on the side from which the way out meets an odd number of edges.
    for (const s of [1, -1]) {
      const nx = -e.y * s, ny = e.x * s;
      let near = Infinity, facing = false, count = 0;
      for (const f of edges) {
        if (f === e) continue;
        const one = (f.a.x - p.x) * ny - (f.a.y - p.y) * nx, two = (f.b.x - p.x) * ny - (f.b.y - p.y) * nx;
        if ((one <= 0) === (two <= 0)) continue;
        const t = one / (one - two), d = (f.a.x + (f.b.x - f.a.x) * t - p.x) * nx + (f.a.y + (f.b.y - f.a.y) * t - p.y) * ny;
        if (d <= 0.5) continue;
        count++;
        if (d < near) { near = d; facing = e.x * f.x + e.y * f.y < -FACING; }
      }
      if (count % 2 && facing) found.push({ w: near, long: e.long });
    }
  }
  return found.map(({ w }) => w).sort((a, b) => b - a).find((w) => found.reduce((sum, v) => sum + (Math.abs(v.w - w) < w * 0.08 ? v.long : 0), 0) > w * 2 * run) ?? null;
}
/** An edge that rises by less than this share of its way is level; two face each other where their ways differ by less than 20 degrees. */
const LYING = 0.35, FACING = 0.94;
/** The place on a piece of an edge that many parts along. */
const placeOn = (s: Segment, t: number): Place => (s.cx === null || s.cy === null ? { x: s.x0 + (s.x1 - s.x0) * t, y: s.y0 + (s.y1 - s.y0) * t } : { x: (1 - t) ** 2 * s.x0 + 2 * t * (1 - t) * s.cx + t * t * s.x1, y: (1 - t) ** 2 * s.y0 + 2 * t * (1 - t) * s.cy + t * t * s.y1 });

function strokes(known: ReadonlyMap<string, Contours>, /** Every letter is as wide as the others, so m has thinner stems. */ even: boolean): Finding[] {
  const groups = [CAPITALS, SMALL, FIGURES].map((group) => group.filter((c) => !SLANTED.has(c) && !THIN.has(c) && !(even && c === "m") && !MANY.has(c)).flatMap((c) => { const w = known.has(c) ? CURVED.has(c) ? thickest(known.get(c)!) : upright(bodyOf(c, known.get(c)!)) : null; return w === null ? [] : [[c, w] as const]; }));
  // A thickness that three letters or more share was meant, as in a font of thick and thin strokes.
  const meant = (w: number) => groups.flat().filter(([, v]) => Math.abs(v - w) <= Math.max(1, w * 0.04)).length > 2;
  return groups.flatMap((all) => {
    const usual = middle(all.map(([, w]) => w));
    // The spine of a heavy S is as thick as it should be for a short way only.
    const spine = (c: string, w: number) => CURVED.has(c) && w < usual && (thickest(known.get(c)!, 0.5) ?? 0) > usual * (1 - SPINE);
    return all.filter(([c, w]) => !spine(c, w) && Math.abs(w - usual) > Math.max(6, usual * (CURVED.has(c) ? SPINE : STROKE)) && !meant(w)).map(([c, w]) => ({ kind: "stroke" as const, of: c, say: `its thickest ${CURVED.has(c) ? "" : "upright "}stroke is ${n(w)}, most others' ${n(usual)}` }));
  });
}

/** The strokes of V and W where they stand apart, across. */
function slanted(ink: Contours, many: number): number[] | null {
  const { top, low } = boxOf(ink);
  // Higher up first: lower down V's two strokes are one.
  for (const part of [0.6, 0.5, 0.4]) {
    const at = met(ink, low + (top - low) * part + 0.37);
    if (at.length === many * 2) return Array.from({ length: many }, (_, i) => { const a = at[i * 2]!, b = at[i * 2 + 1]!; return (b.x - a.x) * Math.cos(Math.atan((a.lean + b.lean) / 2)); });
  }
  return null;
}

/** W beside V: its thinnest stroke is 85 % of V's in good fonts, and over 60 % even where every letter is as wide as the others. */
function light(known: ReadonlyMap<string, Contours>): Finding[] {
  return (["VW", "vw"] as const).flatMap(([v, w]) => {
    const [one, two] = [known.get(v!), known.get(w!)].map((ink, i) => ink && slanted(ink, i ? 4 : 2)), thin = Math.min(...(two ?? [])), beside = Math.min(...(one ?? []));
    return one && two && thin < beside * LIGHT ? [{ kind: "stroke" as const, of: w!, say: `its thinnest stroke is ${n(thin)}, that of ${v} ${n(beside)}, so it looks lighter; widen the letter or keep over ${n(beside * 0.75)}` }] : [];
  });
}

/** The letter with its height and its width in each other's place. */
const lying = (ink: Contours): Contours => ink.map((ring) => ring.map((s) => ({ x0: s.y0, y0: s.x0, x1: s.y1, y1: s.x1, cx: s.cy, cy: s.cx })));

/** Where the space between the two stems of n, h or u is highest: a share of its width from the stem its arch grows out of; null for another form, for one thick and one thin stem, and where a notch is cut at the stem. */
export function peak(c: string, ink: Contours): number | null {
  const { top, low } = boxOf(ink), sides = met(ink, low + (c === "h" ? 0.3 : 0.45) * (top - low)), turned = lying(ink);
  if (sides.length !== 4) return null;
  const one = sides[1]!.x - sides[0]!.x, two = sides[3]!.x - sides[2]!.x;
  if (Math.min(one, two) < 0.6 * Math.max(one, two)) return null;
  const l = sides[1]!.x, free = sides[2]!.x - l, at = Array.from({ length: 39 }, (_, i) => { const edges = met(turned, l + (free * (i + 1)) / 40 + 0.01).map((p) => p.x); return edges.length ? c === "u" ? -edges.at(-1)! : edges[0]! : -Infinity; });
  if (c === "u") at.reverse();
  const most = Math.max(...at);
  if (most - Math.max(...at.slice(8)) > 4) return null;
  const level = at.flatMap((y, i) => (y > most - 1.5 ? [(i + 1) / 40] : []));
  return (level[0]! + level.at(-1)!) / 2;
}

/** An arch whose inside has a corner at the stem and a curve at the other side: the letter leans. */
function arch(c: string, ink: Contours): Finding[] {
  const at = peak(c, ink), { top, low } = boxOf(ink), leans = met(ink, low + (top - low) * 0.3 + 0.37)[0]?.lean ?? 0;
  if (at === null || (at >= PEAK[0] && at <= PEAK[1] + (leans > LEANS ? ITALIC : 0))) return [];
  return [{ kind: "arch", of: c, say: `the space inside is ${c === "u" ? "deepest" : "highest"} at ${n(at * 100)} % of its width from the stem its arch grows out of, in good fonts at 48 to 64; the shape "arch" does that` }];
}

/** Where an edge jumps sideways and runs on: two shapes that were meant to meet, a few units apart. */
export function step(ink: Contours): Place | null {
  const way = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI, apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  const starts = (s: Segment) => (s.cx === null || s.cy === null || (s.cx === s.x0 && s.cy === s.y0) ? way(s.x1 - s.x0, s.y1 - s.y0) : way(s.cx - s.x0, s.cy - s.y0)), stops = (s: Segment) => (s.cx === null || s.cy === null || (s.cx === s.x1 && s.cy === s.y1) ? way(s.x1 - s.x0, s.y1 - s.y0) : way(s.x1 - s.cx, s.y1 - s.cy)), size = (s: Segment) => Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
  for (const ring of ink) {
    const N = ring.length, at = (i: number) => ring[((i % N) + N) % N]!;
    if (N < 5) continue;
    /** How far the edge runs on from piece `i` without a corner, up to what is long enough to be an edge of its own. */
    const long = (i: number, by: 1 | -1) => { let sum = 0; for (let k = 0; k < N && sum <= STEP[1]; k++) { const s = at(i + k * by); if (k && apart(stops(at(i + (by > 0 ? k - 1 : -k))), starts(at(i + (by > 0 ? k : 1 - k)))) > SMOOTH) break; sum += size(s); } return sum; };
    for (const [i, s] of ring.entries()) {
      if (size(s) < STEP[0] || size(s) > STEP[1]) continue;
      const before = stops(at(i - 1)), after = starts(at(i + 1)), here = way(s.x1 - s.x0, s.y1 - s.y0);
      if (apart(before, after) < SAME_WAY && [starts(s), stops(s), here].every((a) => apart(a, before) > 40 && apart(a, before) < 140) && Math.min(long(i - 1, -1), long(i + 1, 1)) > STEP[1]) return { x: s.x0, y: s.y0 };
    }
  }
  return null;
}

/** Where two parts of a letter end a few units before they meet: a stem in two pieces, or a bar that stops short of its stem. */
function gaps(c: string, ink: Contours): Finding[] {
  const rings = ink.map((ring) => ring.flatMap(places)), inside = rings.map((line, i) => rings.some((other, j) => i !== j && around(other, line[0]!) !== 0));
  for (let i = 0; i < rings.length; i++) for (let j = i + 1; j < rings.length; j++) {
    if (inside[i] || inside[j]) continue;
    const [a, b] = [rings[i]!, rings[j]!], edge = (line: readonly Place[]) => line.flatMap((p, k) => { const q = line[(k + 1) % line.length]!, steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 10)); return Array.from({ length: steps }, (_, m) => ({ x: p.x + ((q.x - p.x) * m) / steps, y: p.y + ((q.y - p.y) * m) / steps })); });
    const near = nearestOf(edge(a), b), other = nearestOf(edge(b), a), least = near.off < other.off ? near : other;
    if (least.off > 0 && least.off <= GAP) return [{ kind: "gap", of: c, say: `two parts of it stand ${least.off < 1 ? "less than 1" : n(least.off)} apart at ${n(least.at.x)},${n(least.at.y)}; let them overlap, or open the gap to 30 and more` }];
  }
  return [];
}
/** The place of a line nearest to another closed line. */
const nearestOf = (from: readonly Place[], line: readonly Place[]) => from.reduce((best, p) => {
  const off = Math.min(...line.map((a, i) => { const b = line[(i + 1) % line.length]!, x = b.x - a.x, y = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1))); return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t); }));
  return off < best.off ? { off, at: p } : best;
}, { off: Infinity, at: { x: 0, y: 0 } as Place });

/** How far the serif at the foot of each stem hangs out on either side; empty without serifs. */
function overhangs(ink: Contours): (readonly [number, number])[] {
  const { top, low } = boxOf(ink), foot = met(ink, low + 4.37), stems = met(ink, low + (top - low) * 0.3 + 0.37);
  if (foot.length !== stems.length || foot.length % 2 || Math.abs(stems[0]?.lean ?? 1) > 0.02) return [];
  return Array.from({ length: foot.length / 2 }, (_, i) => [stems[i * 2]!.x - foot[i * 2]!.x, foot[i * 2 + 1]!.x - stems[i * 2 + 1]!.x] as const);
}
/** Feet that hang out further on one side, where most hang out as far on both. */
function feet(known: ReadonlyMap<string, Contours>): Finding[] {
  const all = [..."HITYhiln"].flatMap((c) => (known.has(c) ? overhangs(known.get(c)!).map((o) => [c, o] as const) : [])).filter(([, [l, r]]) => Math.min(l, r) > 8), odd = all.filter(([, [l, r]]) => Math.abs(l - r) > UNEVEN);
  return all.length < 5 || odd.length > all.length * 0.25 ? [] : [...new Map(odd).entries()].map(([c, [l, r]]) => ({ kind: "foot", of: c, say: `the serif at its foot hangs out ${n(l)} at the left and ${n(r)} at the right, most others as far on both sides` }));
}

/** How much of the space a cord around the letter would hold is ink. */
export function hullShare(ink: Contours): number {
  const line = ink.flat().flatMap(places).sort((a, b) => a.x - b.x || a.y - b.y), size = (ps: readonly Place[]) => Math.abs(ps.reduce((sum, a, i) => { const b = ps[(i + 1) % ps.length]!; return sum + a.x * b.y - b.x * a.y; }, 0)) / 2;
  const half = (ps: readonly Place[]) => { const out: Place[] = []; for (const p of ps) { while (out.length > 1) { const a = out.at(-2)!, b = out.at(-1)!; if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break; out.pop(); } out.push(p); } return out.slice(0, -1); };
  return (grid(ink).size * 100) / (size([...half(line), ...half([...line].reverse())]) || Infinity);
}
/** An asterisk whose arms have run together. */
function dark(ink: Contours): Finding[] {
  const share = hullShare(ink);
  return share > FILLED ? [{ kind: "dark", of: "*", say: `its arms have run together: ink fills ${n(share * 100)}% of the space around it, in good fonts under ${n(FILLED * 100)}; draw them thinner or fewer` }] : [];
}

/** Letters whose accents run into those beside them. */
function meeting(font: Uint8Array, shape: Shaper, k: number): Finding[] {
  const letterAt = lettersOf(font), drawn = new Map([..."fTVWYFïîíĭďľťìĩ"].flatMap((c) => { const l = letterAt(c, {}); return l?.ink.length ? [[c, { d: outlineOf(l.ink), advance: n(l.advance) }] as const] : []; })), own = ownWay(font);
  const pairs = [...drawn.keys()].flatMap((a) => [..."ïîìíĩĭ"].filter((b) => drawn.has(b) && !own(a, b)).map((b) => a + b)), wide = shape(font, "en", pairs), met = pairs.flatMap((p, i) => { const [a, b] = [...p] as [string, string], room = roomBetween(drawn.get(a)!, drawn.get(b)!) + wide[i]!.width * k - drawn.get(a)!.advance - drawn.get(b)!.advance; return room < 0 ? [[p, room] as const] : []; }).sort((a, b) => a[1] - b[1]);
  return met.length ? [{ kind: "pair", of: met.slice(0, PAIRS).map(([p]) => p).join(" "), say: `the accents run into the letter beside them; what "pairs" needs at least: ${met.slice(0, PAIRS).map(([p, by]) => `${p} +${n(CLEAR - by)}`).join(", ")}` }] : [];
}

/** Level strokes thicker than most: a bar that is thinner is often drawn so, one that is thicker makes a dark spot. */
function levels(known: ReadonlyMap<string, Contours>): Finding[] {
  const groups = [CAPITALS, SMALL, FIGURES].map((group) => group.flatMap((c) => { const w = known.has(c) && !NO_LEVEL.has(c) ? upright(lying(known.get(c)!), true) : null; return w === null ? [] : [[c, w] as const]; }));
  const stem = middle([..."HInlE"].flatMap((c) => { const w = known.has(c) ? upright(known.get(c)!) : null; return w === null ? [] : [w]; }));
  return groups.flatMap((all) => {
    if (all.length < 4) return [];
    const usual = middle(all.map(([, w]) => w)), meant = (w: number) => groups.flat().filter(([, v]) => Math.abs(v - w) <= Math.max(1, w * 0.04)).length > 2;
    return all.filter(([, w]) => w - usual > Math.max(8, usual * (usual < stem * HAIR ? FLAGS : LEVEL)) && !meant(w)).map(([c, w]) => ({ kind: "stroke" as const, of: c, say: `its thickest level stroke is ${n(w)}, most others' ${n(usual)}` }));
  });
}

/** Corners drawn with a smaller radius than they were given, by letter. */
export type Tight = Readonly<Record<string, readonly { readonly x: number; readonly y: number; readonly asked: number; readonly got: number }[]>>;
const radii = (tight: Tight): Finding[] => Object.entries(tight).map(([c, all]) => ({ kind: "radius", of: c, say: `${all.slice(0, 3).map((t) => `at ${n(t.x)},${n(t.y)} a radius of ${n(t.asked)} has room for ${n(t.got)}`).join("; ")}, as the curves beside it share the edge` }));

/** Drawn shapes whose own edge crosses itself so that a part of it runs the other way round, which a slip in one number makes: the ink there is not what was meant. */
function crossed(shapes: Readonly<Record<string, readonly Shape[]>>): Finding[] {
  return Object.entries(shapes).flatMap(([c, all]): Finding[] => {
    const at = all.map((s) => crossing(edgeOf(s).flatMap(places))).find((p) => p);
    return at ? [{ kind: "crossed", of: c, say: `the edge of a shape crosses itself at ${n(at.x)},${n(at.y)}; look at the points beside it` }] : [];
  });
}

type Place = { readonly x: number; readonly y: number };
/** Where a piece of an edge starts, and a few places along it where it is curved. */
const places = (s: Segment): Place[] => (s.cx === null || s.cy === null ? [{ x: s.x0, y: s.y0 }] : [0, 0.25, 0.5, 0.75].map((t) => ({ x: (1 - t) ** 2 * s.x0 + 2 * t * (1 - t) * s.cx! + t * t * s.x1, y: (1 - t) ** 2 * s.y0 + 2 * t * (1 - t) * s.cy! + t * t * s.y1 })));
/** How often a closed line runs round a place, below zero for the other way. */
const around = (line: readonly Place[], p: Place): number => line.reduce((sum, a, i) => {
  const b = line[(i + 1) % line.length]!, left = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  return sum + (a.y <= p.y && b.y > p.y && left > 0 ? 1 : a.y > p.y && b.y <= p.y && left < 0 ? -1 : 0);
}, 0);
/** Where a closed line crosses itself and runs round what lies beside in both ways; a stroke that goes over itself runs round it twice in one. */
function crossing(line: readonly Place[]): Place | null {
  const N = line.length, side = (a: Place, b: Place, p: Place) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x), far = 1;
  for (let i = 0; i < N; i++) for (let j = i + 2; j < N; j++) {
    if (i === 0 && j === N - 1) continue;
    const a = line[i]!, b = line[i + 1]!, c = line[j]!, d = line[(j + 1) % N]!, ab = Math.hypot(b.x - a.x, b.y - a.y) || 1, cd = Math.hypot(d.x - c.x, d.y - c.y) || 1;
    if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x) || Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y)) continue;
    const s = side(a, b, c) / ab, t = side(a, b, d) / ab, u = side(c, d, a) / cd, v = side(c, d, b) / cd;
    if (s * t < 0 && u * v < 0 && Math.min(Math.max(Math.abs(s), Math.abs(t)), Math.max(Math.abs(u), Math.abs(v))) > far) {
      const k = u / (u - v), p = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, one = { x: (b.x - a.x) / ab, y: (b.y - a.y) / ab }, two = { x: (d.x - c.x) / cd, y: (d.y - c.y) / cd };
      const beside = [1, -1].flatMap((g) => [1, -1].map((h) => around(line, { x: p.x + (one.x * g + two.x * h) * 0.5, y: p.y + (one.y * g + two.y * h) * 0.5 })));
      if (Math.min(...beside) < 0 && Math.max(...beside) > 0) return p;
    }
  }
  return null;
}

/** Whether the ink ends level at `y`, in a line with a corner at its end: a round top may be a little flat too. */
const flatAt = (ink: Contours, y: number): boolean => ink.some((ring) => ring.some((s, i) => {
  if (s.cx !== null || Math.abs(s.y0 - y) > 1 || Math.abs(s.y1 - y) > 1 || Math.abs(s.x1 - s.x0) < 20) return false;
  const p = ring[(i - 1 + ring.length) % ring.length]!, q = ring[(i + 1) % ring.length]!, steep = (x: number, h: number) => Math.abs(h) > Math.abs(x) * 0.6;
  return steep(s.x0 - (p.cx ?? p.x0), s.y0 - (p.cy ?? p.y0)) || steep((q.cx ?? q.x1) - q.x0, (q.cy ?? q.y1) - q.y0);
}));

/** The height most of these letters end level at. */
function line(known: ReadonlyMap<string, Contours>, chars: readonly string[]): number | null {
  const count = new Map<number, number>();
  for (const c of chars) { const ink = known.get(c); if (!ink) continue; const t = boxOf(ink).top; if (flatAt(ink, t)) count.set(n(t), (count.get(n(t)) ?? 0) + 1); }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function heights(known: ReadonlyMap<string, Contours>, shapes: Readonly<Record<string, readonly Shape[]>>): Finding[] {
  const out: Finding[] = [], small = line(known, [..."xzvwyuimnr"]), cap = line(known, CAPITALS), tall = line(known, [..."lkhbd"]);
  for (const [group, at0, name] of [[CAPITALS.filter((c) => c !== "Q" && c !== "J"), cap, "the capitals' line"], [[..."acemnorsuvwxz"], small, "the small letters' line"], [[..."bhkl"], tall, "the tall letters' line"]] as const) {
    if (at0 === null) continue;
    for (const c of group) {
      const ink = known.get(c);
      if (!ink) continue;
      const { top: t, low } = boxOf(ink);
      for (const [at, by, end] of [[t, t - at0, "top"], [low, -low, "foot"]] as const) {
        if (Math.abs(by) < 2) continue;
        const flat = !ROUND.has(c) && flatAt(ink, at), to = end === "top" ? `${name} at ${at0}` : "the baseline at 0";
        if (Math.abs(by) > ANOTHER) {
          // A height that three letters or more share was meant.
          const like = group.filter((o) => known.has(o) && Math.abs(boxOf(known.get(o)!)[end === "top" ? "top" : "low"] - at) <= PAST).length;
          if (shapes[c] && like < 3) out.push({ kind: "height", of: c, say: `its ${end} is at ${n(at)}, far from ${to}` });
          continue;
        }
        if (flat && POINTED.has(c) && by > 0 && by <= POINT) continue;
        if (flat && Math.abs(by) > 3) out.push({ kind: "height", of: c, say: `its flat ${end} is at ${n(at)}, ${by > 0 ? "past" : "short of"} ${to}` });
        else if (!flat && by > PAST) out.push({ kind: "height", of: c, say: `its round ${end} is at ${n(at)}; that is ${n(by)} past ${to}, where 8 to 15 is usual` });
        else if (!flat && by < -3) out.push({ kind: "height", of: c, say: `its round ${end} is at ${n(at)}, short of ${to}; a round one goes 8 to 15 past, or it looks small` });
      }
    }
  }
  return out;
}

/** A waist with a curve beside it that bends tighter than well-made letters let it, so that it looks pinched to a point. */
function waist(c: string, ink: Contours, square: boolean): Finding[] {
  if (square) return [];
  for (const ring of ink) {
    const N = ring.length;
    for (let i = 0; i < N; i++) {
      const s = ring[i]!, p = ring[(i - 1 + N) % N]!, in_ = { x: s.x0 - (p.cx ?? p.x0), y: s.y0 - (p.cy ?? p.y0) }, out = { x: (s.cx ?? s.x1) - s.x0, y: (s.cy ?? s.y1) - s.y0 };
      const turn = (Math.atan2(in_.x * out.y - in_.y * out.x, in_.x * out.x + in_.y * out.y) * 180) / Math.PI;
      if (turn > NOTCH - 180) continue;
      const least = Math.min(tightest(ring, i, 1), tightest(ring, i, -1));
      if (least < BEND) return [{ kind: "waist", of: c, say: `beside the notch at ${n(s.x0)},${n(s.y0)} its curve bends with a radius of ${n(least)} and looks pinched; good letters keep 60 or more: let the curve arrive there on a longer handle` }];
    }
  }
  return [];
}

/** The smallest radius of a curve. */
const bendOf = (s: Segment): number => { let least = Infinity; for (let i = 0; i <= 8; i++) least = Math.min(least, radiusAt(s, i / 8)); return least; };
/** The radius the edge bends with that many parts along a piece of it. */
function radiusAt(s: Segment, t: number): number {
  const cx = s.cx ?? (s.x0 + s.x1) / 2, cy = s.cy ?? (s.y0 + s.y1) / 2, dx = 2 * (1 - t) * (cx - s.x0) + 2 * t * (s.x1 - cx), dy = 2 * (1 - t) * (cy - s.y0) + 2 * t * (s.y1 - cy), ax = 2 * (s.x0 - 2 * cx + s.x1), ay = 2 * (s.y0 - 2 * cy + s.y1), cross = Math.abs(dx * ay - dy * ax);
  return cross > 1e-6 ? Math.hypot(dx, dy) ** 3 / cross : Infinity;
}

/** The tightest bend of the edge near where contour piece `i` starts, going one way. */
function tightest(ring: readonly Segment[], i: number, way: 1 | -1): number {
  const N = ring.length, from = ring[i]!;
  let least = Infinity;
  for (let j = 0; j < N; j++) {
    const s = ring[(way > 0 ? i + j : i - 1 - j + 2 * N) % N]!;
    for (let step = 0; step <= 12; step++) {
      const t = way > 0 ? step / 12 : 1 - step / 12, cx = s.cx ?? (s.x0 + s.x1) / 2, cy = s.cy ?? (s.y0 + s.y1) / 2;
      if (Math.hypot((1 - t) ** 2 * s.x0 + 2 * t * (1 - t) * cx + t * t * s.x1 - from.x0, (1 - t) ** 2 * s.y0 + 2 * t * (1 - t) * cy + t * t * s.y1 - from.y0) > BESIDE) return least;
      least = Math.min(least, radiusAt(s, t));
    }
  }
  return least;
}

/** Whether the dot of i would be read as the accent of í: how much of both is ink of either. */
function dot(known: ReadonlyMap<string, Contours>): Finding[] {
  const above = (c: string) => { const ink = known.get(c), low = known.get("ı"); if (!ink || !low) return null; const { top } = boxOf(low); const rings = ink.filter((r) => boxOf([r]).low > top - 5); return rings.length ? rings : null; };
  const i = above("i"), acute = above("í");
  if (!i || !acute) return [];
  // A level, a round and a pointed dot are no accent, whatever they share with one.
  const tops = i.flat().filter((s) => s.cx === null && Math.abs(s.x1 - s.x0) > 25).map((s) => (s.y1 - s.y0) / (s.x1 - s.x0));
  if (!tops.some((r) => r > RISES) || tops.some((r) => r < -RISES)) return [];
  const both = shared(grid(i), grid(acute));
  return both > ALIKE ? [{ kind: "dot", of: "i", say: `its dot rises like the accent of í and shares ${n(both * 100)}% of its shape, so i may be read as í; make the dot level or round, or the accent steeper and longer` }] : [];
}

/** The places ten units apart that some ink covers, measured from the ink's middle. */
function grid(ink: Contours): Set<string> {
  const xs = ink.flat().flatMap((s) => [s.x0, s.x1]), { top, low } = boxOf(ink), mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (top + low) / 2, out = new Set<string>();
  for (let j = Math.ceil((low - my) / 10); my + j * 10 <= top; j++) {
    const at = met(ink, my + j * 10 + 0.13);
    for (let q = 0; q + 1 < at.length; q += 2) for (let i = Math.ceil((at[q]!.x - mx) / 10); mx + i * 10 <= at[q + 1]!.x; i++) out.add(`${i} ${j}`);
  }
  return out;
}

/** How much of what either covers both cover. */
function shared(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let both = 0;
  for (const at of a) if (b.has(at)) both++;
  return both / (a.size + b.size - both);
}

function alike(known: ReadonlyMap<string, Contours>): Finding[] {
  const covers = new Map([..."0689DOuv"].flatMap((c) => (known.has(c) ? [[c, grid(known.get(c)!)] as const] : []))), heavy = known.has("n") && (upright(known.get("n")!) ?? 0) > HEAVY;
  return Object.entries(MIXED).flatMap(([pair, most]): Finding[] => {
    const a = covers.get(pair[0]!), b = covers.get(pair[1]!), limit = heavy ? most + HEAVIER : most, both = a && b ? shared(a, b) : 0;
    return both > limit ? [{ kind: "alike", of: pair, say: `laid over each other they share ${n(both * 100)}% of their ink, where good fonts stay under ${n(limit * 100)}%, so they are easily mixed up when small: make one narrower, or open or bend it more` }] : [];
  });
}

/** Letters drawn with more points than the same shape takes. */
function points(shapes: Readonly<Record<string, readonly Shape[]>>): Finding[] {
  return Object.entries(shapes).flatMap(([c, all]): Finding[] => {
    const has = all.reduce((sum, s) => sum + s.nodes.length, 0), needs = all.reduce((sum, s) => sum + Math.min(s.nodes.length, needed(edgeOf(s))), 0);
    return has > needs + 2 && has > needs * 1.25 ? [{ kind: "points", of: c, say: `${has} points draw it, ${needs} draw the same` }] : [];
  });
}

function pairs(font: Uint8Array, shape: Shaper, known: ReadonlyMap<string, Contours>, wide: ReadonlyMap<string, number>, k: number): Finding[] {
  const chars = [...known.keys()].filter((c) => !FIGURES.includes(c) && c !== "í" && c !== "ı"), both = chars.flatMap((a) => chars.map((b) => a + b)), widths = shape(font, "en", both), own = ownWay(font);
  const room = new Map(both.map((p, i) => { const [a, b] = [...p] as [string, string]; return [p, widths[i]!.width * k - wide.get(a)! - wide.get(b)!]; }));
  const letters = Object.fromEntries(chars.map((c) => [c, { d: outlineOf(known.get(c)!), advance: n(wide.get(c)!) }]));
  const all = unevenPairs(letters, (a, b) => room.get(a + b) ?? 0, (a, b) => !own(a, b)).filter((u) => !RARE.test(u.pair) || Math.abs(u.move) >= RARELY), shown = all.slice(0, PAIRS);
  const touching = shown.filter((u) => u.why === "touching").map((u) => u.pair);
  // In a font for code every pair keeps its place.
  if (!all.length || new Set(chars.map((c) => n(wide.get(c)!))).size === 1) return [];
  return [{ kind: "pair", of: shown.map((u) => u.pair).join(" "), say: `${all.length} pair${all.length > 1 ? "s stand" : " stands"} out; "pairs": ${JSON.stringify(Object.fromEntries(shown.map((u) => [u.pair, u.move])))} puts ${all.length > PAIRS ? "the worst" : "them"} right${touching.length ? `; ${touching.join(" ")} touch` : ""}` }];
}

/**
 * An SVG drawing as a letter's outline. Fontbend reads filled shapes (path, rect, circle, ellipse,
 * polygon, polyline) with their transforms, as an outlined export from a drawing program writes them;
 * strokes, text, images, clip paths and masks are left out, and the result says how many were. The
 * outline is fitted to the font: the drawing's height becomes the cap height, its foot sits on the
 * baseline, and it gets a little room on each side.
 *
 * The result is a path of its own (`d`) in thousandths of an em, y up, with only M, L, Q and Z, as
 * TrueType draws quadratic curves: a short text a share link can carry, read back by `readOutline`.
 */

import { handles, middle, piecesFor } from "./quads";

export type Pt = { x: number; y: number };
/** A closed contour: a start point, then lines (one point) and quadratic curves (control point, end point). */
export type Contour = { start: Pt; segs: ({ kind: "L"; to: Pt } | { kind: "Q"; c: Pt; to: Pt })[] };
type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: Matrix, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

const NUM = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;
const nums = (s: string): number[] => (s.match(NUM) ?? []).map(Number);

/** An SVG transform list as one matrix. */
export function parseTransform(text: string): Matrix {
  let m = IDENTITY;
  for (const [, name, args] of text.matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const a = nums(args!);
    const rad = (d: number) => (d * Math.PI) / 180;
    let n: Matrix = IDENTITY;
    if (name === "matrix" && a.length === 6) n = a as Matrix;
    else if (name === "translate") n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0];
    else if (name === "scale") n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
    else if (name === "rotate") {
      const c = Math.cos(rad(a[0] ?? 0)), s = Math.sin(rad(a[0] ?? 0)), cx = a[1] ?? 0, cy = a[2] ?? 0;
      n = mul(mul([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    } else if (name === "skewX") n = [1, 0, Math.tan(rad(a[0] ?? 0)), 1, 0, 0];
    else if (name === "skewY") n = [1, Math.tan(rad(a[0] ?? 0)), 0, 1, 0, 0];
    m = mul(m, n);
  }
  return m;
}

/** A cubic curve as quadratics within `tolerance` of it, as few as that takes, each running over into the next. */
export function cubicToQuads(p0: Pt, p1: Pt, p2: Pt, p3: Pt, tolerance: number, out: Contour["segs"]): void {
  const cubic = [p0, p1, p2, p3] as const, hs = handles(cubic, piecesFor([cubic], tolerance));
  hs.forEach((c, i) => out.push({ kind: "Q", c, to: i < hs.length - 1 ? middle(c, hs[i + 1]!) : p3 }));
}

/** An elliptical arc (SVG endpoint form) as cubic curves, each passed to `cubic`. */
function arcToCubics(p0: Pt, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, p: Pt, cubic: (a: Pt, b: Pt, c: Pt) => void): void {
  if (!rx || !ry) { cubic(p0, p, p); return; }
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (angle * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (p0.x - p.x) / 2, dy = (p0.y - p.y) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const sign = large === sweep ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1, den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = sign * Math.sqrt(Math.max(0, num / den));
  const cx1 = (k * rx * y1) / ry, cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (p0.x + p.x) / 2, cy = sin * cx1 + cos * cy1 + (p0.y + p.y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2)), step = dt / n, h = (4 / 3) * Math.tan(step / 4);
  const at = (t: number) => ({ x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos });
  const tangent = (t: number) => ({ x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos });
  for (let i = 0; i < n; i++) {
    const a = t1 + i * step, b = a + step, pa = at(a), pb = i === n - 1 ? p : at(b), ta = tangent(a), tb = tangent(b);
    cubic({ x: pa.x + h * ta.x, y: pa.y + h * ta.y }, { x: pb.x - h * tb.x, y: pb.y - h * tb.y }, pb);
  }
}

/** A path's `d` as contours, each point through `m`; every subpath is closed, as a fill closes it. */
export function parsePath(d: string, m: Matrix = IDENTITY, tolerance = 0.5): Contour[] {
  const out: Contour[] = [];
  let i = 0;
  const skip = () => { while (i < d.length && /[\s,]/.test(d[i]!)) i++; };
  const number = (): number => {
    skip();
    NUM.lastIndex = i;
    const found = NUM.exec(d);
    if (!found || found.index !== i) throw new Error(`svg: a number was expected at ${i}`);
    i += found[0].length;
    return Number(found[0]);
  };
  const flag = (): boolean => {
    skip();
    const c = d[i++];
    if (c !== "0" && c !== "1") throw new Error(`svg: an arc flag was expected at ${i - 1}`);
    return c === "1";
  };
  const more = () => { skip(); return i < d.length && /[-+.\d]/.test(d[i]!); };
  let cur: Pt = { x: 0, y: 0 }, start: Pt = cur, contour: Contour | null = null;
  let lastC: Pt | null = null, lastQ: Pt | null = null, cmd = "";
  // Points are kept in the drawing's own units until the end, then put through `m`.
  const raw: { start: Pt; segs: ({ kind: "L"; to: Pt } | { kind: "C"; a: Pt; b: Pt; to: Pt } | { kind: "Q"; c: Pt; to: Pt })[] }[] = [];
  let open: (typeof raw)[number] | null = null;
  const moveTo = (p: Pt) => { open = { start: p, segs: [] }; raw.push(open); cur = start = p; };
  const ensure = () => { if (!open) moveTo(cur); return open!; };
  for (;;) {
    skip();
    if (i >= d.length) break;
    const c = d[i]!;
    if (/[A-Za-z]/.test(c)) { cmd = c; i++; } else if (!cmd) throw new Error("svg: a path must start with a command");
    const rel = cmd === cmd.toLowerCase(), up = cmd.toUpperCase();
    const pt = (x: number, y: number): Pt => (rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
    if (up === "Z") { if (open) open = null; cur = start; lastC = lastQ = null; cmd = ""; continue; }
    do {
      if (up === "M") { moveTo(pt(number(), number())); cmd = rel ? "l" : "L"; lastC = lastQ = null; break; }
      const seg = ensure();
      if (up === "L") { const p = pt(number(), number()); seg.segs.push({ kind: "L", to: p }); cur = p; lastC = lastQ = null; }
      else if (up === "H") { const x = number(); const p = { x: rel ? cur.x + x : x, y: cur.y }; seg.segs.push({ kind: "L", to: p }); cur = p; lastC = lastQ = null; }
      else if (up === "V") { const y = number(); const p = { x: cur.x, y: rel ? cur.y + y : y }; seg.segs.push({ kind: "L", to: p }); cur = p; lastC = lastQ = null; }
      else if (up === "C" || up === "S") {
        const a: Pt = up === "C" ? pt(number(), number()) : lastC ? { x: 2 * cur.x - lastC.x, y: 2 * cur.y - lastC.y } : cur;
        const b = pt(number(), number()), p = pt(number(), number());
        seg.segs.push({ kind: "C", a, b, to: p }); cur = p; lastC = b; lastQ = null;
      } else if (up === "Q" || up === "T") {
        const q: Pt = up === "Q" ? pt(number(), number()) : lastQ ? { x: 2 * cur.x - lastQ.x, y: 2 * cur.y - lastQ.y } : cur;
        const p = pt(number(), number());
        seg.segs.push({ kind: "Q", c: q, to: p }); cur = p; lastQ = q; lastC = null;
      } else if (up === "A") {
        const rx = number(), ry = number(), angle = number(), large = flag(), sweep = flag(), p = pt(number(), number());
        arcToCubics(cur, rx, ry, angle, large, sweep, p, (a, b, to) => seg.segs.push({ kind: "C", a, b, to }));
        cur = p; lastC = lastQ = null;
      } else throw new Error(`svg: unknown path command ${cmd}`);
    } while (more());
  }
  for (const r of raw) {
    if (!r.segs.length) continue;
    contour = { start: apply(m, r.start), segs: [] };
    let from = contour.start;
    for (const s of r.segs) {
      const to = apply(m, s.to);
      if (s.kind === "L") contour.segs.push({ kind: "L", to });
      else if (s.kind === "Q") contour.segs.push({ kind: "Q", c: apply(m, s.c), to });
      else cubicToQuads(from, apply(m, s.a), apply(m, s.b), to, tolerance, contour.segs);
      from = to;
    }
    out.push(contour);
  }
  return out;
}

/** The value of attribute `name` in an element's attribute text, or null. */
const attr = (attrs: string, name: string): string | null => {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
  return found ? (found[2] ?? found[3] ?? "") : null;
};
/** What a list of declarations says of a property, or null; the last one said holds. */
const said = (style: string | null, name: string): string | null => {
  const found = style?.split(";").reverse().find((d) => d.includes(":") && d.slice(0, d.indexOf(":")).trim().toLowerCase() === name);
  return found ? found.slice(found.indexOf(":") + 1).replace(/!\s*important\s*$/i, "").trim() : null;
};

/** A rule of the drawing's style sheet: what an element must be, and what it then says. */
type Rule = { readonly tag: string; readonly ids: readonly string[]; readonly classes: readonly string[]; readonly style: string };
/** The rules for one element by its name, classes and id, as drawing programs write them, the strongest last. Rules that look at other elements are left out. */
function rulesOf(text: string): Rule[] {
  const css = [...text.matchAll(/<(?:svg:)?style\b[^>]*>([\s\S]*?)<\/(?:svg:)?style\s*>/g)].map(([, inner]) => inner!.replace(/<!\[CDATA\[|\]\]>/g, "")).join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/@[^;{}]*(?:;|\{(?:[^{}]*\{[^{}]*\})*[^{}]*\})/g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, style]) => selectors!.split(",").flatMap((one): Rule[] => {
    const found = /^(\*|[A-Za-z][\w-]*)?((?:[.#][\w-]+)*)$/.exec(one.trim());
    if (!found?.[0]) return [];
    const marks = found[2]!.match(/[.#][\w-]+/g) ?? [], of = (sign: string) => marks.filter((m) => m[0] === sign).map((m) => m.slice(1));
    return [{ tag: found[1] === "*" ? "" : found[1] ?? "", ids: of("#"), classes: of("."), style: style! }];
  }));
  const weight = (r: Rule) => r.ids.length * 1e6 + r.classes.length * 1e3 + (r.tag ? 1 : 0);
  return rules.sort((a, b) => weight(a) - weight(b));
}
/** What the style sheet says of an element, as one list of declarations. */
function sheetOf(rules: readonly Rule[], name: string, attrs: string): string {
  if (!rules.length) return "";
  const id = attr(attrs, "id"), classes = (attr(attrs, "class") ?? "").split(/\s+/);
  return rules.filter((r) => (!r.tag || r.tag === name) && r.ids.every((i) => i === id) && r.classes.every((c) => classes.includes(c))).map((r) => r.style).join(";");
}
const len = (attrs: string, name: string) => Number((attr(attrs, name) ?? "").trim().replace(/px$/i, "")) || 0;

/** Whether an opacity lets nothing be seen. */
const unseen = (value: string | null) => !!value && Number(value.replace(/%$/, "")) <= 0;

const NO_FILL = /^(?:none|transparent|#[0-9a-f]{3}0|#[0-9a-f]{6}00)$/i;
const WHITE = /^(?:white|#f{3,4}|#f{6}|#f{8}|rgba?\(\s*(?:255|100%)(?:[\s,]+(?:255|100%)){2}\s*(?:[,/]\s*(?:1(?:\.0*)?|100%)\s*)?\))$/i;

/** Elements whose children are never drawn as they are. */
const HIDDEN = new Set(["defs", "clipPath", "mask", "symbol", "pattern", "marker", "linearGradient", "radialGradient", "filter", "metadata", "title", "desc", "style", "script"]);
const SHAPES = new Set(["path", "rect", "circle", "ellipse", "polygon", "polyline"]);

/**
 * The filled shapes of an SVG drawing as contours in its own units (y down), and how many elements were left out.
 * White under everything else is the paper, not ink; a drawing all in white is ink, and so is white on a colour, which cuts into it.
 */
export function svgContours(text: string): { contours: Contour[]; skipped: number; box: { x: number; y: number; w: number; h: number } | null } {
  const drawn: { readonly contours: Contour[]; readonly white: boolean }[] = [];
  let skipped = 0, box: { x: number; y: number; w: number; h: number } | null = null;
  const stack: { name: string; m: Matrix; hidden: boolean; fill: string; clear: boolean }[] = [{ name: "", m: IDENTITY, hidden: false, fill: "", clear: false }];
  const seen = text.replace(/<!--[\s\S]*?-->/g, ""), rules = rulesOf(seen);
  const body = seen.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "").replace(/<\?[\s\S]*?\?>/g, "").replace(/<!DOCTYPE[\s\S]*?>/gi, "");
  for (const [, close, rawName, attrs, selfClose] of body.matchAll(/<(\/?)([A-Za-z][\w:.-]*)([^>]*?)(\/?)>/g)) {
    const name = rawName!.replace(/^svg:/, "");
    if (close) { if (stack.length > 1) stack.pop(); continue; }
    const parent = stack[stack.length - 1]!;
    const t = attr(attrs!, "transform");
    const m = t ? mul(parent.m, parseTransform(t)) : parent.m;
    // An element's own style comes before the style sheet, and that before its attributes.
    const sheet = sheetOf(rules, name, attrs!), prop = (of: string) => said(attr(attrs!, "style"), of) ?? said(sheet, of) ?? attr(attrs!, of)?.trim() ?? null;
    const own = prop("fill"), fill = own === null || own === "inherit" ? parent.fill : own;
    const opacity = prop("fill-opacity"), clear = opacity === null ? parent.clear : unseen(opacity);
    const hidden = parent.hidden || HIDDEN.has(name) || prop("display") === "none" || prop("visibility") === "hidden" || unseen(prop("opacity"));
    if (name === "svg" && !box) {
      const vb = attr(attrs!, "viewBox");
      const v = vb ? nums(vb) : [];
      box = v.length === 4 ? { x: v[0]!, y: v[1]!, w: v[2]!, h: v[3]! } : null;
    }
    if (SHAPES.has(name) && !hidden) {
      if (NO_FILL.test(fill) || clear) skipped++;
      else drawn.push({ contours: shape(name, attrs!, m), white: WHITE.test(fill) });
    } else if (!hidden && ["text", "image", "use", "line", "foreignObject"].includes(name)) skipped++;
    if (!selfClose) stack.push({ name, m, hidden, fill, clear });
  }
  const first = drawn.findIndex((d) => !d.white && d.contours.length), contours = drawn.slice(Math.max(0, first)).flatMap((d) => d.contours);
  return { contours, skipped, box };
}

function shape(name: string, attrs: string, m: Matrix): Contour[] {
  const k = 0.5522847498;
  const ellipse = (cx: number, cy: number, rx: number, ry: number) => (rx > 0 && ry > 0
    ? parsePath(`M${cx + rx} ${cy}C${cx + rx} ${cy + k * ry} ${cx + k * rx} ${cy + ry} ${cx} ${cy + ry}C${cx - k * rx} ${cy + ry} ${cx - rx} ${cy + k * ry} ${cx - rx} ${cy}`
      + `C${cx - rx} ${cy - k * ry} ${cx - k * rx} ${cy - ry} ${cx} ${cy - ry}C${cx + k * rx} ${cy - ry} ${cx + rx} ${cy - k * ry} ${cx + rx} ${cy}Z`, m) : []);
  switch (name) {
    case "path": return parsePath(attr(attrs, "d") ?? "", m);
    case "rect": {
      const x = len(attrs, "x"), y = len(attrs, "y"), w = len(attrs, "width"), h = len(attrs, "height");
      let rx = attr(attrs, "rx") === null ? len(attrs, "ry") : len(attrs, "rx"), ry = attr(attrs, "ry") === null ? rx : len(attrs, "ry");
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (w <= 0 || h <= 0) return [];
      if (!rx || !ry) return parsePath(`M${x} ${y}H${x + w}V${y + h}H${x}Z`, m);
      return parsePath(`M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}`
        + `H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`, m);
    }
    case "circle": return ellipse(len(attrs, "cx"), len(attrs, "cy"), len(attrs, "r"), len(attrs, "r"));
    case "ellipse": return ellipse(len(attrs, "cx"), len(attrs, "cy"), len(attrs, "rx"), len(attrs, "ry"));
    default: {
      const p = nums(attr(attrs, "points") ?? "");
      if (p.length < 6) return [];
      return parsePath(`M${p.slice(0, 2).join(" ")}L${p.slice(2, p.length - (p.length % 2)).join(" ")}Z`, m);
    }
  }
}

/** Twice the contour's signed area, its curves taken as their control polygon: positive is counterclockwise with y up. */
function area(c: Contour): number {
  const pts = [c.start, ...c.segs.flatMap((s) => (s.kind === "L" ? [s.to] : [s.c, s.to]))];
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; a += p.x * q.y - q.x * p.y; }
  return a;
}

type Reach = readonly [left: number, bottom: number, right: number, top: number];
const reachOf = (c: Contour): Reach => [c.start, ...c.segs.map((s) => s.to)].reduce<Reach>(([l, b, r, t], p) => [Math.min(l, p.x), Math.min(b, p.y), Math.max(r, p.x), Math.max(t, p.y)], [Infinity, Infinity, -Infinity, -Infinity]);
const within = (a: Reach, b: Reach) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];

/** Whether `p` is inside contour `c` (even-odd, its curves as their control polygon). */
function inside(p: Pt, c: Contour): boolean {
  const pts = [c.start, ...c.segs.flatMap((s) => (s.kind === "L" ? [s.to] : [s.c, s.to]))];
  let n = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!, b = pts[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) n = !n;
  }
  return n;
}

/** `c` as points along it, its curves in eight. */
const along = (c: Contour): Pt[] => {
  let from = c.start;
  return [c.start, ...c.segs.flatMap((s) => {
    const a = from, at = (t: number): Pt => { const u = 1 - t, m = s.kind === "Q" ? s.c : null; return m ? { x: u * u * a.x + 2 * u * t * m.x + t * t * s.to.x, y: u * u * a.y + 2 * u * t * m.y + t * t * s.to.y } : { x: a.x + t * (s.to.x - a.x), y: a.y + t * (s.to.y - a.y) }; };
    from = s.to;
    return Array.from({ length: 8 }, (_, i) => at((i + 1) / 8));
  })];
};
/** How far, in thousandths of an em, a hole may reach over the edge around it and still be one. */
const OVER = 5;
/** Whether all of `c` lies inside `o`, as a hole does; a solid shape that comes out of another only overlaps it. */
function lies(c: Contour, o: Contour): boolean {
  const edge = along(o), round: Contour = { start: edge.at(-1)!, segs: edge.map((to) => ({ kind: "L", to })) }, points = along(c), step = Math.ceil(points.length / 400);
  const far = (p: Pt) => edge.every((b, i) => {
    const a = edge.at(i - 1)!, dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) > OVER;
  });
  const some = points.filter((_, i) => i % step === 0);
  return some.every((p) => inside(p, round) || !far(p)) && some.some((p) => inside(p, round) && far(p));
}

const reverse = (c: Contour): Contour => {
  const pts: Pt[] = [c.start, ...c.segs.map((s) => s.to)];
  const segs: Contour["segs"] = [];
  for (let i = c.segs.length - 1; i >= 0; i--) {
    const s = c.segs[i]!, to = pts[i]!;
    segs.push(s.kind === "L" ? { kind: "L", to } : { kind: "Q", c: s.c, to });
  }
  return { start: pts[pts.length - 1]!, segs };
};

export type Outline = {
  /** M, L, Q and Z in thousandths of an em, y up, baseline at 0, left side bearing included. */
  readonly d: string;
  /** The advance in thousandths of an em. */
  readonly advance: number;
};

/** Room on each side of a drawn letter, in thousandths of an em. */
const SIDE = 50;
/** The widest letter, in thousandths of an em; font coordinates end at 32767 units, also with 4096 to the em. */
const WIDEST = 7900;
/** The most lines and curves of one letter, well inside what a font holds. */
const MOST = 16_000;

/**
 * The drawing fitted to a font whose cap height is `capHeight` thousandths of an em: scaled to that height,
 * foot on the baseline. Contours go clockwise for ink and counterclockwise for holes, by how deep each sits
 * inside the others, as TrueType fills them. Null when nothing could be drawn; a letter wider than a font can hold is refused.
 */
export function fitOutline(svg: string, capHeight: number): { outline: Outline; skipped: number } | null {
  const { contours, skipped } = svgContours(svg);
  const flipped = contours.map((c) => ({ start: { x: c.start.x, y: -c.start.y }, segs: c.segs.map((s) => (s.kind === "L" ? { kind: "L" as const, to: { x: s.to.x, y: -s.to.y } } : { kind: "Q" as const, c: { x: s.c.x, y: -s.c.y }, to: { x: s.to.x, y: -s.to.y } })) }))
    .filter((c) => Math.abs(area(c)) > 1e-6);
  if (!flipped.length) return null;
  if (flipped.reduce((n, c) => n + c.segs.length, 0) > MOST) throw new Error("svg: too many points for a letter");
  const all = flipped.flatMap((c) => [c.start, ...c.segs.flatMap((s) => (s.kind === "L" ? [s.to] : [s.c, s.to]))]);
  const minX = Math.min(...all.map((p) => p.x)), maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y)), maxY = Math.max(...all.map((p) => p.y));
  const scale = maxY > minY ? capHeight / (maxY - minY) : 1;
  const to = (p: Pt): Pt => ({ x: Math.round((p.x - minX) * scale + SIDE), y: Math.round((p.y - minY) * scale) });
  const placed = flipped.map((c) => ({ start: to(c.start), segs: c.segs.map((s) => (s.kind === "L" ? { kind: "L" as const, to: to(s.to) } : { kind: "Q" as const, c: to(s.c), to: to(s.to) })) }));
  const advance = Math.round((maxX - minX) * scale) + 2 * SIDE;
  if (advance > WIDEST) throw new Error("svg: too wide for a letter");
  return { outline: { d: inkPath(placed), advance }, skipped };
}

/**
 * Contours in thousandths of an em, y up, as an Outline's path: clockwise for ink and counterclockwise
 * for holes, by how deep each sits inside the others, as TrueType fills them. One that only overlaps another is ink with it.
 */
export function inkPath(contours: readonly Contour[]): string {
  const boxes = contours.map(reachOf);
  const oriented = contours.map((c, k) => {
    const depth = contours.filter((o, j) => j !== k && within(boxes[k]!, boxes[j]!) && lies(c, o)).length;
    const clockwise = area(c) < 0;
    return clockwise === (depth % 2 === 0) ? c : reverse(c);
  });
  return oriented.map((c) => `M${c.start.x} ${c.start.y}` + c.segs.map((s) => (s.kind === "L" ? `L${s.to.x} ${s.to.y}` : `Q${s.c.x} ${s.c.y} ${s.to.x} ${s.to.y}`)).join("") + "Z").join("");
}

/** No letter reaches this far, and near the last whole numbers there are, points can't be told apart. */
const FARTHEST = 1e6;

/** An outline's contours as TrueType points (on and off the curve), scaled from thousandths to `em`; null when `d` is not one fitOutline writes. */
export function readOutline(d: string, em: number): { points: { x: number; y: number; on: boolean }[]; ends: number[] } | null {
  if (!/^(?:M-?\d+ -?\d+(?:L-?\d+ -?\d+|Q-?\d+ -?\d+ -?\d+ -?\d+)*Z)+$/.test(d)) return null;
  const k = em / 1000, points: { x: number; y: number; on: boolean }[] = [], ends: number[] = [];
  for (const [contour] of d.matchAll(/M[^Z]*Z/g)) {
    const parts = [...contour.matchAll(/([MLQ])([^MLQZ]+)/g)];
    const first = points.length;
    for (const [, cmd, args] of parts) {
      const n = args!.trim().split(" ").map((v) => Math.round(Number(v) * k));
      if (n.some((v) => Math.abs(v) > FARTHEST)) return null;
      if (cmd === "Q") points.push({ x: n[0]!, y: n[1]!, on: false }, { x: n[2]!, y: n[3]!, on: true });
      else points.push({ x: n[0]!, y: n[1]!, on: true });
    }
    // The closing point repeats the start: TrueType closes contours itself.
    const last = points[points.length - 1]!, start = points[first]!;
    if (points.length - first > 1 && last.on && last.x === start.x && last.y === start.y) points.pop();
    if (points.length - first < 2) { points.length = first; continue; }
    ends.push(points.length - 1);
  }
  return ends.length ? { points, ends } : null;
}

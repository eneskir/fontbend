/**
 * Signs of code that join: `->` as one arrow, `!=` as an equals sign struck through. Each is drawn from the font's own
 * signs: the hyphen made longer, the head of `>` on its end, the bars of `=` run on, the slash shortened. Parts are moved,
 * never scaled, so a joined sign keeps the font's stroke, its round or square ends and its slant, at every weight.
 */
import { every, moved, reach, type Drawn, type Own, type V } from "./everywhere";

/**
 * The signs that can join, in the order links count them by: a new one goes at the end. `group`: where it stands in the panel.
 */
export const SIGNS = [
  { text: "->", group: "arrows" }, { text: "<-", group: "arrows" }, { text: "<->", group: "arrows" }, { text: "-->", group: "arrows" }, { text: "<--", group: "arrows" },
  { text: "=>", group: "arrows" }, { text: "==>", group: "arrows" }, { text: "<=>", group: "arrows" }, { text: "|>", group: "arrows" }, { text: "<|", group: "arrows" },
  { text: "==", group: "compare" }, { text: "===", group: "compare" }, { text: "!=", group: "compare" }, { text: "!==", group: "compare" }, { text: "<=", group: "compare" }, { text: ">=", group: "compare" },
  { text: ":=", group: "close" }, { text: "::", group: "close" }, { text: "//", group: "close" }, { text: "/*", group: "close" }, { text: "*/", group: "close" }, { text: "/**", group: "close" },
  { text: "&&", group: "close" }, { text: "||", group: "close" }, { text: "++", group: "close" }, { text: "--", group: "close" }, { text: "..", group: "close" }, { text: "...", group: "close" },
  { text: "<<", group: "close" }, { text: ">>", group: "close" }, { text: "</", group: "close" }, { text: "/>", group: "close" }, { text: "<!--", group: "close" }, { text: "??", group: "close" }, { text: "?.", group: "close" },
] as const;
export const SIGN_GROUPS = ["arrows", "compare", "close"] as const;

/** Every character a joined sign is drawn from. */
export const DRAWN_FROM = "-=<>!/|&:.+*?≤≥";

const plus = (...of: V[]): V => every((...n) => n.reduce((a, b) => a + b, 0), ...of);
const minus = (a: V, b: V): V => every((x, y) => x - y, a, b);
const times = (v: V, by: number): V => every((x) => x * by, v);
const mid = (a: V, b: V): V => every((x, y) => (x + y) / 2, a, b);
const mean = (of: readonly V[]): V => every((...n) => n.reduce((a, b) => a + b, 0) / n.length, ...of);

/** `d` with its left end at `l` and its right end at `r`: what lies left of its middle goes with the left end, the rest with the right one. */
function between(d: Drawn, l: V, r: V, y: V | null = null): Drawn {
  const now = reach(d), middle = (now.l[0]! + now.r[0]!) / 2, left = minus(l, now.l), right = minus(r, now.r);
  return moved(d.map((c) => c.map((p) => ({ ...p, x: plus(p.x, p.x[0]! > middle ? right : left) }))), null, y);
}

/** A level bar no thicker than `most`. */
function slimmer(d: Drawn, most: V): Drawn {
  const now = reach(d), middle = (now.b[0]! + now.t[0]!) / 2, by = every((t, b, m) => Math.max(0, t - b - m) / 2, now.t, now.b, most);
  return d.map((c) => c.map((p) => ({ ...p, y: p.y[0]! > middle ? minus(p.y, by) : plus(p.y, by) })));
}

/** `d` from `l` to `r`: level bars run on, and what slants keeps its thickness as it spreads. */
function spread(d: Drawn, l: V, r: V): Drawn {
  const now = reach(d);
  return d.flatMap((c) => {
    const own = reach([c]);
    if (own.t[0]! - own.b[0]! < 0.35 * (own.r[0]! - own.l[0]!)) return between([c], plus(l, minus(own.l, now.l)), plus(r, minus(own.r, now.r)));
    return [c.map((p) => ({ ...p, x: every((x, a, b, to, end) => to + ((x - a) * (end - to)) / (b - a), p.x, now.l, now.r, l, r) }))];
  });
}

/** A stroke that runs up, such as `/` or `|`, cut to the height `h` about its middle, moved to (`x`, `y`): its ends come in along it. */
function cutTo(d: Drawn, h: V, x: V, y: V): Drawn {
  const now = reach(d), middle = (now.b[0]! + now.t[0]!) / 2, half = (up: boolean) => d.flat().filter((p) => (p.y[0]! > middle) === up);
  const top = half(true), foot = half(false), along = { x: minus(mean(top.map((p) => p.x)), mean(foot.map((p) => p.x))), y: minus(mean(top.map((p) => p.y)), mean(foot.map((p) => p.y))) };
  const dy = every((want, t, b) => Math.max(0, t - b - want) / 2, h, now.t, now.b), dx = every((x, up, by) => (x / up) * by, along.x, along.y, dy);
  const short = moved(moved(d, times(dx, -1), times(dy, -1), (_, at) => at > middle), dx, dy, (_, at) => at <= middle);
  return moved(short, minus(x, mid(now.l, now.r)), minus(y, mid(now.b, now.t)));
}

/** What a `<` or `>` is made of: its middle height, its tip's outer and inner edge, and how far an arm goes back for each unit up. */
type Head = { readonly drawn: Drawn; readonly y: V; readonly tip: V; readonly inner: V; readonly back: V; readonly far: V };
/** How much of a head's half height counts as its tip. */
const NEAR = 0.3;
function headOf(d: Drawn, right: boolean): Head | null {
  const now = reach(d), y = mid(now.b, now.t), h = (now.t[0]! - now.b[0]!) / 2, all = d.flat();
  const near = all.filter((p) => Math.abs(p.y[0]! - y[0]!) < NEAR * h), upper = all.filter((p) => p.y[0]! - y[0]! >= NEAR * h);
  if (near.length < 2 || !upper.length) return null;
  const pick = (outer: boolean) => near.reduce((k, p) => ((p.x[0]! > k.x[0]!) === (outer === right) ? p : k)).x;
  const tip = pick(true), inner = pick(false), end = { x: mean(upper.map((p) => p.x)), y: mean(upper.map((p) => p.y)) };
  return { drawn: d, y, tip, inner, back: every((t, i, ex, ey, c) => ((t + i) / 2 - ex) / (ey - c), tip, inner, end.x, end.y, y), far: right ? now.l : now.r };
}
/** The head with its arms made shorter by the share `by`, each along itself. */
function shorter(head: Head, by: V): Drawn {
  const { y, tip, inner, drawn } = head, now = reach(drawn), h = (now.t[0]! - now.b[0]!) / 2, point = mid(tip, inner);
  return [1, -1].reduce((d, side) => {
    const arm = (_: number, at: number) => side * (at - y[0]!) >= NEAR * h, end = drawn.flat().filter((p) => arm(0, p.y[0]!));
    const along = (to: V, of: readonly V[]) => every((a, b, share) => (a - b) * share, to, mean(of), by);
    return moved(d, along(point, end.map((p) => p.x)), along(y, end.map((p) => p.y)), arm);
  }, drawn);
}

/** How much shorter the head of a one-line arrow is than the `>` it comes from, where its line is thin; a thick line needs all of the head. */
const HEAD = 0.26;
/** The most of the head's height the line of an arrow takes. */
const SHAFT = 0.3;

/** The sign `text` as one drawing whose origin is its last character's; null when the font lacks a part of it. `own`: the font's signs. */
export function joined(text: string, own: (c: string) => Own | null): Drawn | null {
  const chars = [...text], cells = chars.map(own);
  if (cells.some((c) => !c || !c.drawn.length)) return null;
  const given = cells as Own[], zero = times(given[0]!.advance, 0), last = chars.length - 1;
  // Where each character starts, back from the last one.
  const starts = given.map((_, i) => given.slice(i, last).reduce((x, c) => minus(x, c.advance), zero));
  const at = (i: number) => moved(given[i]!.drawn, starts[i]!, null), wide = given[last]!.advance;
  const left = (i: number) => plus(reach(given[i]!.drawn).l, starts[i]!), right = (i: number) => plus(reach(given[i]!.drawn).r, starts[i]!);
  const head = (i: number) => headOf(at(i), chars[i] === ">");

  /** The bars of `=`, the lower first, each a drawing of its own. */
  const bars = () => {
    const d = own("=")!.drawn, now = reach(d), middle = (now.b[0]! + now.t[0]!) / 2, sets = [false, true].map((up) => d.filter((c) => { const b = reach([c]); return (b.b[0]! + b.t[0]!) / 2 > middle === up; }));
    return sets.every((s) => s.length) ? sets.map((s) => { const r = reach(s); return { drawn: s as Drawn, y: mid(r.b, r.t), thick: minus(r.t, r.b) }; }) : null;
  };
  /** The equals sign's bars from `l` to `r`, or three of them, about the height `y`. `past`: how far a line struck through them goes on above and below. */
  const equals = (l: V, r: V, y: V | null, three: boolean): { drawn: Drawn; y: V; tall: V; past: V } | null => {
    const two = bars();
    if (!two) return null;
    const [low, high] = two as [(typeof two)[number], (typeof two)[number]], own = mid(low.y, high.y), c = y ?? own, gap = times(minus(high.y, low.y), three ? 0.85 : 0.5);
    const rows: [Drawn, V][] = [[between(low.drawn, l, r), minus(minus(c, gap), low.y)], [between(high.drawn, l, r), minus(plus(c, gap), high.y)]];
    if (three) rows.push([between(high.drawn, l, r), minus(c, high.y)]);
    return { drawn: rows.flatMap(([d, dy]) => moved(d, null, dy)), y: c, tall: plus(times(gap, 2), high.thick), past: every((t, a, b) => Math.max(1.1 * t, 0.5 * (b - a)), high.thick, low.y, high.y) };
  };
  /** A bar that ends inside the head's tip, at the height `dy` from its middle. */
  const into = (h: Head, dy: V, thick: V): V => every((tip, inner, back, d, t) => (tip + inner) / 2 - back * Math.abs(d) - Math.sign(tip - inner) * Math.min(Math.abs(tip - inner) * 0.2, t * 0.2), h.tip, h.inner, h.back, dy, thick);

  switch (text) {
    case "->": case "-->": case "<-": case "<--": case "<->": {
      const from = chars[0] === "<" ? head(0) : null, to = chars[last] === ">" ? head(last) : null, bar = given[chars.indexOf("-")]!.drawn, now = reach(bar), thick = minus(now.t, now.b);
      if ((chars[0] === "<" && !from) || (chars[last] === ">" && !to)) return null;
      const y = (to ?? from)!.y, l = from ? into(from, zero, thick) : left(0), r = to ? into(to, zero, thick) : right(last), tall = reach((to ?? from)!.drawn), high = minus(tall.t, tall.b);
      const by = every((t, h) => Math.min(HEAD, Math.max(0, 0.4 - t / h)), thick, high);
      return [...between(slimmer(bar, times(high, SHAFT)), l, r, minus(y, mid(now.b, now.t))), ...(from ? shorter(from, by) : []), ...(to ? shorter(to, by) : [])];
    }
    case "=>": case "==>": case "<=>": {
      const from = chars[0] === "<" ? head(0) : null, to = head(last), two = bars();
      if (!to || !two || (chars[0] === "<" && !from)) return null;
      const gap = times(minus(two[1]!.y, two[0]!.y), 0.5), thick = two[1]!.thick;
      const e = equals(from ? into(from, gap, thick) : left(0), into(to, gap, thick), to.y, false)!;
      return [...e.drawn, ...(from ? from.drawn : []), ...to.drawn];
    }
    case "|>": case "<|": {
      const h = head(text === "|>" ? 1 : 0), pipe = given[text === "|>" ? 0 : 1]!.drawn;
      if (!h) return null;
      const now = reach(h.drawn), half = times(minus(reach(pipe).r, reach(pipe).l), 0.5), triangle = [...h.drawn, ...cutTo(pipe, minus(now.t, now.b), plus(h.far, times(half, text === "|>" ? 0.6 : -0.6)), h.y)], r = reach(triangle);
      return moved(triangle, minus(mid(starts[0]!, wide), mid(r.l, r.r)), null);
    }
    case "==": case "===": return equals(left(0), right(last), null, text === "===")?.drawn ?? null;
    case "!=": case "!==": {
      const slash = own("/"), three = text === "!==", sign = own("=")!, l = plus(reach(sign.drawn).l, starts[0]!), e = equals(l, right(last), null, three);
      return e && slash ? [...e.drawn, ...cutTo(slash.drawn, every((tall, past) => tall + 2 * past, e.tall, e.past), mid(l, right(last)), e.y)] : null;
    }
    case "<=": case ">=": {
      const sign = own(chars[0] === "<" ? "≤" : "≥");
      const wider = (d: Drawn): Drawn => { const r = reach(d), more = times(given[0]!.advance, 0.2), shift = mid(starts[0]!, zero); return spread(d, plus(r.l, minus(shift, more)), plus(r.r, plus(shift, more))); };
      if (sign?.drawn.length) return wider(sign.drawn);
      // Without one: the head with shorter arms over a bar as wide as it is.
      const h = head(0), bar = own("-");
      if (!h || !bar) return null;
      const now = reach(bar.drawn), thick = minus(now.t, now.b), up = moved(shorter(h, zero.map(() => 0.18)), minus(zero, starts[0]!), times(thick, 0.9)), r = reach(up);
      return wider([...up, ...between(bar.drawn, r.l, r.r, minus(minus(r.b, times(thick, 1.2)), mid(now.b, now.t)))]);
    }
    case "<!--": {
      const bar = given[2]!.drawn, now = reach(bar), h = head(0);
      return [...moved(at(0), times(wide, 0.12), null), ...at(1), ...between(bar, minus(left(2), times(wide, 0.06)), right(3), h ? minus(h.y, mid(now.b, now.t)) : null)];
    }
    default: {
      // The rest stand closer together, a sign that sits high or low brought level with the one it belongs to.
      const level = (i: number): V | null => {
        const to = text === ":=" && i === 0 ? given[1]! : chars[i] === "*" ? given[chars.indexOf("/")]! : null;
        if (!to) return null;
        const a = reach(to.drawn), b = reach(given[i]!.drawn);
        return minus(mid(a.b, a.t), mid(b.b, b.t));
      };
      // Slashes lean past each other's box, so theirs is a share of the cell; the others keep half the room between them, and never less than a stroke.
      const slashes = text === "//", bar = own("-");
      const bounds = bar?.drawn.length ? reach(bar.drawn) : null;
      const stroke = bounds ? times(minus(bounds.t, bounds.b), 0.8) : times(wide, 0.096);
      const closer = chars.slice(1).map((_, i): V => (slashes ? times(wide, 0.24) : every((a, b, s) => { const room = b - a; return Math.max(0, room - Math.max(room * 0.45, s)); }, right(i), left(i + 1), stroke)));
      const total = closer.reduce((a, b) => plus(a, b), zero);
      let gone = times(total, 0.5);
      return chars.flatMap((_, i) => { if (i) gone = minus(gone, closer[i - 1]!); return [...moved(at(i), gone, level(i))]; });
    }
  }
}

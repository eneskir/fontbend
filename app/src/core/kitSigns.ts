/** The alphabet's signs: money, sums, brackets, quotes, raised figures and the rest of what a European keyboard types. */
import type { KitParts, Letter } from "./kit";
import type { Shape } from "./shapes";

/** A raised, lowered or fraction's figure beside a full one. */
export const SMALL_FIGURE = 0.58;

/** `small`: the same alphabet with heavier strokes, for letters drawn small that should not look thin. */
export function kitSigns(p: KitParts, table: Readonly<Record<string, () => Letter>>, small: () => Readonly<Record<string, () => Letter>>): Record<string, () => Letter> {
  const { S, S2, H, X, C, F, OC, CAP, TALL, LOW, inside, over, top, ct, tail, box, poly, contour, letter, stroke, bowl, slant, lean, dot, dotHigh, round2, moved, mapped, turned, reach } = p;
  const of = (c: string) => table[c]!().shapes;
  /** A letter of the heavier alphabet at `k` of its size, its ink starting at `x` and its foot at `y`. */
  const mini = (c: string, k: number, x: number, y: number): { shapes: Shape[]; w: number } => {
    const shapes = small()[c]!().shapes, [l, r] = reach(shapes);
    return { shapes: mapped(shapes, (a, b) => [x + (a - l) * k, y + b * k]), w: (r - l) * k };
  };
  /** A straight stroke `t` thick between two points, its ends square to it. */
  const line = (x0: number, y0: number, x1: number, y1: number, t: number): Shape => {
    const far = Math.hypot(x1 - x0, y1 - y0), dx = -(y1 - y0) / far * t / 2, dy = (x1 - x0) / far * t / 2;
    return poly("add", [x0 + dx, y0 + dy], [x1 + dx, y1 + dy], [x1 - dx, y1 - dy], [x0 - dx, y0 - dy]);
  };
  const fine = Math.min(S, H * 1.1);

  // Sums share a width, a middle and a stroke.
  const M = Math.max(F * 0.96, fine * 2.6), mid = CAP * 0.47, t = Math.min(fine * 0.92, M * 0.24, 130), q = M / 2;
  const level = (y: number) => box(0, y - t / 2, M, y + t / 2), upright = (y: number, half: number) => box(q - t / 2, y - half, q + t / 2, y + half);
  const less = (): Shape[] => { const h = Math.max(q * 0.92, t * 1.4), k = t * 1.12; return [poly("add", [0, mid - k / 2], [0, mid + k / 2], [M, mid + h + k / 2], [M, mid + h - k / 2], [k * 0.9, mid], [M, mid - h + k / 2], [M, mid - h - k / 2])]; };
  const facing = (shapes: readonly Shape[]) => { const r = reach(shapes)[1]; return mapped(shapes, (x, y) => [r - x, y]); };

  const low = LOW + 60, high = TALL + 10, side = S * 0.92, bw = side + inside * 0.34, bt = Math.min(H * 0.86, 100);
  const square = (): Shape[] => [box(0, low, side, high), box(0, high - bt, bw, high), box(0, low, bw, low + bt)];
  const curly = (): Shape[] => {
    const m = (low + high) / 2, w = side + inside * 0.62, x = w * 0.54, h = high - low;
    return [stroke([[w, high - bt / 2], [x, high - bt / 2], [x, m], [0, m]], { bar: bt, up: side, tall: h * 0.4 }), stroke([[w, low + bt / 2], [x, low + bt / 2], [x, m], [0, m]], { bar: bt, up: side, tall: h * 0.4 })];
  };

  // Quotes are the comma, raised or turned.
  const comma = () => of(","), commaWide = S * 1.12, next = commaWide + Math.max(24, inside * 0.16);
  const raised = () => moved(comma(), 0, CAP - dotHigh), opening = () => mapped(comma(), (x, y) => [commaWide - x, CAP - commaWide * 0.85 - y]);
  const twice = (shapes: readonly Shape[]) => [...shapes, ...moved(shapes, next, 0)];
  const guillemet = (): Shape[] => { const h = Math.min(X * 0.32, 170), k = Math.min(S * 0.9, 130), w = h * 0.62, m = X * 0.5; return [poly("add", [0, m], [w, m + h], [w + k, m + h], [k, m], [w + k, m - h], [w, m - h])]; };
  const guillemets = () => { const one = guillemet(), w = reach(one)[1]; return [...one, ...moved(one, w * 0.62 + Math.max(0, Math.min(S * 0.9, 130) - w * 0.3), 0)]; };

  const K = SMALL_FIGURE, lift = CAP * (1 - K);
  const raisedFigure = (c: string) => () => letter(mini(c, K, 0, lift).shapes, "open"), loweredFigure = (c: string) => () => letter(mini(c, K, 0, -CAP * 0.16).shapes, "open");
  const slashW = CAP * 0.42, slashT = Math.min(fine * 0.72, 96), slashGap = Math.max(18, inside * 0.08);
  const fraction = (a: string, b: string) => () => {
    const one = mini(a, K, 0, lift), at = one.w + slashGap, two = mini(b, K, at + slashW * 0.62 + slashT * 0.5, 0);
    return letter([...one.shapes, slant(at - slashW * 0.2, 0, at + slashW * 0.8, CAP, slashT), ...two.shapes], "open");
  };
  const percent = (rings: number) => () => {
    const k = 0.52, a = mini("0", k, 0, CAP * (1 - k)), gapAt = Math.max(16, inside * 0.06), from = a.w + gapAt, two = mini("0", k, from + slashW * 0.55, 0), more = mini("0", k, from + slashW * 0.55 + two.w + gapAt * 1.6, 0);
    return letter([...a.shapes, slant(from - slashW * 0.25, 0, from + slashW * 0.72, CAP, slashT), ...two.shapes, ...(rings > 2 ? more.shapes : [])], "open");
  };
  const circled = (c: string, k: number) => () => {
    const w = Math.max(CAP * 0.98, OC * 1.1), edge = Math.min(fine * 0.55, 62), inner = mini(c, k, 0, 0), h = CAP * k;
    return letter([...bowl(0, -over, w, ct, { bar: edge, up: edge }), ...moved(inner.shapes, (w - inner.w) / 2, (CAP - h) / 2)], "round");
  };
  const star = () => { const r = 158, k = Math.min(fine * 0.66, 84), c = CAP - r; return letter([90, 30, 150].map((deg) => { const a = deg * Math.PI / 180; return line(r - r * Math.cos(a), c - r * Math.sin(a), r + r * Math.cos(a), c + r * Math.sin(a), k); }), "open"); };
  const strut = Math.min(fine * 0.72, F * 0.2), rung = Math.min(H * 0.72, CAP * 0.105);
  const dagger = (rungs: number) => () => { const w = Math.max(F * 0.7, S * 1.8), k = Math.min(S * 0.9, 140), b = Math.min(H * 0.86, 96); return letter([box(w / 2 - k / 2, rungs > 1 ? -60 : -100, w / 2 + k / 2, CAP), box(0, CAP * 0.66 - b / 2, w, CAP * 0.66 + b / 2), ...(rungs > 1 ? [box(0, CAP * 0.24 - b / 2, w, CAP * 0.24 + b / 2)] : [])], "open"); };
  const dash = (w: number) => () => letter([box(0, X * 0.5 - H / 2, w, X * 0.5 + H / 2)], "none");
  const accent = (c: string) => () => { const from = p.accents().get(c)!; return letter(from.draw(0, S), "open"); };
  const stub = (w: number, foot: number, head: number) => [box(w / 2 - strut / 2, head - H / 2, w / 2 + strut / 2, head + 78), box(w / 2 - strut / 2, foot - 78, w / 2 + strut / 2, foot + H / 2)];

  return {
    "#": () => { const w = F * 1.12 + S * 0.2, a = w * 0.09, k = Math.min(strut, w * 0.16); return letter([slant(w * 0.3 - a, 0, w * 0.3 + a, CAP, k), slant(w * 0.7 - a, 0, w * 0.7 + a, CAP, k), box(0, CAP * 0.32 - rung / 2, w * 0.96, CAP * 0.32 + rung / 2), box(w * 0.04, CAP * 0.67 - rung / 2, w, CAP * 0.67 + rung / 2)], "open"); },
    $: () => { const s = of("S"), w = reach(s)[1]; return letter([...s, ...stub(w, -over, ct)], "round"); },
    "¢": () => { const c = of("c"), w = reach(c)[1]; return letter([...c, ...stub(w, -over, top)], "round", "open"); },
    "£": () => { const w = F * 1.02, x = S / 2 + inside * 0.24, r = w - S2 / 2; return letter([stroke([[r, CAP * 0.7], [r, ct - H / 2], [x, ct - H / 2], [x, H / 2]], { mid: w / 2, tall: CAP * 0.6 }), box(0, 0, w, H), box(0, CAP * 0.4 - rung * 0.6, x + S / 2 + inside * 0.4, CAP * 0.4 + rung * 0.6)], "open"); },
    "¤": () => { const w = F * 0.98, k = Math.min(fine * 0.7, 90), l = mid - w / 2, r = w * 0.17; return letter([...bowl(r, l + r, w - r, l + w - r, { bar: k, up: k }), ...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => line(x! * w, l + y! * w, (0.5 + (x! - 0.5) * 0.52) * w, l + (0.5 + (y! - 0.5) * 0.52) * w, k))], "open"); },
    "¥": () => { const w = F * 1.12 + S * 0.1, y = CAP * 0.4, a = lean(w / 2, CAP - y, S), b = lean(w / 2, CAP - y, S2); return letter([slant(w / 2, y, a / 2, CAP, a), slant(w / 2, y, w - b / 2, CAP, b), box(w / 2 - S / 2, 0, w / 2 + S / 2, y + H * 0.3), box(w * 0.1, CAP * 0.32 - rung / 2, w * 0.9, CAP * 0.32 + rung / 2), box(w * 0.1, CAP * 0.14 - rung / 2, w * 0.9, CAP * 0.14 + rung / 2)], "slant"); },
    "€": () => { const w = F * 1.12, l = inside * 0.2, c = moved(round2(w, ct, -over, 0.4), l, 0); return letter([...c, box(0, CAP * 0.59 - rung / 2, l + w * 0.66, CAP * 0.59 + rung / 2), box(0, CAP * 0.41 - rung / 2, l + w * 0.62, CAP * 0.41 + rung / 2)], "open"); },
    "₺": () => { const w = F * 1.08, l = inside * 0.3, r = l + w - S2 / 2 - inside * 0.1, rise = 96, bar = (y: number) => poly("add", [0, y - rung / 2], [0, y + rung / 2], [l + w * 0.66, y + rise + rung / 2], [l + w * 0.66, y + rise - rung / 2]); return letter([stroke([[l + S / 2, CAP], [l + S / 2, H / 2], [r, H / 2], [r, CAP * 0.36]], { mid: l + w / 2, tall: CAP * 0.6 }), bar(CAP * 0.35), bar(CAP * 0.35 + rung * 2)], "open", "round"); },
    ƒ: () => { const x = Math.max(p.hook, inside * 0.24) + S / 2, w = S + inside * 0.5; return letter([stroke([[0, LOW + tail / 2], [x, LOW + tail / 2], [x, TALL - tail / 2], [x + w, TALL - tail / 2]], { bar: tail, tall: TALL }), box(x - S / 2 - inside * 0.24, X - Math.min(H, 110), x + w * 0.85, X)], "open"); },

    "%": percent(2), "‰": percent(3),
    "+": () => letter([level(mid), upright(mid, q)], "open"),
    "−": () => letter([level(mid)], "open"),
    "±": () => { const y = mid + t * 0.45, h = q * 0.84; return letter([level(y), upright(y, h), box(0, y - h - t * 1.45, M, y - h - t * 0.45)], "open"); },
    "=": () => { const off = Math.max(t * 0.98, q * 0.42); return letter([level(mid + off), level(mid - off)], "open"); },
    "×": () => { const k = q * 0.76; return letter([line(q - k, mid - k, q + k, mid + k, t), line(q - k, mid + k, q + k, mid - k, t)], "open"); },
    "÷": () => { const w = Math.min(S * 1.05, 190), off = t / 2 + Math.max(34, w * 0.3); return letter([level(mid), dot(q - w / 2, mid + off, w), dot(q - w / 2, mid - off - Math.max(w * 0.92, H * 1.1), w)], "open"); },
    "<": () => letter(less(), "open"),
    ">": () => letter(facing(less()), "open"),
    "¬": () => letter([level(mid + t / 2), box(M - t, mid - q * 0.72, M, mid + t / 2)], "open"),
    "~": () => { const w = q, a = 62, n = Math.round, edge = (y: number) => [{ x: 0, y: n(y - a * 0.5) }, { x: n(w * 0.62), y: n(y + a * 2.6) }, { x: n(w * 1.38), y: n(y - a * 2.6) }, { x: n(2 * w), y: n(y + a * 0.5) }] as const, [a0, a1, a2, a3] = edge(mid + t / 2), [b0, b1, b2, b3] = edge(mid - t / 2); return letter([{ ink: "add", nodes: [{ ...a0, out: a1 }, { ...a3, in: a2 }, { ...b3, out: b2 }, { ...b0, in: b1 }] }], "open"); },
    "^": () => { const w = Math.max(F * 0.9, S * 2.2), k = lean(w / 2, 300, S * 0.86); return letter([slant(k / 2, CAP - 300, w / 2, CAP, k), slant(w - k / 2, CAP - 300, w / 2, CAP, k)], "open"); },
    "/": () => letter([slant(0, -70, CAP * 0.5, TALL, lean(CAP * 0.5, 810, S * 0.82))], "none"),
    "\\": () => letter([slant(CAP * 0.5, -70, 0, TALL, lean(CAP * 0.5, 810, S * 0.82))], "none"),
    // Between raised and lowered figures it stands as in ½: their own room is taken back.
    "⁄": () => { const shapes = [slant(0, 0, slashW, CAP, slashT)], [l, r] = reach(shapes); return { ...letter(shapes, "back"), pull: [slashGap - slashW * 0.2 + l, slashW * 0.62 + slashT * 0.5 - (r - slashW * 0.2)] }; },
    "|": () => letter([box(0, low - 20, S * 0.8, high + 20)], "flat"),
    "¦": () => { const m = (low + high) / 2; return letter([box(0, low - 20, S * 0.8, m - 56), box(0, m + 56, S * 0.8, high + 20)], "flat"); },
    "[": () => letter(square(), "flat", "open"),
    "]": () => letter(facing(square()), "open", "flat"),
    "{": () => letter(curly(), "open"),
    "}": () => letter(facing(curly()), "open"),
    _: () => letter([box(0, -80 - Math.min(H, 100), 500, -80)], "none"),
    "@": () => {
      const k = Math.min(fine * 0.62, 78), w = Math.max(OC * 1.32, CAP * 1.02) + S * 0.2, b = LOW + 70, h = CAP - b, l = w * 0.25, r = w - k * 0.5 - Math.max(k * 1.4, w * 0.15), foot = b + h * 0.27, head = b + h * 0.72;
      return letter([stroke([[w * 0.78, b + k / 2], [k / 2, b + k / 2], [k / 2, CAP - k / 2], [w - k / 2, CAP - k / 2], [w - k / 2, foot + k / 2], [r - k / 2, foot + k / 2]], { bar: k, up: k }), ...bowl(l, foot, r, head, { bar: k, up: k }), box(r - k, foot, r, head)], "round");
    },
    "§": () => { const k = 0.62, a = mini("S", k, 0, CAP * (1 - k)), b = mini("S", k, 0, -110); return letter([...b.shapes, ...a.shapes], "open"); },
    "¶": () => { const k = Math.min(S * 0.8, 120), r = F * 0.62 + k, off = k + Math.max(40, inside * 0.24), y = CAP * 0.4, bend = p.round * (CAP - y) / 2; return letter([contour([{ x: 0, y, rx: bend, ry: bend }, { x: 0, y: CAP, rx: bend, ry: bend }, { x: r, y: CAP }, { x: r, y }]), box(r - k, -100, r, CAP), box(r, CAP - Math.min(H, 90), r + off, CAP), box(r + off - k, -100, r + off, CAP)], "round", "flat"); },
    "©": circled("C", 0.5), "®": circled("R", 0.48),
    "™": () => { const a = mini("T", 0.46, 0, CAP * 0.54), b = mini("M", 0.46, a.w + Math.max(20, inside * 0.1), CAP * 0.54); return letter([...a.shapes, ...b.shapes], "open"); },
    "*": star,
    "°": () => { const k = Math.min(fine * 0.62, 76), w = 170 + k * 1.3; return letter(bowl(0, ct - w, w, ct, { bar: k, up: k }), "open"); },
    "•": () => { const w = Math.max(210, S * 1.5); return letter([dot(0, X * 0.5 - w / 2, w, w)], "open"); },
    "·": () => letter([dot(0, X * 0.5 - dotHigh / 2)], "flat"),
    "…": () => { const off = S * 1.12 + inside * 0.62; return letter([dot(0, 0), dot(off, 0), dot(off * 2, 0)], "flat"); },
    "–": dash(Math.max(C * 0.92, 300)), "—": dash(Math.max(C * 1.7, 560)),
    "†": dagger(1), "‡": dagger(2),
    "‚": () => letter(comma(), "flat"), "„": () => letter(twice(comma()), "flat"),
    "’": () => letter(raised(), "flat"), "”": () => letter(twice(raised()), "flat"),
    "‘": () => letter(opening(), "flat"), "“": () => letter(twice(opening()), "flat"),
    "‹": () => letter(guillemet(), "open"), "›": () => letter(facing(guillemet()), "open"),
    "«": () => letter(guillemets(), "open"), "»": () => letter(facing(guillemets()), "open"),
    "¡": () => { const s = of("!"); return letter(turned(s, S * 1.12, Math.max(X, CAP - 240)), "flat"); },
    "¿": () => { const s = of("?"); return letter(turned(s, reach(s)[1], Math.max(X, CAP - 240)), "open"); },
    ...Object.fromEntries([..."⁰¹²³⁴⁵⁶⁷⁸⁹"].map((c, i) => [c, raisedFigure(String(i))])), ...Object.fromEntries([..."₀₁₂₃₄₅₆₇₈₉"].map((c, i) => [c, loweredFigure(String(i))])),
    ...Object.fromEntries([..."¼½¾⅓⅔⅛⅜⅝⅞"].map((c) => { const [a, b] = c.normalize("NFKC").split("⁄") as [string, string]; return [c, fraction(a, b)]; })),
    ª: () => letter(mini("a", 0.62, 0, CAP - X * 0.62).shapes, "open"),
    º: () => letter(mini("o", 0.62, 0, CAP - X * 0.62).shapes, "open"),
    "`": accent("à"), "´": accent("á"), "¨": accent("ä"), "¯": accent("ā"), "¸": accent("ç"), "ˆ": accent("â"), "˜": accent("ã"),
  };
}

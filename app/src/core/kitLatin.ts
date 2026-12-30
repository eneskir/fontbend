/** The alphabet's accents, and the letters of European languages that are more than a letter with an accent. */
import type { KitParts, Letter } from "./kit";
import type { Shape } from "./shapes";

/** Accents by their combining code point, and the characters each letter below is made for. */
const GRAVE = 0x300, ACUTE = 0x301, CIRCUMFLEX = 0x302, TILDE = 0x303, MACRON = 0x304, BREVE = 0x306, DOT = 0x307, DIAERESIS = 0x308, RING = 0x30a, DOUBLE_ACUTE = 0x30b, CARON = 0x30c;
const COMMA = 0x326, CEDILLA = 0x327, OGONEK = 0x328;

/** Every letter that is a letter and its accent, from Western and Central Europe, Turkish, Romanian and Welsh. */
const ACCENTED = "ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĨĩĪīĬĭĮįİĴĵĶķĹĺĻļŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžȘșȚțẀẁẂẃẄẅỲỳ";
/** Letters that take a comma where Unicode says cedilla. */
const WITH_COMMA = "ĢĶķĻļŅņŖŗ";

export type Accent = {
  /** The letter under it, the dotless one for i and j. */
  readonly base: string;
  /** The accent's shapes for a letter whose ink reaches from `l` to `r`, and up to `top` where the accent is the user's own. */
  readonly draw: (l: number, r: number, top?: number) => readonly Shape[];
  /** Whether it runs into the letter; one that doesn't can be drawn apart from it. */
  readonly joined: boolean;
  /** Set where it is the user's own drawing. */
  readonly own?: true;
};

/** Accented letter → its base, for every one the alphabet has. */
const BASE: ReadonlyMap<string, string> = new Map([...ACCENTED].map((c): [string, string] => {
  const base = c.normalize("NFD")[0]!;
  return [c, c === "į" || c === "Į" ? base : base === "i" ? "ı" : base === "j" ? "ȷ" : base];
}).concat([["i", "ı"], ["j", "ȷ"]]));

export function kitAccents(p: KitParts): ReadonlyMap<string, Accent> {
  const { S, H, X, CAP, TALL, LOW, over, inside, round, box, poly, contour, dot, mapped } = p;
  /** An accent's stroke on a slope and on the level: thinner than the letter's, so a heavy letter's accents stay clear. */
  const thick = Math.min(S * 0.86, 138), thin = Math.min(H * 0.86, 88), high = 128;
  const flip = (shapes: readonly Shape[], m: number) => mapped(shapes, (x, y) => [2 * m - x, y]);
  const over180 = (shapes: readonly Shape[], y: number) => mapped(shapes, (x, at) => [x, 2 * y - at]);

  const acute = (m: number, y: number, w = thick) => [poly("add", [m - w * 0.6 - 8, y], [m - w * 0.2 + 10, y + high], [m + w * 0.85 + 10, y + high], [m + w * 0.12 - 8, y])];
  const roof = (m: number, y: number) => {
    const half = Math.max(thick * 1.12 + 22, inside * 0.36), foot = thick * 0.82, tip = thick * 0.42;
    return [poly("add", [m - half, y], [m - tip, y + high], [m + tip, y + high], [m + half, y], [m + half - foot, y], [m, y + high * 0.56], [m - half + foot, y])];
  };
  const wave = (m: number, y: number): Shape[] => {
    const w = Math.max(inside * 0.42, S * 0.72) + 14, a = 40, low = y + thin * 0.95;
    const n = Math.round, edge = (up: number) => ({ from: { x: n(m - w), y: n(low + up) }, c1: { x: n(m - w * 0.42), y: n(low + up + a * 2.5) }, c2: { x: n(m + w * 0.42), y: n(low + up - a * 1.5) }, to: { x: n(m + w), y: n(low + up + a) } });
    const top = edge(0), foot = edge(-thin * 0.95);
    return [{ ink: "add", nodes: [{ ...top.from, out: top.c1 }, { ...top.to, in: top.c2 }, { ...foot.to, out: foot.c2 }, { ...foot.from, in: foot.c1 }] }];
  };
  const bar = (m: number, y: number) => { const half = Math.max(inside * 0.4, S * 0.62) + 10; return [box(m - half, y + 14, m + half, y + 14 + thin)]; };
  const dots = (m: number, y: number) => { const w = S * 0.98, off = Math.max(w * 0.62 + 14, inside * 0.3); return [dot(m - off - w / 2, y, w), dot(m + off - w / 2, y, w)]; };
  const bow = (m: number, y: number) => {
    const w = Math.max(S * 1.6, inside * 0.95) + S * 0.4, t = Math.min(S * 0.42, H * 0.42, 54), h = 118, l = m - w / 2, r = l + w, rx = Math.max(0.35, round) * w / 2, ry = Math.min(h, Math.max(0.35, round) * h);
    const inner = { y: y + t * 1.7, rx: Math.max(0, rx - t * 1.5), ry: Math.max(0, ry - t * 1.7) };
    return [contour([{ x: l, y: y + h }, { x: l, y, rx, ry }, { x: r, y, rx, ry }, { x: r, y: y + h }, { x: r - t * 1.5, y: y + h }, { x: r - t * 1.5, ...inner }, { x: l + t * 1.5, ...inner }, { x: l + t * 1.5, y: y + h }])];
  };
  const ring = (m: number, y: number) => {
    const t = Math.min(thin, thick) * 0.62, r = 46 + t, k = Math.max(0.35, round), at = (d: number, ink: Shape["ink"]) => contour([[-d, r - d], [-d, r + d], [d, r + d], [d, r - d]].map(([x, z]) => ({ x: m + x!, y: y + z!, rx: k * d, ry: k * d })), ink);
    return [at(r, "add"), at(r - t, "cut")];
  };
  const two = (m: number, y: number) => { const w = Math.min(thick, 96), off = w * 0.62 + 24; return [...acute(m - off, y, w), ...acute(m + off, y, w)]; };
  const cedilla = (m: number, foot: number) => {
    const w = Math.max(26, Math.min(S * 0.62, 84)), up = Math.max(24, Math.min(H * 0.6, 54)), low = LOW + 14, r = m + w * 0.5, l = m - w * 0.5 - Math.max(34, w * 0.7), rx = Math.max(0.3, round) * w * 1.1, ry = Math.max(0.3, round) * up * 1.3;
    return [contour([{ x: l, y: low }, { x: l, y: low + up }, { x: r - w, y: low + up, rx: Math.min(rx * 0.3, 14), ry: Math.min(ry * 0.3, 14) }, { x: r - w, y: foot + 12 }, { x: r, y: foot + 12 }, { x: r, y: low, rx, ry }])];
  };
  const comma = (m: number, y: number) => { const w = Math.min(S * 0.98, 112); return [poly("add", [m - w * 0.42, y], [m + w * 0.58, y], [m + w * 0.12, y - 134], [m - w * 0.46, y - 134])]; };

  const free = Math.max(56, H * 0.7), above = CAP + free, small = X + free, tall = TALL + 48;
  const draws: Readonly<Record<number, (m: number, y: number) => readonly Shape[]>> = {
    [GRAVE]: (m, y) => flip(acute(m, y), m), [ACUTE]: acute, [CIRCUMFLEX]: roof, [CARON]: (m, y) => over180(roof(m, y), y + high / 2), [TILDE]: wave, [MACRON]: bar,
    [BREVE]: bow, [DOT]: (m, y) => [dot(m - S * 0.56, y)], [DIAERESIS]: dots, [RING]: (m, y) => ring(m, y - 14), [DOUBLE_ACUTE]: two,
  };
  const out = new Map<string, Accent>();
  for (const c of ACCENTED) {
    const mark = c.normalize("NFD").codePointAt(1)!, base = BASE.get(c)!, upper = base === base.toUpperCase() && base !== "ı" && base !== "ȷ";
    // The accent stands over the middle of the letter; whole units keep it the same shape over every letter.
    const middle = (l: number, r: number) => Math.round((l + r) / 2);
    if (mark === CEDILLA && !WITH_COMMA.includes(c) && c !== "ģ") out.set(c, { base, joined: true, draw: (l, r) => cedilla(middle(l, r), -over) });
    else if (mark === OGONEK) {
      const w = Math.max(26, Math.min(S * 0.62, 84)), end = "ĄąŲų".includes(c) ? 1 : 0.62;
      // Its hook turns the other way, and it hangs from the letter's right end where there is a stroke there.
      out.set(c, { base, joined: true, draw: (l, r) => { const m = Math.round("Įį".includes(c) ? (l + r) / 2 : l + (r - l) * end - w * (end === 1 ? 0.62 : 0)); return flip(cedilla(m, "ĘęŲ".includes(c) ? -over : 0), m); } });
    } else if (c === "ģ") out.set(c, { base, joined: false, draw: (l, r) => { const m = middle(l, r); return mapped(comma(m, small), (x, y) => [2 * m - x, 2 * small - y]); } });
    else if (mark === COMMA || mark === CEDILLA) out.set(c, { base, joined: false, draw: (l, r) => comma(middle(l, r), -58) });
    else {
      const y = upper ? above : "hl".includes(base) ? tall : small, lift = mark === DIAERESIS && !upper ? 10 : 0, draw = draws[mark]!;
      out.set(c, { base, joined: false, draw: (l, r) => draw(middle(l, r), y + lift) });
    }
  }
  const dotAt = Math.max(X + H * 0.75 + 20, CAP - S * 0.9);
  out.set("i", { base: "ı", joined: false, draw: (l, r) => [dot(Math.round((l + r) / 2) - S * 0.56, dotAt)] });
  out.set("j", { base: "ȷ", joined: false, draw: (_, r) => [dot(r - S * 1.06, dotAt)] });
  // į keeps its dot over the hook.
  const hook = out.get("į")!;
  out.set("į", { ...hook, base: "i" });
  return out;
}

/** Letters of European languages with a drawing of their own. */
export function kitLatin(p: KitParts, table: Readonly<Record<string, () => Letter>>): Record<string, () => Letter> {
  const { S, S2, H, X, N, C, O, OC, CAP, TALL, LOW, inside, wide, narrow, over, top, ct, tail, hook, c3, box, poly, letter, stroke, bowl, slant, lean, loop, moved, smallA, smallE, stemmed, arch, cup, kay, notch, three } = p;
  const of = (c: string) => table[c]!().shapes;
  const minus = Math.min(H * 0.8, (TALL - X) * 0.4), rail = X + (TALL - X - minus) * 0.6, slash = Math.min(S, H * 1.15) * 0.62;
  /** A short upright beside a tall letter, the form ď, ľ and ť take their caron in. */
  const tick = (x: number, head: number) => { const w = Math.min(S * 0.8, 104); return poly("add", [x + w * 0.1, head - 178], [x + w * 0.22, head], [x + w * 1.22, head], [x + w * 0.62, head - 178]); };
  const beside = Math.max(26, inside * 0.16);
  /** The slash of ø. Where little is open it is thinner and nearer the middle of that, so both sides of it stay open. */
  const crossed = (w: number, foot: number, head: number) => {
    const open = w - S - S2, by = Math.max(0, (S - S2) / 2 - open * 0.28);
    return slant(w * 0.14 + by, foot - 34, w * 0.86 + by, head + 34, Math.min(open * 0.6, lean(w * 0.72, head - foot + 68, slash)));
  };
  const cut = (l: number, r: number, y: number, rise: number, t: number) => poly("add", [l, y - t / 2], [l, y + t / 2], [r, y + rise + t / 2], [r, y + rise - t / 2]);

  return {
    ȷ: () => letter([stroke([[hook + S / 2, X], [hook + S / 2, LOW + tail / 2], [0, LOW + tail / 2]], { bar: tail })], "none", "flat"),
    ď: () => { const d = of("d"); return letter([...d, tick(O + beside, TALL)], "round", "none"); },
    ľ: () => letter([...of("l"), tick(S + beside, TALL)], "flat", "none"),
    Ľ: () => letter([...of("L"), tick(S + beside * 1.4, CAP)], "flat", "open"),
    ť: () => letter([...of("t"), tick(inside * 0.24 + S + beside * 0.8, TALL + 20)], "open", "none"),
    Æ: () => {
      const e = C * 0.6 + S * 0.1, w = e + narrow * 0.94, sa = lean(e, CAP, S), y = CAP * 0.2, m = CAP * 0.51, at = (h: number) => sa / 2 + e * (h / CAP);
      return letter([slant(sa / 2, 0, e + sa / 2, CAP, sa), box(at(y + H / 2), y, e + S / 2, y + H), box(e, 0, e + S, CAP), box(e, CAP - c3, w, CAP), box(e, m - c3 / 2, w - narrow * 0.08, m + c3 / 2), box(e, 0, w, c3)], "slant", "open");
    },
    æ: () => { const at = O * 0.96 - S2; return letter([...smallA(), ...moved(smallE(), at, 0)], "round"); },
    Œ: () => {
      const e = OC * 0.66, w = e + narrow * 0.94, m = CAP * 0.51;
      return letter([stroke([[e + S / 2, CAP - H / 2], [S / 2, CAP - H / 2], [S / 2, H / 2], [e + S / 2, H / 2]], {}), box(e, 0, e + S, CAP), box(e, CAP - c3, w, CAP), box(e, m - c3 / 2, w - narrow * 0.08, m + c3 / 2), box(e, 0, w, c3)], "round", "open");
    },
    œ: () => letter([...bowl(0, -over, O, top), ...moved(smallE(), O - S2, 0)], "round"),
    Ø: () => letter([...bowl(0, -over, OC, ct), crossed(OC, 0, CAP)], "round"),
    ø: () => letter([...bowl(0, -over, O, top), crossed(O, 0, X)], "round"),
    Ð: () => { const m = CAP * 0.51, t = c3; return letter([...of("D"), box(-inside * 0.24, m - t / 2, S + wide * 0.42, m + t / 2)], "open", "round"); },
    Đ: () => table.Ð!(),
    đ: () => letter([...of("d"), box(O - S2 - inside * 0.5, rail, O + inside * 0.22, rail + minus)], "round", "open"),
    ð: () => {
      const d = lean(O * 0.5, TALL - X * 0.55, S2), mid = O * 0.5, y = X + (TALL - X) * 0.52, half = Math.max(inside * 0.36, S2 * 0.8), t = minus * 0.8;
      return letter([...bowl(0, -over, O, X * 0.94), slant(O - S2 / 2 - (d - S2) / 2, X * 0.5, O * 0.2 + d * 0.3, TALL, d), cut(mid - half, mid + half, y - half * 0.2, half * 0.4, t)], "round");
    },
    Þ: () => letter([loop(narrow + S2 * 0.9, CAP * 0.19, CAP * 0.79, Math.min(H, CAP * 0.17)), box(0, 0, S, CAP)], "flat", "round"),
    þ: () => letter(stemmed(0, LOW, TALL, "left"), "flat", "round"),
    ß: () => {
      const w = N + inside * 0.06, t = three(TALL), m = TALL * 0.53, r = w - S2 / 2, r1 = r - inside * 0.1, from = S + (w - S - S2) * 0.3;
      return letter([stroke([[S / 2, 0], [S / 2, TALL - t / 2], [r1, TALL - t / 2], [r1, m], [from, m]], { mid: w / 2, bar: t, tall: TALL * 0.55 }), stroke([[from, m], [r, m], [r, -over + t / 2], [from, -over + t / 2]], { mid: w / 2, bar: t })], "flat", "round");
    },
    ẞ: () => {
      const w = narrow + S2 * 0.95, m = CAP * 0.53, d = lean(w * 0.3, CAP - m, S2), from = S + (w - S - S2) * 0.32, x = w * 0.94;
      return letter([stroke([[S / 2, 0], [S / 2, CAP - c3 / 2], [x, CAP - c3 / 2]], { bar: c3 }), slant(from + d / 2, m - 1, x - d / 2, CAP - c3 + 1, d), stroke([[from, m - c3 / 2], [w - S2 / 2, m - c3 / 2], [w - S2 / 2, -over + c3 / 2], [from, -over + c3 / 2]], { mid: w / 2, bar: c3 })], "flat", "round");
    },
    Ł: () => letter([...of("L"), cut(-inside * 0.24, S + inside * 0.44, CAP * 0.38, CAP * 0.17, Math.min(H, 110) * 0.92)], "open"),
    ł: () => letter([box(0, 0, S, TALL), cut(-inside * 0.24, S + inside * 0.24, TALL * 0.4, TALL * 0.15, Math.min(H, 110) * 0.92)], "open"),
    Ħ: () => { const y = CAP * 0.51 + H / 2, t = Math.min(H * 0.8, (CAP - y) * 0.42), at = y + (CAP - y - t) * 0.55; return letter([...of("H"), box(-inside * 0.2, at, C + inside * 0.2, at + t)], "open"); },
    ħ: () => letter([...arch(0, N), box(0, 0, S, TALL), box(-inside * 0.24, rail, S + inside * 0.5, rail + minus)], "open", "flat"),
    Ŧ: () => { const w = C * 0.98, half = Math.max(w * 0.3, S / 2 + 40), t = Math.min(H, CAP * 0.16); return letter([...of("T"), box(w / 2 - half, CAP * 0.4 - t / 2, w / 2 + half, CAP * 0.4 + t / 2)], "open"); },
    ŧ: () => { const l = inside * 0.24, t = Math.min(H * 0.8, X * 0.16); return letter([...of("t"), box(0, X * 0.42, l + (S + inside * 0.52) * 0.95, X * 0.42 + t)], "open"); },
    Ŋ: () => { const w = C * 0.96, r = w - S2 / 2, t = Math.min(H, 120); return letter([stroke([[S / 2, CAP * 0.45], [S / 2, ct - H / 2], [r, ct - H / 2], [r, LOW * 0.75 + t / 2], [r - S2 / 2 - hook, LOW * 0.75 + t / 2]], { mid: w / 2, join: [1] }), ...notch(S, ct - H, 1, 1, S), box(0, 0, S, CAP)], "flat"); },
    ŋ: () => { const r = N - S2 / 2; return letter([stroke([[S / 2, X * 0.45], [S / 2, top - H / 2], [r, top - H / 2], [r, LOW + H / 2], [r - S2 / 2 - hook, LOW + H / 2]], { mid: N / 2, join: [1] }), ...notch(S, top - H, 1, 1, S), box(0, 0, S, X)], "flat"); },
    Ĳ: () => { const at = S + Math.max(inside * 0.52, (S - S2) / 2 + 24); return letter([...of("I"), ...moved(of("J"), at, 0)], "flat"); },
    ĳ: () => { const at = S + inside * 0.42; return letter([...of("i"), ...moved(of("j"), Math.max(at, at - hook + inside * 0.3), 0)], "flat"); },
    ĸ: () => letter(kay(S + inside * 1.02 + S2 * 0.5, X, X), "flat", "slant"),
    ŉ: () => { const w = Math.min(S, 104); return letter([poly("add", [w * 0.1, CAP - 190], [w * 0.3, CAP], [w * 1.2, CAP], [w * 0.62, CAP - 190]), ...moved(of("n"), w * 0.7 + inside * 0.24, 0)], "open", "flat"); },
    Ŀ: () => letter([...of("L"), p.dot(S + inside * 0.3, CAP * 0.5 - S * 0.5)], "flat", "open"),
    ŀ: () => letter([...of("l"), p.dot(S + inside * 0.26, X * 0.5 - S * 0.5)], "flat"),
    ſ: () => { const l = inside * 0.24, w = S + inside * 0.5; return letter([stroke([[l + S / 2, 0], [l + S / 2, TALL - H / 2], [l + w, TALL - H / 2]], {}), box(0, X - H, l + S / 2, X)], "open"); },
    µ: () => letter([...cup(N), box(N - S2, 0, N, X), box(0, LOW, S, X)], "flat"),
  };
}

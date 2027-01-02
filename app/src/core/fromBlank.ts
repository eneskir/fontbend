/**
 * What a font drawn from nothing is helped with (core/blank): the ready alphabet's letter to draw over, in strokes as
 * wide as the letters already there, the drawn letters one more can start from, and its accented letters.
 */
import { BLANK_CHARS } from "./blank";
import { UNSEEN } from "./cellWord";
import { isOwnAlphabet, type EditorState } from "./editor";
import { accentsOf, CAP, KIT, KIT_CHARS, KIT_RANGE, kitLetters, rootOf, drawnOf, type Kit } from "./kit";
import type { Drawing, Drawings } from "./draw";
import { SIGN, withDotless, withOwnAccents } from "./ownAccents";
import { handOf, mapped, SHEET_SIGNS, sheetSigns } from "./ownSigns";
import { boxOf, flipped, inkBoxOf, moveNodes } from "./shapeEdit";
import { drawnOutline, type Drawn, type Shape } from "./shapes";

/** How wide the ink of the outline `d` is where the line at `at` first meets it; null where it meets none. */
function strokeAt(d: string, at: number, upright: boolean): number | null {
  const hits: number[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const [a, b, p, q] = upright ? [y0, y1, x0, x1] : [x0, x1, y0, y1];
    if (a > at !== b > at) hits.push(p + ((at - a) / (b - a)) * (q - p));
  };
  let x = 0, y = 0, sx = 0, sy = 0;
  for (const [, cmd, args] of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    const p = (args!.match(/-?[0-9.]+/g) ?? []).map(Number);
    if (cmd === "M") [sx, sy] = [x, y] = [p[0]!, p[1]!];
    else if (cmd === "L") { line(x, y, p[0]!, p[1]!); [x, y] = [p[0]!, p[1]!]; }
    else if (cmd === "Q") {
      const [cx, cy, ex, ey] = p as [number, number, number, number], STEPS = 8;
      let px = x, py = y;
      for (let i = 1; i <= STEPS; i++) {
        const u = i / STEPS, v = 1 - u, qx = v * v * x + 2 * u * v * cx + u * u * ex, qy = v * v * y + 2 * u * v * cy + u * u * ey;
        line(px, py, qx, qy);
        [px, py] = [qx, qy];
      }
      [x, y] = [ex, ey];
    } else { line(x, y, sx, sy); [x, y] = [sx, sy]; }
  }
  hits.sort((a, b) => a - b);
  return hits.length > 1 ? hits[1]! - hits[0]! : null;
}

/** Letters whose first stroke stands upright halfway up, and those with a level one in their middle, the clearest first. */
const UPRIGHT = [..."nlhimruıoHNIELDFPRBKOCbdpqce"], LEVEL = [..."oOecHEzZTtDC"];
const within = (part: "stem" | "bar", v: number) => Math.round(Math.min(KIT_RANGE[part].max, Math.max(KIT_RANGE[part].min, v)));

/** The ready alphabet with strokes as wide as those of the letters in `own`. */
export function guideKit(own: Drawings): Kit {
  const first = (chars: readonly string[], of: (d: string, c: string) => number | null) => { for (const c of chars) { const v = own[c] && of(own[c].d, c); if (v) return v; } return null; };
  const stem = first(UPRIGHT, (d, c) => strokeAt(d, /\p{Lu}/u.test(c) ? CAP * 0.4 : KIT.small / 2, true));
  if (!stem) return KIT;
  const bar = first(LEVEL, (d, c) => { const b = boxOf(drawnOf(own[c]!)?.shapes ?? []); return b && strokeAt(d, (b.l + b.r) / 2, false); }) ?? (stem * KIT.bar) / KIT.stem;
  return { ...KIT, stem: within("stem", stem), bar: within("bar", bar) };
}

/** The letters of the ready alphabet to draw over. */
export const guideLetters = (kit: Kit): ReadonlyMap<string, Drawn> => kitLetters(kit, {}, BLANK_CHARS);

/** `own` with the accented letters of every letter in it that the user did not draw themself. */
export function withAccented(own: Drawings): Drawings {
  const all = withDotless(own), missing = [...KIT_CHARS].filter((c) => { const root = rootOf(c); return !own[c] && root !== undefined && !!all[root]; });
  if (!missing.length) return all;
  const made = [...kitLetters(guideKit(own), all, missing)].flatMap(([c, letter]): [string, Drawing][] => { const o = drawnOutline(letter); return o ? [[c, { ...o, shapes: letter.shapes }]] : []; });
  return { ...all, ...Object.fromEntries(made) };
}

/** Whether `font` is an alphabet of the user's own begun empty, with a box for every letter still to draw. */
export const begunEmpty = (s: EditorState): boolean => !s.settings.kit && isOwnAlphabet(s);

/** Whether an alphabet begun empty has no letter yet, so its file holds only empty boxes (core/build). */
export const nothingDrawn = (s: EditorState): boolean => begunEmpty(s) && !Object.keys(s.settings.drawings).length;

/** The letters of `text` the font has no shape for, `chars` being those of its file: in an alphabet begun empty, also those still to draw. */
export function lackedLetters(s: EditorState, text: string, chars: ReadonlySet<number>): string[] {
  const own = begunEmpty(s) ? withAccented(s.settings.drawings) : null;
  return [...new Set(text)].filter((c) => /\S/u.test(c) && !UNSEEN.test(c) && !(own ? c in own : chars.has(c.codePointAt(0)!)));
}

/** What the alphabet's own rules (core/kit) make of signs drawn by hand, and what each needs. */
const FOLLOW: Readonly<Record<string, string>> = {
  ":": ".", ";": ".,", "…": ".", "·": ".", ")": "(", "]": "[", "}": "{", ">": "<", "‹": "›", "›": "‹", "«": "‹", "»": "‹", "‚": ",", "„": ",", "’": ",", "”": ",", "‘": ",", "“": ",", "¡": "!", "¿": "?",
  "¹": "1", "²": "2", "³": "3", "ª": "a", "º": "o",
};
/** Loose accents, each taken off a letter that wears it. */
const LOOSE = "`´¨¯¸ˆ˜", WEARS = (sign: string) => Object.entries(SIGN).find(([, s]) => s === sign)![0];
const wearers = (own: Drawings, sign: string): readonly string[] => Object.keys(own).filter((c) => { const parts = c.normalize("NFD"); return parts.length === 2 && String(parts.codePointAt(1)) === WEARS(sign); });
/** The room beside a sign, as a sheet's reader leaves it (core/handwriting); lines that go on into the next have little. */
const ROOM = 60, ON = 10;

/** The signs that follow from those in `own` and are not among them, as they would have been written: what the handwriting sheets leave out. */
export function signsFrom(own: Drawings): Drawings {
  const kit = guideKit(own), to = (shapes: readonly Shape[], x: number, y: number) => mapped(shapes, (a, b) => [a + x, b + y]);
  const made = new Map<string, readonly Shape[]>(Object.entries(sheetSigns(handOf(own, to, { small: kit.small, capital: CAP }, { stem: kit.stem, bar: kit.bar, small: Math.min(kit.stem * 1.34, Math.max(kit.stem, 205)) }), { small: kit.small, capital: CAP })).map(([c, s]) => [c, s.shapes]));
  const outline = (c: string, shapes: readonly Shape[]): [string, Drawing][] => {
    const box = inkBoxOf(shapes), room = c === "_" ? ON : ROOM, o = box && drawnOutline({ shapes: to(shapes, room - box.l, 0), advance: box.r - box.l + 2 * room });
    return o ? [[c, o]] : [];
  };
  const first = Object.fromEntries([...made].flatMap(([c, shapes]) => outline(c, shapes))), all = { ...first, ...own };
  const loose = new Map([...LOOSE].flatMap((c) => { const from = own[c] ? [] : wearers(own, c); return from.length ? [[c, from] as const] : []; }));
  const rest = Object.keys(FOLLOW).filter((c) => !all[c] && [...FOLLOW[c]!].every((from) => all[from]));
  const letters = Object.fromEntries(["x", "H", ...[...loose.values()].flat()].flatMap((c) => (own[c] ? [[c, own[c]!]] : []))), marks = loose.size ? withOwnAccents(accentsOf(kit), letters, kit.small) : null;
  const accents = [...loose].flatMap(([c, from]) => { const mark = from.map((l) => marks!.get(l)).find((m) => m?.own); return mark?.own ? outline(c, mark.draw(0, kit.stem)) : []; });
  // Only what they are made of and what says how tall the letters are: reading every letter for its accent takes far longer.
  const near = Object.fromEntries(["x", "H", ...rest.flatMap((c) => [...FOLLOW[c]!])].flatMap((c) => (all[c] ? [[c, all[c]!]] : [])));
  return { ...first, ...Object.fromEntries([...kitLetters(kit, near, rest)].flatMap(([c, { shapes }]) => outline(c, shapes))), ...Object.fromEntries(accents) };
}

/** `own` with letters written on a sheet, and the signs that follow from them; one that followed from what was there before is made anew. */
export function withWritten(own: Drawings, written: Drawings): Drawings {
  const follows = new Set([...SHEET_SIGNS, ...LOOSE, ...Object.keys(FOLLOW)]), before = signsFrom(Object.fromEntries(Object.entries(own).filter(([c]) => !follows.has(c))));
  const drawn = { ...Object.fromEntries(Object.entries(own).filter(([c, o]) => before[c]?.d !== o.d)), ...written };
  return { ...drawn, ...signsFrom(drawn) };
}

/** How a letter turns into another: as it is, turned over left to right, top to bottom, or both. */
type Turned = "" | "|" | "-" | "+";
/** The letters each one can start from, the nearest first; a sign after one says how it turns. */
const NEAR: Readonly<Record<string, string>> = {
  a: "d q o", b: "d| p- h o", c: "o e", d: "b| q- a o", e: "c o", f: "t r l", g: "q y j o", h: "n b l", i: "ı l j", ı: "i n l", j: "i g l", k: "h l x", l: "i h I", m: "n h r", n: "h m u+ r", o: "O c e",
  p: "q| b- n o", q: "p| d- g o", r: "n m i", s: "S z", t: "f l", u: "n+ y", v: "V w y", w: "W v", x: "X v", y: "v u g", z: "Z",
  A: "V- H", B: "P R E D", C: "O G c", D: "O B P", E: "F L B", F: "E P", G: "C O", H: "I N E", I: "H l", İ: "I", J: "U I", K: "H R X", L: "E I", M: "N H W-", N: "H M", O: "o Q C D", P: "R B F D", Q: "O", R: "P B K",
  S: "s", T: "I L", U: "J H", V: "v A- W", W: "w V M-", X: "x K", Y: "V X", Z: "z",
  0: "O 8", 1: "I l", 2: "Z z", 3: "8 B", 4: "1", 5: "S 3", 6: "9+ 8 0", 7: "1 Z", 8: "3 0 S", 9: "6+ 8 0",
  ",": ". ;", ":": ". ;", ";": ", :", "!": ". 1", "?": "! 2", "\"": "'", "'": "\"", "-": "E", "(": ")| C", ")": "(|", "&": "8",
};
const ways: Readonly<Record<Turned, readonly ("across" | "down")[]>> = { "": [], "|": ["across"], "-": ["down"], "+": ["across", "down"] };

/** The letters in `own` that `char` can start from, at most `most` of them, each as it would come. */
export function nearLetters(own: Drawings, char: string, most: number): readonly { readonly char: string; readonly drawn: Drawn }[] {
  // Turned over top to bottom, a letter keeps between the lines its own kind stands on.
  const tall = /[\p{Lu}\p{N}]/u.test(char) ? CAP : KIT.small;
  return (NEAR[char]?.split(" ") ?? []).flatMap((entry) => {
    const from = entry[0]!, way = entry.slice(1) as Turned, drawing = own[from], drawn = drawing && drawnOf(drawing);
    if (!drawn?.shapes.length) return [];
    let { shapes } = drawn;
    for (const w of ways[way]) {
      const box = boxOf(shapes)!, all = shapes.flatMap((s, shape) => s.nodes.map((_, node) => ({ shape, node })));
      shapes = moveNodes(flipped(shapes, w), all, w === "across" ? drawn.advance - box.l - box.r : 0, w === "down" ? tall - box.b - box.t : 0);
    }
    return [{ char: from, drawn: { shapes, advance: drawn.advance } }];
  }).slice(0, most);
}

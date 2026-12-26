/**
 * A picture of a font for whoever draws it without seeing the page: letters large with their points and handles and
 * the lines they stand on, the alphabet, lines of display text, and running text at reading sizes.
 */
import { glyphMap } from "../core/cmap";
import { outline, segments, type Segment } from "../core/glyf";
import type { Shaper } from "../core/shaper";
import { inkOf, shapesFrom, type Shape } from "../core/shapes";
import { readTables, view } from "../core/sfnt";
import { pixels, type Ink, type Pixels } from "./pixels";

export type Look = {
  /** Letters shown large, one beside the other. */
  readonly letters?: readonly string[];
  /** The shapes a letter was drawn with. Its points are shown as they stand once these are joined, so a step where two meet can be seen. */
  readonly shapes?: (letter: string) => readonly Shape[] | null;
  /** Lines of display text, shown at the reading sizes too. */
  readonly text?: readonly string[];
  /** The font as it was: its large letters lie behind these in red, their edge on top, so what went and what came both show. */
  readonly before?: Uint8Array;
  /** Nothing but the letters and the text, its lines as large as there is room: for a pair or a word on its own. */
  readonly only?: boolean;
  /** The sizes running text is shown at, in pixels. */
  readonly small?: readonly number[];
};

/** How large a line stands that is looked at on its own, in pixels. */
const LARGE = 520;
const WIDE = 1400, EDGE = 40, BLACK: Ink = [17, 17, 17], LINE: Ink = [221, 51, 51], POINT: Ink = [0, 102, 204], HANDLE: Ink = [51, 153, 255], WHITE: Ink = [255, 255, 255], GONE: Ink = [255, 184, 184];
const ALPHABET = ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789 &?!.,:;()"];
const WORDS = "Boarding closes five minutes before departure. The quick brown fox jumps over a lazy dog; sphinx of black quartz, judge my vow (1234567890).";

/** A piece of an edge as short straight lines. */
function edge(s: Segment, line: (x0: number, y0: number, x1: number, y1: number) => void): void {
  const { cx, cy } = s, steps = cx === null || cy === null ? 1 : 8, at = (t: number): [number, number] => cx === null || cy === null ? [s.x0 + (s.x1 - s.x0) * t, s.y0 + (s.y1 - s.y0) * t] : [(1 - t) ** 2 * s.x0 + 2 * t * (1 - t) * cx + t * t * s.x1, (1 - t) ** 2 * s.y0 + 2 * t * (1 - t) * cy + t * t * s.y1];
  for (let i = 0; i < steps; i++) line(...at(i / steps), ...at((i + 1) / steps));
}

/** The picture, and the heights in thousandths of an em its lines were drawn at. */
export function look(shape: Shaper, font: Uint8Array, { letters = [], shapes, text = [], small = [28, 18], before, only = false }: Look): { readonly pixels: Pixels; readonly lines: readonly number[] } {
  const t = readTables(font), em = view(t.get("head")!).getUint16(18), os2 = view(t.get("OS/2")!), known = new Map<number, Segment[][]>();
  const hhea = view(t.get("hhea")!), up = Math.max(hhea.getInt16(4), os2.getUint16(74)) / em, down = Math.max(-hhea.getInt16(6), os2.getUint16(76)) / em;
  const drawn = (gid: number) => { let l = known.get(gid); if (!l) { const o = outline(t, gid); known.set(gid, l = o ? segments(o) : []); } return l; };
  const was = before && readTables(before), wasEm = was ? view(was.get("head")!).getUint16(18) : em, wasMap = was && glyphMap(was.get("cmap")!);
  const earlier = (c: string): Segment[][] => { const gid = wasMap?.get(c.codePointAt(0)!), o = gid === undefined ? null : outline(was!, gid); return o ? segments(o) : []; };
  const map = glyphMap(t.get("cmap")!), drawnOf = (c: string): Segment[][] => { const gid = map.get(c.codePointAt(0)!); return gid === undefined ? [] : drawn(gid); };
  const width = (line: string) => shape(font, "en", [line])[0]!.width / em;
  const fit = (line: string, most: number) => Math.min(most, (WIDE - 2 * EDGE) / (width(line) || 1));
  const joined = (all: readonly Shape[]) => { const ink = inkOf(all); return ink ? shapesFrom({ ink, advance: 0 }).shapes : all; };
  // What is drawn is put down first, so the picture is made as high as it needs.
  const marks: ((p: Pixels) => void)[] = [];
  let y = 24;
  const set = (line: string, size: number, x = EDGE) => {
    const at = y, k = size / em;
    for (const g of shape(font, "en", [line])[0]!.glyphs) marks.push((p) => p.fill(drawn(g.gid), { x: x + g.x * k, y: at - g.y * k, size: k }, BLACK));
  };
  const row = (line: string, size: number) => { y += up * size; set(line, size); y += down * size + 6; };

  const high = (at: number) => (os2.byteLength > at + 1 ? Math.round((os2.getInt16(at) / em) * 1000) : 0), lines = [...new Set([0, high(86), high(88)])];
  // Few letters stand large, many smaller, so that a whole alphabet still fits in one picture.
  const beside = letters.length > 24 ? 10 : letters.length > 8 ? 6 : letters.length > 6 ? 4 : Math.max(2, letters.length), cell = (WIDE - 2 * EDGE) / beside, widest = Math.max(1, ...letters.map((c) => width(c))), size = Math.min(620, cell * 1.05, (cell - 12) / widest), k = size / 1000;
  for (let from = 0; from < letters.length; from += beside) {
    const some = letters.slice(from, from + beside), ends = some.flatMap((c) => [[c, em, drawnOf(c)] as const, [c, wasEm, earlier(c)] as const]).flatMap(([, of, ink]) => ink.flat().map((s) => (s.y0 / of) * 1000));
    y += Math.max(...lines, ...ends) * k + 28;
    const base = y;
    marks.push((p) => { for (const l of lines) p.stroke(EDGE / 2, base - l * k, WIDE - EDGE / 2, base - l * k, 1, LINE); });
    some.forEach((c, i) => {
      const x = EDGE + 10 + i * cell;
      const old = earlier(c), of = size / wasEm;
      if (old.length) marks.push((p) => p.fill(old, { x, y: base, size: of }, GONE));
      set(c, size, x);
      marks.push((p) => { for (const s of old.flat()) edge(s, (x0, y0, x1, y1) => p.stroke(x + x0 * of, base - y0 * of, x + x1 * of, base - y1 * of, 1.5, LINE)); });
      marks.push((p) => {
        for (const s of joined(shapes?.(c) ?? [])) for (const n of s.nodes) {
          const px = x + n.x * k, py = base - n.y * k;
          for (const q of [n.in, n.out]) if (q) {
            const qx = x + q.x * k, qy = base - q.y * k;
            p.stroke(px, py, qx, qy, 1, HANDLE);
            p.stroke(qx - 2, qy, qx + 2, qy, 4, HANDLE);
          }
          p.stroke(px - 4, py, px + 4, py, 8, POINT);
          p.stroke(px - 2.5, py, px + 2.5, py, 5, WHITE);
        }
      });
    });
    y += Math.max(0, -Math.min(0, ...ends)) * k + 12;
  }
  if (!only) for (const line of ALPHABET) row(line, fit(line, 84));
  y += 16;
  const own = text.flatMap((all) => all.split(/\r?\n/)).filter((l) => l.trim());
  for (const line of own) row(line, fit(line, only ? LARGE : 120));
  y += 10;
  for (const size of only ? [] : small) for (const said of [WORDS, ...own]) {
    const most = WIDE - 2 * EDGE, room = width(" ");
    let line = "", w = 0;
    for (const word of said.split(" ")) {
      const more = width(word);
      if (line && (w + room + more) * size > most) { row(line, fit(line, size)); line = ""; w = 0; }
      w += (line ? room : 0) + more;
      line += (line ? " " : "") + word;
    }
    row(line, fit(line, size));
    y += 8;
  }
  const p = pixels(WIDE, Math.ceil(y + 16));
  for (const mark of marks) mark(p);
  return { pixels: p, lines };
}

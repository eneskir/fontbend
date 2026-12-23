/**
 * The Picture tab's picture as an SVG: every letter a path of its own, so it opens in any drawing program without the
 * font and each letter can be moved and changed. Overlapping strokes are joined, as a drawing program expects them.
 */
import { layersOf, TEXT } from "./colour";
import { outline, segments, type Segment } from "./glyf";
import { united, type Contours } from "./planar";
import { readTables, view } from "./sfnt";
import type { Shaper } from "./shaper";

/** Lines set in one font at one size, each from where it starts on its baseline, in px of the picture. */
export type Setting = {
  readonly font: Uint8Array;
  readonly lang: string;
  readonly size: number;
  readonly lines: readonly { readonly text: string; readonly x: number; readonly y: number }[];
  /** The widest a line may be; a longer one is narrowed. */
  readonly widest?: number;
};
export type Picture = {
  readonly width: number;
  readonly height: number;
  /** Cut to the letters; `width` and `height` do not count then. */
  readonly trim: boolean;
  readonly ground: string | null;
  readonly ink: string;
  readonly text: Setting;
  /** The font's name under the text; as text where no font is given for it. */
  readonly name: (Omit<Setting, "font"> & { readonly font: Uint8Array | null }) | null;
};

const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (v: number) => String(Math.round(v * 100) / 100 || 0);

/** The lowest and highest a line or curve reaches between `a` and `b`. */
const reach = (a: number, c: number | null, b: number): number[] => {
  const t = c === null ? -1 : (a - c) / (a - 2 * c + b);
  return t > 0 && t < 1 ? [a, b, (1 - t) ** 2 * a + 2 * (1 - t) * t * c! + t * t * b] : [a, b];
};

type Drawn = { readonly paths: string[]; readonly xs: number[]; readonly ys: number[] };

/** The letters as paths; null when the font lacks one. */
function letters(shape: Shaper, { font, lang, size, lines, widest }: Setting): Drawn | null {
  const tables = readTables(font), unit = size / view(tables.get("head")!).getUint16(18), known = new Map<number, Contours>(), coloured = layersOf(tables);
  const contoursOf = (gid: number): Contours => {
    let c = known.get(gid);
    if (!c) {
      const g = outline(tables, gid);
      if (!g) throw new Error(`glyph ${gid} has no outline to draw`);
      const drawn = segments(g);
      known.set(gid, (c = united(drawn) ?? drawn));
    }
    return c;
  };
  const paths: string[] = [], xs: number[] = [], ys: number[] = [];
  for (const [i, { glyphs, width }] of shape(font, lang, lines.map((l) => l.text)).entries()) {
    const line = lines[i]!, narrow = widest && width * unit > widest ? widest / (width * unit) : 1;
    for (const { gid, x, y } of glyphs) {
      if (gid === 0) return null;
      const px = (v: number) => line.x + (x + v) * unit * narrow, py = (v: number) => line.y - (y + v) * unit;
      const draw = (s: Segment) => {
        xs.push(...reach(px(s.x0), s.cx === null ? null : px(s.cx), px(s.x1)));
        ys.push(...reach(py(s.y0), s.cy === null ? null : py(s.cy), py(s.y1)));
        return s.cx === null ? `L${n(px(s.x1))} ${n(py(s.y1))}` : `Q${n(px(s.cx))} ${n(py(s.cy!))} ${n(px(s.x1))} ${n(py(s.y1))}`;
      };
      const path = (of: number, fill = "") => {
        const d = contoursOf(of).filter((c) => c.length).map((c) => {
          // Z draws the last side when it is straight.
          const sides = c.at(-1)!.cx === null && c.length > 1 ? c.slice(0, -1) : c;
          return `M${n(px(c[0]!.x0))} ${n(py(c[0]!.y0))}${sides.map(draw).join("")}Z`;
        }).join("");
        return d && `<path${fill} d="${d}"/>`;
      };
      // A letter in two colours is a group, so it still moves as one.
      const stack = coloured.get(gid), drawn = stack ? stack.map((l) => path(l.gid, l.colour === TEXT ? "" : ` fill="#${l.colour}"`)).join("") : path(gid);
      if (drawn) paths.push(stack ? `<g>${drawn}</g>` : drawn);
    }
  }
  return { paths, xs, ys };
}

/** The picture as an SVG file's text; null when the font lacks a letter of it. */
export function pictureSvg(shape: Shaper, p: Picture): string | null {
  const text = letters(shape, p.text);
  if (!text || text.paths.length === 0) return null;
  const name = p.name?.font ? letters(shape, { ...p.name, font: p.name.font }) : null;
  const bounds = (of: readonly number[]) => of.reduce(([low, high], v) => [Math.min(low!, v), Math.max(high!, v)], [Infinity, -Infinity]) as [number, number];
  const [left, right] = p.trim ? bounds(text.xs) : [0, p.width], [top, bottom] = p.trim ? bounds(text.ys) : [0, p.height];
  const box = [left, top, right - left, bottom - top].map(n);
  const words = p.text.lines.map((l) => l.text).join(" ");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${box[2]}" height="${box[3]}" viewBox="${box.join(" ")}">`,
    `<title>${escaped(words)}</title>`,
    ...(p.ground === null ? [] : [`<rect id="background" x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" fill="${p.ground}"/>`]),
    `<g id="text" fill="${p.ink}">`, ...text.paths, "</g>",
    ...(name ? [`<g id="font-name" fill="${p.ink}">`, ...name.paths, "</g>"]
      : p.name ? p.name.lines.map((l) => `<text id="font-name" x="${n(l.x)}" y="${n(l.y)}" font-family="sans-serif" font-weight="500" font-size="${p.name!.size}" fill="${p.ink}">${escaped(l.text)}</text>`) : []),
    "</svg>", "",
  ].join("\n");
}

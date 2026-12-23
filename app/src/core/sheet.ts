/**
 * Pages that show a font to a client or a printer: the text at every size, running text, the family's other weights,
 * and a table of its characters. Laid out here as set lines; core/pdf writes them, and the window draws the same ones.
 */
import { glyphMap } from "./cmap";
import type { Bar, Page, Run } from "./pdf";
import { readTables, view } from "./sfnt";
import type { Shaper } from "./shaper";

/** Paper in points. */
export const PAPERS = { a4: { width: 595.28, height: 841.89 }, letter: { width: 612, height: 792 } } as const;
export type PaperId = keyof typeof PAPERS;
export const SHEET_PARTS = ["sizes", "text", "family", "characters"] as const;
export type SheetPart = (typeof SHEET_PARTS)[number];

export type Passage = { readonly name: string; readonly lang: string; readonly text: string };
export type SheetText = {
  readonly paper: PaperId;
  readonly parts: readonly SheetPart[];
  readonly family: string;
  /** The words set at every size, then the running text of the same language. */
  readonly line: string;
  readonly passage: Passage;
  /** Running text in the other languages the font has. */
  readonly others: readonly Passage[];
  /** The characters of the table. */
  readonly codes: readonly number[];
  /** What each part is called at the top of its pages, and the groups of the table. */
  readonly titles: Readonly<Record<SheetPart | CharGroup, string>>;
};
/** The first font is the user's, the second the one small labels are set in, then the family's, each with its name. */
export type SheetFonts = { readonly main: Uint8Array; readonly label: Uint8Array; readonly members: readonly { readonly name: string; readonly font: Uint8Array }[] };

const MARGIN = 40, HEAD = 34, GUTTER = 34, LABEL = 7.5, GREY = 0.42, RULE = 0.8, HAIR = 0.4;
const STEPS = [96, 72, 60, 48, 36, 30, 24, 20, 18, 16, 14, 12, 11, 10, 9, 8, 7, 6] as const;
const LEAD = 1.4, COLUMN_GAP = 24;
/** The other languages stand side by side, small: they show which letters the font has. */
const OTHERS = 4, OTHERS_GAP = 14, OTHERS_SIZE = 7.5;
const COLUMNS = 10, CELL = { roomy: 54, tight: 48 }, SIGN = 25;

const GROUPS = [["capitals", /[\p{Lu}\p{Lt}]/u], ["lowercase", /\p{L}/u], ["figures", /\p{N}/u], ["signs", /./u]] as const;
export type CharGroup = (typeof GROUPS)[number][0];
export const CHAR_GROUPS = GROUPS.map(([id]) => id);

/** The characters a table shows: all but spaces, controls and marks that sit on a letter, which draw nothing by themselves. */
export const tableCodes = (codes: Iterable<number>) => [...new Set(codes)].filter((c) => !/[\p{Z}\p{C}\p{M}\u115F\u1160\u2800]/u.test(String.fromCodePoint(c)) || (c >= 0xe000 && c < 0xf900)).sort((a, b) => a - b);

/** The characters a sheet's own texts need, for each kind of font. `members`: what the family's fonts are called. */
export function sheetLetters(s: SheetText, members: readonly string[]): { main: string; label: string; member: string } {
  const running = [s.family, s.line, s.passage.text, ...s.others.map((o) => o.text)].join(" ");
  return { main: running + s.codes.map((c) => String.fromCodePoint(c)).join(""), label: `${[s.family, ...Object.values(s.titles), ...[s.passage, ...s.others].map((p) => p.name), ...members].join(" ")} 0123456789ABCDEF./·`, member: `${s.line} ${s.passage.text}` };
}

/** The sheet's pages, with the fonts they name by number. */
export function sheetPages(shape: Shaper, fonts: SheetFonts, s: SheetText): { pages: Page[]; fonts: Uint8Array[] } {
  const all = [fonts.main, fonts.label, ...fonts.members.map((m) => m.font)], { width, height } = PAPERS[s.paper], wide = width - 2 * MARGIN;
  const facts = all.map((f) => { const t = readTables(f); return { em: view(t.get("head")!).getUint16(18), has: glyphMap(t.get("cmap")!) }; });
  const pages: { part: SheetPart; runs: Run[]; bars: Bar[] }[] = [];
  let page: (typeof pages)[number], y = 0;
  const open = (part: SheetPart) => { page = { part, runs: [], bars: [] }; pages.push(page); y = MARGIN + HEAD; };
  /** The text without what the font lacks, so no empty box is printed. */
  const known = (font: number, text: string) => [...text].filter((c) => facts[font]!.has.has(c.codePointAt(0)!)).join("").replace(/\s+/g, " ").trim();

  /** Sets a line; `align` moves it back by half or all of its width. */
  const set = (font: number, lang: string, text: string, size: number, x: number, at: number, grey = 0, align = 0) => {
    const own = known(font, text);
    if (!own) return 0;
    const [line] = shape(all[font]!, lang, [own]), long = (line!.width * size) / facts[font]!.em;
    page.runs.push({ font, size, x: x - long * align, y: at, grey, text: own, glyphs: line!.glyphs });
    return long;
  };
  const label = (text: string, x: number, at: number, align = 0) => set(1, "en", text, LABEL, x, at, GREY, align);

  /** Where lines of `room` points end: at a space, or inside a word too long for one. */
  const broken = (font: number, lang: string, text: string, size: number, room: number, most = Infinity): string[] => {
    const lines: string[] = [];
    let rest = known(font, text);
    while (rest && lines.length < most) {
      const [line] = shape(all[font]!, lang, [rest]), limit = (room * facts[font]!.em) / size;
      if (line!.width <= limit) { lines.push(rest); break; }
      const over = line!.glyphs.find((_, i) => (line!.glyphs[i + 1]?.x ?? line!.width) > limit)!, space = rest.lastIndexOf(" ", over.at), end = space > 0 ? space : Math.max(1, over.at);
      lines.push(rest.slice(0, end).trimEnd());
      rest = rest.slice(end).trimStart();
    }
    return lines;
  };

  const { passage } = s, running = `${s.line} ${passage.text}`;
  /** Lays a part out roomy; closer, in one step or two, where that saves a page left all but empty. */
  const fitted = (lay: (closer: 0 | 1 | 2) => void) => {
    const from = pages.length;
    lay(0);
    const roomy = pages.slice(from);
    if (roomy.length < 2 || y > height / 3) return;
    for (const closer of [1, 2] as const) {
      pages.length = from;
      lay(closer);
      if (pages.length - from < roomy.length) return;
    }
    pages.length = from;
    pages.push(...roomy);
  };
  const PARTS: Readonly<Record<SheetPart, () => void>> = {
    sizes: () => {
      open("sizes");
      for (const size of STEPS) {
        const [line] = broken(0, passage.lang, running, size, wide - GUTTER, 1);
        if (!line) return;
        y += size * 1.02;
        label(String(size), MARGIN, y);
        set(0, passage.lang, line, size, MARGIN + GUTTER, y);
        y += size * 0.24 + 1.5;
      }
    },
    text: () => fitted((closer) => {
      open("text");
      /** One passage at one size in a column; gives where the next may start. */
      const block = (p: Passage, size: number, x: number, top: number, room: number, name: string) => {
        let at = top + LABEL;
        label(name, x, at);
        at += 6;
        for (const line of broken(0, p.lang, p.text, size, room)) { at += size * LEAD; set(0, p.lang, line, size, x, at - size * (LEAD - 1) / 2); }
        return at + 16;
      };
      const sized = (size: number) => `${size} / ${Math.round(size * LEAD * 10) / 10}`, big = closer < 2 ? 20 : 16;
      y = block(passage, big, MARGIN, y, wide, sized(big)) + 4;
      const half = (wide - COLUMN_GAP) / 2, small = closer ? passage : { ...passage, text: `${passage.text} ${passage.text}` };
      /** Blocks in two columns, row by row. */
      const rows = (list: readonly ((x: number, top: number) => number)[]) => {
        for (let i = 0; i < list.length; i += 2) y = Math.max(...list.slice(i, i + 2).map((draw, k) => draw(MARGIN + k * (half + COLUMN_GAP), y)));
      };
      rows([closer < 2 ? 14 : 11, 12, 10, 9, 8, 7].sort((a, b) => b - a).map((size) => (x, top) => block(size > 10 ? passage : small, size, x, top, half, sized(size))));
      const others = s.others.filter((o) => known(0, o.text).length > o.text.length * 0.98);
      if (!others.length) return;
      page.bars.push({ x: MARGIN, y, width: wide, height: HAIR, grey: RULE });
      y += 12;
      const narrow = (wide - (OTHERS - 1) * OTHERS_GAP) / OTHERS;
      for (let i = 0; i < others.length; i += OTHERS) {
        const row = others.slice(i, i + OTHERS), deep = Math.max(...row.map((o) => broken(0, o.lang, o.text, OTHERS_SIZE, narrow).length)) * OTHERS_SIZE * LEAD + 24;
        if (y + deep > height - MARGIN + 12) open("text");
        y = Math.max(...row.map((o, k) => block(o, OTHERS_SIZE, MARGIN + k * (narrow + OTHERS_GAP), y, narrow, o.name)));
      }
    }),
    family: () => {
      if (!fonts.members.length) return;
      open("family");
      // Each member has a big line, and where the page has room, a few of running text.
      const count = fonts.members.length, room = Math.min(150, (height - MARGIN - y) / count), size = Math.min(44, room * 0.42), small = 10, lines = Math.max(1, Math.min(3, Math.floor((room - size * 1.3 - 30) / (small * LEAD))));
      for (const [i, m] of fonts.members.entries()) {
        const [line] = broken(i + 2, passage.lang, running, size, wide, 1);
        label(m.name, MARGIN, y + LABEL);
        let at = y + LABEL + 6 + size;
        if (line) set(i + 2, passage.lang, line, size, MARGIN, at);
        at += size * 0.3;
        for (const text of broken(i + 2, passage.lang, `${passage.text} ${passage.text}`, small, wide, lines)) { at += small * LEAD; set(i + 2, passage.lang, text, small, MARGIN, at - 2); }
        y += room;
        if (i < count - 1) page.bars.push({ x: MARGIN, y: y - 10, width: wide, height: HAIR, grey: RULE });
      }
    },
    characters: () => fitted((closer) => {
      const left = new Set(s.codes.filter((c) => facts[0]!.has.has(c))), cell = wide / COLUMNS, tall = closer ? CELL.tight : CELL.roomy;
      if (!left.size) return;
      open("characters");
      for (const [id, of] of GROUPS) {
        const codes = [...left].filter((c) => of.test(String.fromCodePoint(c)) || id === "signs");
        if (!codes.length) continue;
        for (const c of codes) left.delete(c);
        if (y > height - MARGIN - tall - 24) open("characters");
        const head = () => { label(`${s.titles[id]} · ${codes.length}`, MARGIN, y + LABEL); y += 16; };
        head();
        const lines = shape(all[0]!, passage.lang, codes.map((c) => String.fromCodePoint(c)));
        for (let i = 0; i < codes.length; i += COLUMNS) {
          if (y > height - MARGIN - tall) { open("characters"); head(); }
          page.bars.push({ x: MARGIN, y, width: wide, height: HAIR, grey: RULE });
          for (const [k, c] of codes.slice(i, i + COLUMNS).entries()) {
            const line = lines[i + k]!, size = Math.min(SIGN, ((cell - 6) * facts[0]!.em) / Math.max(1, line.width)), middle = MARGIN + (k + 0.5) * cell;
            page.runs.push({ font: 0, size, x: middle - (line.width * size) / facts[0]!.em / 2, y: y + tall - 21, text: String.fromCodePoint(c), glyphs: line.glyphs });
            set(1, "en", c.toString(16).toUpperCase().padStart(4, "0"), 5, middle, y + tall - 6, GREY, 0.5);
          }
          y += tall;
        }
        y += 14;
      }
    }),
  };
  for (const part of SHEET_PARTS) if (s.parts.includes(part)) PARTS[part]();
  // The head of each page, once their number is known.
  for (const [i, p] of pages.entries()) {
    page = p;
    label(s.family, MARGIN, MARGIN);
    label(s.titles[p.part], width / 2, MARGIN, 0.5);
    label(`${i + 1} / ${pages.length}`, width - MARGIN, MARGIN, 1);
    p.bars.push({ x: MARGIN, y: MARGIN + 8, width: wide, height: HAIR, grey: RULE });
  }
  return { pages, fonts: all };
}

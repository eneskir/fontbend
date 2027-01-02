/**
 * A font as a small text file that a person or an AI writes, and that Fontbend turns into the same font as the page:
 * the eight numbers of an alphabet or an open font to start from, the letters drawn over it as lines of text
 * (cli/shapeText), parts that several letters share, and pairs. It is the only source, so what someone changes on the
 * page comes back into it and is not undone the next time the font is made.
 */
import { drawable } from "../core/draw";
import { FAR as BEYOND, NOTES, readMarks, type Marks } from "../core/marks";
import { LINE } from "../core/sketch";
import { KERN_RANGE, pairChars } from "../core/kern";
import { KIT, KIT_PARTS, KIT_RANGE, kitLetters, type Kit } from "../core/kit";
import { boxOf, inkBoxOf } from "../core/shapeEdit";
import type { Drawn, Node, Shape } from "../core/shapes";
import type { About } from "../core/about";
import ownFonts from "../own.json";
import { readAbout } from "./about";
import { readShapes, writeShape, type Less } from "./shapeText";
import { sized, sizeOf, sizesIn } from "./sizes";

/** A number, or a sum of numbers and sizes by name. */
type Size = number | string;
/** A letter's shapes, each a line of text or "@part x,y mirror flip", and its room: its width, or the room at its two sides. */
export type LetterText = { readonly advance?: Size; readonly sides?: readonly [Size, Size]; readonly shapes: readonly string[] };
export type Source = {
  readonly name: string;
  /** The numbers of the letters no one drew; the file says "none" where the font has only those drawn. */
  readonly alphabet?: Kit;
  readonly font?: string;
  readonly axes?: Readonly<Record<string, number>>;
  /** Numbers that shapes and rooms use by name (cli/sizes), such as a stem's thickness. */
  readonly sizes?: Readonly<Record<string, Size>>;
  /** Shapes that letters use by name, so a change to one reaches all of them. */
  readonly parts?: Readonly<Record<string, readonly string[]>>;
  readonly letters: Readonly<Record<string, LetterText>>;
  /** How wide the space between words is, in thousandths of an em; the font's own unless this says so. */
  readonly space?: Size;
  readonly pairs?: Readonly<Record<string, number>>;
  /** Whether Fontbend sets the room of every pair; on unless this says no. */
  readonly evenPairs?: boolean;
  /** What else was set on the page, as in a share link: an effect, letter options, line height. */
  readonly settings?: string;
  /** What the person wrote on a letter for whoever draws it, "x,y text" each, and the letters they want left as drawn (core/marks). */
  readonly notes?: Readonly<Record<string, readonly string[]>>;
  readonly locked?: readonly string[];
  /** Who made it and how it may be used. */
  readonly about?: About;
};

const KEYS = ["name", "alphabet", "font", "axes", "sizes", "parts", "letters", "space", "pairs", "evenPairs", "settings", "notes", "locked", "about"], LETTER_KEYS = ["advance", "sides", "shapes"];
const isSize = (v: unknown): v is Size => isNumber(v) || (typeof v === "string" && !!v.trim());
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v), isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const list = (words: readonly string[]) => words.join(", ");

const OWN: ReadonlySet<string> = new Set(ownFonts.fonts.map((f) => f.id));
/** Whether a font started from `font` is under the OFL for good: one of others is, while one of Fontbend's own becomes its maker's. */
export const startsOpen = (font: string | undefined): boolean => font !== undefined && !OWN.has(font);

/** What stands in the file's text, not read as a font yet. */
function dataOf(text: string): Record<string, unknown> {
  let data: unknown;
  try { data = JSON.parse(text); } catch (e) { throw new Error(`the file is not JSON: ${(e as Error).message}`); }
  if (!isObject(data)) throw new Error("the file is not a font: it starts with {");
  return data;
}

/** The font the file's text describes; an error names the place that can't be read. */
export function readSource(text: string): Source {
  const data = dataOf(text), odd = Object.keys(data).find((k) => !KEYS.includes(k));
  if (odd) throw new Error(`"${odd}" means nothing here; the file has ${list(KEYS)}`);
  const { name = "My font", alphabet, font, axes, sizes, parts, letters = {}, space, pairs, evenPairs, settings, notes, locked, about } = data;
  if (typeof name !== "string" || !name.trim()) throw new Error("name: write the font's name");
  if (alphabet !== undefined && font !== undefined) throw new Error("start from an alphabet or from a font, not from both");
  if (font !== undefined && typeof font !== "string") throw new Error("font: write the id of a font, as fontbend fonts lists them");
  if (settings !== undefined && typeof settings !== "string") throw new Error("settings: write them as in a share link");
  if (space !== undefined && !isSize(space)) throw new Error("space: write how wide it is, such as 240");
  if (evenPairs !== undefined && typeof evenPairs !== "boolean") throw new Error("evenPairs: true or false");
  const source: Source = {
    name,
    ...(font === undefined && alphabet !== "none" && { alphabet: readAlphabet(alphabet) }),
    ...(font !== undefined && { font }),
    ...(axes !== undefined && { axes: numbers("axes", axes) }),
    ...(sizes !== undefined && { sizes: readSizes(sizes) }),
    ...(parts !== undefined && { parts: readParts(parts) }),
    letters: readLetters(letters),
    ...(space !== undefined && { space }),
    ...(pairs !== undefined && { pairs: numbers("pairs", pairs) }),
    ...(evenPairs !== undefined && { evenPairs }),
    ...(settings !== undefined && { settings }),
    ...marksText(marksIn(notes, locked)),
    ...(about !== undefined && { about: readAbout(about, startsOpen(font)) }),
  };
  for (const [pair, room] of Object.entries(source.pairs ?? {})) {
    if (!pairChars(pair)) throw new Error(`pairs: "${pair}" is not two characters`);
    if (room < KERN_RANGE.min || room > KERN_RANGE.max) throw new Error(`pairs: "${pair}" is ${room}; it goes from ${KERN_RANGE.min} to ${KERN_RANGE.max}`);
  }
  // Every letter is read once here, so all mistakes show with their places, whatever is asked of the font.
  each(Object.keys(source.letters), (c) => drawnLetter(source, c));
  return source;
}

/** The font in `file` with the keys in `text` put in or, where they are null, taken away; `touched` names what changed. Only the outcome has to be a font, so a letter that can't be read is mended this way too. */
export function changed(file: string, text: string): { readonly source: Source; readonly touched: readonly string[] } {
  let set: unknown;
  try { set = JSON.parse(text); } catch (e) { throw new Error(`the change is not JSON: ${(e as Error).message}`); }
  if (!isObject(set) || !Object.keys(set).length) throw new Error(`write the change with the file's own keys: ${list(KEYS)}`);
  const next = dataOf(file), touched: string[] = [], leaves = !!set.alphabet && !set.font && next.font !== undefined;
  for (const [key, value] of Object.entries(set)) {
    if (value === null && next[key] === undefined) throw new Error(`there is no "${key}" to take away`);
    if (!isObject(value)) { if (value === null) delete next[key]; else next[key] = value; touched.push(key); continue; }
    const inner: Record<string, unknown> = isObject(next[key]) ? { ...next[key] } : {};
    for (const [k, v] of Object.entries(value)) {
      if (v === null && !Object.hasOwn(inner, k)) throw new Error(`${key}: there is no "${k}" to take away`);
      if (v === null) delete inner[k]; else inner[k] = v;
      touched.push(key === "notes" ? `notes on ${k}` : k);
    }
    next[key] = inner;
  }
  // One start takes the other's place.
  if (set.font && !set.alphabet) delete next.alphabet;
  if (leaves) {
    delete next.font;
    if (isObject(set.axes)) next.axes = Object.fromEntries(Object.entries(set.axes).filter(([, v]) => v !== null)); else delete next.axes;
  }
  return { source: readSource(JSON.stringify(next)), touched };
}

/** Its place, the lines drawn with it, each in brackets, and its words. */
const NOTED = new RegExp(String.raw`^(-?[0-9]+),(-?[0-9]+)((?: +\[${LINE}\])*)(?: +(.+))?$`, "s");
/** Words that begin like a line; the file keeps them apart with one backslash more. */
const LIKE_LINE = new RegExp(String.raw`^\\*\[${LINE}\]`);
function marksIn(notes: unknown = {}, locked: unknown = []): Marks {
  if (!isObject(notes) || !Object.values(notes).every((all) => Array.isArray(all) && all.every((n) => typeof n === "string" && NOTED.test(n)))) throw new Error('notes: write { "R": ["520,80 shorter leg"] }');
  if (!Array.isArray(locked) || !locked.every((c) => typeof c === "string" && drawable(c))) throw new Error('locked: write ["a", "n"]');
  const read = readMarks({ locked, notes: Object.fromEntries(Object.entries(notes as Record<string, string[]>).map(([c, all]) => [c, all.map((n) => { const [, x, y, lines = "", text = ""] = NOTED.exec(n)!; return { x: Number(x), y: Number(y), text: text.startsWith("\\") && LIKE_LINE.test(text) ? text.slice(1) : text, lines: lines.split(/[[\]]/).filter((l) => l.trim()) }; })])) });
  // One that would be left out must not take the place of what they wrote.
  const lost = Object.entries(notes as Record<string, string[]>).find(([c, all]) => (read.notes[c]?.length ?? 0) !== all.length);
  if (lost) throw new Error(`notes: ${lost[0]}: at most ${NOTES} on a letter, each with words or a line and no farther than ${BEYOND} from it`);
  return read;
}
const DRAWN = new RegExp(String.raw`^[^ ]+ +\[${LINE}\]`);
export const marksOfSource = (s: Source): Marks => marksIn(s.notes, s.locked);
/** The marks as the file writes them; a key only for what there is. */
export const marksText = ({ notes, locked }: Marks): Pick<Source, "notes" | "locked"> => ({
  ...(Object.keys(notes).length > 0 && { notes: Object.fromEntries(Object.entries(notes).map(([c, all]) => [c, all.map((n) => [`${n.x},${n.y}`, ...(n.lines ?? []).map((l) => `[${l}]`), ...(n.text ? [LIKE_LINE.test(n.text) ? `\\${n.text}` : n.text] : [])].join(" "))])) }),
  ...(locked.length > 0 && { locked }),
});

/** What whoever draws has to know of the marks; "" for none. */
export function marksSaid({ notes, locked }: Pick<Source, "notes" | "locked">): string {
  const first = Object.keys(notes ?? {})[0];
  return [
    first && `notes: what the person asks for on a letter, at x,y from its left side and the baseline. When they ask you to do the notes, take each away in the change that does it: write the letter's notes that are left, "notes": { ${JSON.stringify(first)}: [...] }, or null once all are done`,
    Object.values(notes ?? {}).flat().some((n) => DRAWN.test(n)) && "in [ ]: a line they drew over the letter by hand, at the letter's own coordinates, written like a shape's corners and curves. It shows where an edge should go: change the outline to run there, with clean curves instead of the hand's shake, and compare with look",
    locked && `locked: ${locked.join(" ")}. Leave their drawings as they are; only the person unlocks them, on the page`,
  ].filter(Boolean).join("\n");
}

/** `next` with the letters locked in `was` drawn as they were there, and which of them had changed, through a part or a size too. */
export function keepLocked(was: Source, next: Source): { readonly source: Source; readonly kept: readonly string[] } {
  const letters: Record<string, LetterText> = { ...next.letters }, kept: string[] = [], { locked = [] } = was;
  for (const c of locked) {
    const before = drawnLetter(was, c);
    if (JSON.stringify(before) === JSON.stringify(drawnLetter(next, c))) continue;
    kept.push(c);
    if (before) letters[c] = letterText(before); else delete letters[c];
  }
  if (!kept.length && JSON.stringify(locked) === JSON.stringify(next.locked ?? [])) return { source: next, kept };
  const { locked: _, ...rest } = next;
  return { source: { ...rest, letters, ...(locked.length > 0 && { locked }) }, kept };
}

/** `next` with the notes of `was` that whoever wrote it had not seen, so none is taken away unread. `seen`: the file as they knew it. */
export function keepUnread(seen: Source, was: Source, next: Source): Source {
  const notes: Record<string, readonly string[]> = { ...next.notes };
  for (const [c, all] of Object.entries(was.notes ?? {})) {
    const lost = all.filter((n) => !seen.notes?.[c]?.includes(n) && !next.notes?.[c]?.includes(n));
    if (lost.length) notes[c] = [...(notes[c] ?? []), ...lost];
  }
  return JSON.stringify(notes) === JSON.stringify(next.notes ?? {}) ? next : { ...next, notes };
}

function numbers(where: string, data: unknown): Record<string, number> {
  if (!isObject(data)) throw new Error(`${where}: write { "name": number }`);
  for (const [k, v] of Object.entries(data)) if (!isNumber(v)) throw new Error(`${where}: "${k}" is no number`);
  return data as Record<string, number>;
}

function readAlphabet(data: unknown): Kit {
  const given = data === undefined ? {} : numbers("alphabet", data), odd = Object.keys(given).find((k) => !(KIT_PARTS as string[]).includes(k));
  if (odd) throw new Error(`alphabet: there is no "${odd}"; it has ${list(KIT_PARTS)}`);
  const kit = { ...KIT, ...given };
  for (const p of KIT_PARTS) if (kit[p] < KIT_RANGE[p].min || kit[p] > KIT_RANGE[p].max) throw new Error(`alphabet: ${p} is ${kit[p]}; it goes from ${KIT_RANGE[p].min} to ${KIT_RANGE[p].max}`);
  return Object.fromEntries(KIT_PARTS.map((p) => [p, Math.round(kit[p])])) as Kit;
}

/** One line of text, or several. */
function lines(where: string, data: unknown): string[] {
  const all = typeof data === "string" ? [data] : data;
  if (!Array.isArray(all) || !all.length || !all.every((s) => typeof s === "string")) throw new Error(`${where}: write its shapes as ["…", "cut …"]`);
  return all;
}

function readSizes(data: unknown): Record<string, Size> {
  if (!isObject(data) || !Object.values(data).every(isSize)) throw new Error('sizes: write { "stem": 90, "inner": "stem-20" }');
  sizesIn(data as Record<string, Size>);
  return data as Record<string, Size>;
}

function readParts(data: unknown): Record<string, string[]> {
  if (!isObject(data)) throw new Error('parts: write { "bowl": ["…"] }');
  return Object.fromEntries(Object.entries(data).map(([name, shapes]) => {
    if (!/^[^\s@,]+$/.test(name)) throw new Error(`parts: "${name}" is no name; write it without spaces`);
    return [name, lines(`part ${name}`, shapes)];
  }));
}

/** `read` of each item; what is wrong with any of them is told at once, so nobody mends one mistake to meet the next. */
export function each<T, U>(items: readonly T[], read: (item: T, i: number) => U): U[] {
  const wrong = new Set<string>();
  const all = items.flatMap((item, i) => { try { return [read(item, i)]; } catch (e) { wrong.add((e as Error).message); return []; } });
  if (wrong.size) throw new Error([...wrong].join("\n"));
  return all;
}

function readLetters(data: unknown): Record<string, LetterText> {
  if (!isObject(data)) throw new Error('letters: write { "A": { "advance": 600, "shapes": ["…"] } }');
  return Object.fromEntries(each(Object.entries(data), ([c, l]): [string, LetterText] => {
    if (!drawable(c)) throw new Error(`letters: "${c}" is not one character`);
    if (!isObject(l)) throw new Error(`${c}: write { "advance": 600, "shapes": ["…"] }`);
    const odd = Object.keys(l).find((k) => !LETTER_KEYS.includes(k)), { advance, sides } = l;
    if (odd) throw new Error(`${c}: "${odd}" means nothing here; a letter has ${list(LETTER_KEYS)}`);
    if (advance !== undefined && sides !== undefined) throw new Error(`${c}: it has "advance" and "sides"; keep one, as sides set the width too`);
    if (advance === undefined && sides === undefined) throw new Error(`${c}: give its "advance", or the room at its two "sides" as [left, right]`);
    if (advance !== undefined && !(isSize(advance) && (typeof advance === "string" || advance >= 0))) throw new Error(`${c}: its advance is no width`);
    if (sides !== undefined && !(Array.isArray(sides) && sides.length === 2 && sides.every(isSize))) throw new Error(`${c}: write its sides as [left, right]`);
    return [c, { ...(advance !== undefined ? { advance } : { sides: sides as [Size, Size] }), shapes: lines(c, l.shapes) }];
  }));
}

/** The farthest a point may lie and the widest a letter may be, in thousandths of an em: a font file holds no more in every size of em. */
const FAR = 5000;
function near(c: string, drawn: Drawn): Drawn {
  for (const shape of drawn.shapes) for (const node of shape.nodes) {
    for (const p of [node, node.in, node.out]) {
      if (p && !(Math.max(Math.abs(p.x), Math.abs(p.y)) <= FAR)) throw new Error(`${c}: the point ${p.x},${p.y} is too far away; a letter goes from -${FAR} to ${FAR}`);
    }
  }
  if (!(drawn.advance <= FAR)) throw new Error(`${c}: its width comes to ${drawn.advance}; the widest is ${FAR}`);
  return drawn;
}

const moved = (shapes: readonly Shape[], to: (p: { x: number; y: number }) => { x: number; y: number }): Shape[] =>
  shapes.map((s) => ({ ...s, nodes: s.nodes.map((p): Node => ({ ...p, ...to(p), ...(p.in && { in: to(p.in) }), ...(p.out && { out: to(p.out) }) })) }));

/** A part made smaller or larger, and one turned against the clock. */
const DECIMAL = String.raw`(?:\d+(?:\.\d*)?|\.\d+)`;
const MOVED = new RegExp(`^(-?${DECIMAL}),(-?${DECIMAL})$`);
const SCALED = new RegExp(`^(${DECIMAL})%(?:,(${DECIMAL})%)?$`), TURNED = new RegExp(`^(-?${DECIMAL})deg$`);

/** What `make` gives; an error says where it is. */
function placed<T>(at: string, make: () => T): T {
  try { return make(); } catch (e) { throw new Error(`${at}: ${(e as Error).message}`); }
}

/** The shapes in some lines of text, the parts they name put in their place. `within`: the parts being read, for one that names itself; `less`: told of radii without room. */
export function shapesIn(source: Source, where: string, texts: readonly string[], within: readonly string[] = [], less?: Less): Shape[] {
  const sizes = sizesIn(source.sizes);
  return each(texts, (written, i): Shape[] => {
    const at = `${where}${texts.length > 1 ? `, shape ${i + 1}` : ""}`, text = placed(at, () => sized(written, sizes)), use = /^(cut +)?@(\S+)(.*)$/.exec(text.trim());
    if (!use) return placed(at, () => readShapes(text, less));
    const [, cut, name, rest] = use as unknown as [string, string | undefined, string, string], own = source.parts && Object.hasOwn(source.parts, name) ? source.parts[name] : undefined, letter = own || !Object.hasOwn(source.letters, name) ? undefined : source.letters[name];
    if (within.includes(name)) throw new Error(`${at}: @${name} is made of itself`);
    const made = own ? shapesIn(source, `part ${name}`, own, [...within, name], less) : letter ? shapesIn(source, name, letter.shapes, [...within, name], less) : source.alphabet && drawable(name) && [...kitLetters(source.alphabet, {}, [name]).values()][0]?.shapes;
    if (!made) throw new Error(`${at}: there is no part or letter "${name}"`);
    let shapes = [...made];
    if (cut) {
      if (shapes.some((s) => s.ink === "cut")) throw new Error(`${at}: @${name} has a cut in it already, so it can't be cut out`);
      shapes = shapes.map((s) => ({ ...s, ink: "cut" }));
    }
    for (const word of rest.trim().split(/ +/).filter(Boolean)) {
      // Turned over where its ink stands, whatever came before; how far a cut reaches past the ink moves nothing.
      const by = MOVED.exec(word), box = inkBoxOf(shapes) ?? boxOf(shapes);
      if (by) shapes = moved(shapes, (p) => ({ x: Math.round(p.x + Number(by[1])), y: Math.round(p.y + Number(by[2])) }));
      else if (word === "mirror" && box) shapes = moved(shapes, (p) => ({ x: box.l + box.r - p.x, y: p.y }));
      else if (word === "flip" && box) shapes = moved(shapes, (p) => ({ x: p.x, y: box.b + box.t - p.y }));
      else if (box && SCALED.test(word)) { const [, w, h = w] = SCALED.exec(word)!, x = (box.l + box.r) / 2, y = (box.b + box.t) / 2; shapes = moved(shapes, (p) => ({ x: Math.round(x + (p.x - x) * Number(w) / 100), y: Math.round(y + (p.y - y) * Number(h) / 100) })); }
      else if (box && TURNED.test(word)) { const a = Number(TURNED.exec(word)![1]) * Math.PI / 180, x = (box.l + box.r) / 2, y = (box.b + box.t) / 2; shapes = moved(shapes, (p) => ({ x: Math.round(x + (p.x - x) * Math.cos(a) - (p.y - y) * Math.sin(a)), y: Math.round(y + (p.x - x) * Math.sin(a) + (p.y - y) * Math.cos(a)) })); }
      else throw new Error(`${at}: "${word}" after @${name}; it takes x,y to move it, and mirror, flip, 90% (or 90%,110%: width, height) and 30deg to change it where it stands`);
    }
    return shapes;
  }).flat();
}

/** A letter of the file as it is drawn; undefined where the file has none. `less`: told of each radius its corner has no room for. */
export function drawnLetter(source: Source, c: string, less?: Less): Drawn | undefined {
  const letter = source.letters[c];
  if (!letter) return undefined;
  const shapes = shapesIn(source, c, letter.shapes, [c], less), sizes = sizesIn(source.sizes), size = (v: Size) => placed(c, () => sizeOf(v, sizes));
  const wide = (advance: number) => { if (advance < 0) throw new Error(`${c}: its width comes to ${Math.round(advance)}`); return Math.round(advance); };
  if (letter.advance !== undefined) return near(c, { shapes, advance: wide(size(letter.advance)) });
  const box = inkBoxOf(shapes), [left, right] = letter.sides!.map(size) as [number, number];
  if (!box) throw new Error(`${c}: it has no ink to give room to`);
  const by = Math.round(left - box.l);
  return near(c, { shapes: moved(shapes, (p) => ({ x: p.x + by, y: p.y })), advance: wide(box.r + by + right) });
}

/** `drawn` as the file writes it. */
export const letterText = ({ shapes, advance }: Drawn, loose = false): LetterText => ({ advance, shapes: shapes.map((s) => writeShape(s, loose)) });

/** The file's text: each letter and part on lines of its own, so a change to one shows as a change to one. */
export function writeSource(s: Source): string {
  const q = (v: unknown) => JSON.stringify(v), row = (v: object) => `{ ${Object.entries(v).map(([k, x]) => `${q(k)}: ${q(x)}`).join(", ")} }`;
  const shapes = (all: readonly string[], indent: string) => (all.length === 1 ? `[${q(all[0])}]` : `[\n${all.map((t) => `${indent}  ${q(t)}`).join(",\n")}\n${indent}]`);
  const block = (rows: readonly string[]) => (rows.length ? `{\n${rows.map((r) => `    ${r}`).join(",\n")}\n  }` : "{}");
  const pairs = Object.entries(s.pairs ?? {}).map(([p, v]) => `${q(p)}: ${v}`), wide: string[] = [];
  for (let i = 0; i < pairs.length; i += 8) wide.push(pairs.slice(i, i + 8).join(", "));
  const rows = [
    `"name": ${q(s.name)}`,
    s.alphabet ? `"alphabet": ${row(s.alphabet)}` : s.font === undefined && '"alphabet": "none"',
    s.font !== undefined && `"font": ${q(s.font)}`,
    s.axes && `"axes": ${row(s.axes)}`,
    s.sizes && `"sizes": ${row(s.sizes)}`,
    s.parts && `"parts": ${block(Object.entries(s.parts).map(([name, all]) => `${q(name)}: ${shapes(all, "    ")}`))}`,
    `"letters": ${block(Object.entries(s.letters).map(([c, l]) => `${q(c)}: { ${l.advance !== undefined ? `"advance": ${q(l.advance)}` : `"sides": [${l.sides!.map(q).join(", ")}]`}, "shapes": ${shapes(l.shapes, "    ")} }`))}`,
    s.space !== undefined && `"space": ${q(s.space)}`,
    s.pairs && `"pairs": ${block(wide)}`,
    s.evenPairs !== undefined && `"evenPairs": ${s.evenPairs}`,
    s.settings && `"settings": ${q(s.settings)}`,
    s.notes && `"notes": ${block(Object.entries(s.notes).map(([c, all]) => `${q(c)}: ${shapes(all, "    ")}`))}`,
    s.locked && `"locked": [${s.locked.map(q).join(", ")}]`,
    s.about && `"about": ${row(s.about)}`,
  ];
  return `{\n${rows.filter(Boolean).map((r) => `  ${r as string}`).join(",\n")}\n}\n`;
}

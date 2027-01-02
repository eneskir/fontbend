/**
 * The page's engine for a program without a page: a font file (cli/source) made into a font, the same as the page's
 * download of the same settings, into a project a person opens there, and back.
 */
import { aboutGiven, infoOf, type About } from "../core/about";
import { assemble, inPlace } from "../core/assemble";
import { reach } from "../core/axis";
import { blankFont, BLANK_FAMILY, BLANK_HEIGHTS, BLANK_SHA256 } from "../core/blank";
import { fontMaker } from "../core/build";
import type { CatalogFont, FontFile } from "../core/catalog";
import { codingChars } from "../core/coding";
import { withDrawings } from "../core/colour";
import { homesText } from "../core/drawnWeight";
import { defaultFamily, fileStem, madeNames, menuName } from "../core/download";
import { NO_MARKS } from "../core/marks";
import { followsWeight, marksOf, ownWeight, setAxis, setDrawings, setHandwriting, setKerns, setKit, setPairing, setWordSpacing, startEditing, withAbout, withMarks, withShapes, withWeight, type EditorState } from "../core/editor";
import { glyphMap } from "../core/cmap";
import { glyphPath } from "../core/glyphPath";
import { keptVariable, slidingFont } from "../core/family";
import type { Instancer } from "../core/harfbuzz";
import { withAccented } from "../core/fromBlank";
import { drawnOf, KIT_PARTS, kitLetters } from "../core/kit";
import { lettersOf } from "../core/letters";
import { keyText, readKey } from "../core/ligatures";
import { linkText, openLink } from "../core/link";
import { heightsOf } from "../core/metrics";
import { openedFont, readFontFile } from "../core/open";
import { baseFont } from "../core/mixing";
import { readProject, writeProject } from "../core/project";
import { scriptChars } from "../core/scripts";
import { seedVariable } from "../core/seed";
import { readTables } from "../core/sfnt";
import { drawnOutline, shapesFrom, shapesText, type Drawn, type Shape } from "../core/shapes";
import { axisField, decodeSettings, lookOf } from "../core/settings";
import { inColumns, ONE_WIDTH, WORD_SPACING, wordShare } from "../core/spacing";
import { inkBoxOf } from "../core/shapeEdit";
import type { Outline } from "../core/svg";
import { drawnLetter, each, letterText, type LetterText, type Source, marksOfSource, marksSaid, marksText, shapesIn, startsOpen } from "./source";
import { sized, sizeOf, sizesIn } from "./sizes";
import { writeShape } from "./shapeText";

/** What the engine asks of the program around it. */
export type Around = {
  /** The catalog's fonts and the library's, for their letters and settings. */
  readonly fonts: readonly CatalogFont[];
  /** A font file of the catalog. */
  readonly read: (file: FontFile) => Promise<Uint8Array>;
  /** HarfBuzz's subset build (core/harfbuzz). */
  readonly instancer: () => Promise<Instancer>;
  /** The font files someone opened on the page while it is connected (cli/live). */
  readonly own?: readonly Own[] | undefined;
};
export type Own = { readonly font: CatalogFont; readonly bytes: Uint8Array };
export type Engine = ReturnType<typeof engine>;

/** What a project says that no one has saved on the page: the page writes it without this line. */
const MADE = '\n  "madeBy": "fontbend make",';
/** Whether a person saved this project, so that it may hold their work. */
export const savedByHand = (project: string): boolean => !project.startsWith(`{${MADE}`) && readProject(project) !== null;

/** The link's keys that the font file has a place of its own for. */
const PLACED = ["v", "f", "kit", "dr", "kn", "kg", "wsp"];

/**
 * The weight each drawn letter was drawn at, from where it follows the font's Weight; null for one that stays as it is. A
 * letter of the file belongs to the weight the file gives; "dw" in its settings names the others, 0 for null.
 */
type Homes = Readonly<Record<string, number | null>>;
export const homesOf = ({ settings: { drawings, homes } }: EditorState): Homes => Object.fromEntries(Object.keys(drawings).map((c) => [c, homes[c] ?? null]));
function homesIn(state: EditorState, dw: string): string {
  const homes = { ...state.settings.homes }, given = new Set<string>();
  for (const part of dw.split(",")) {
    const [key = "", weight = "", ...more] = part.split("."), c = readKey(key);
    if (!c || more.length || !/^[0-9]{1,4}$/.test(weight) || Number(weight) > 1000) throw new Error(`settings: "${part}" in dw is no letter and weight`);
    if (given.has(c)) throw new Error(`settings: "${c}" is in dw twice`);
    given.add(c);
    if (Number(weight)) homes[c] = Number(weight); else delete homes[c];
  }
  return homesText(homes, state.settings.drawings);
}

/** The font file in a project, as the page has it open; null for one of a catalog font. */
export async function ownOf(project: string): Promise<Own | null> {
  const p = readProject(project), link = p && decodeSettings(p.link);
  if (!p?.font || !link?.ok || link.settings.source.kind !== "local" || link.settings.source.sha256 === BLANK_SHA256) return null;
  const opened = await readFontFile(p.font.bytes as Uint8Array<ArrayBuffer>, async (b) => b);
  if (!opened.ok) throw new Error("the font file they have open can't be read");
  return { font: openedFont(opened.file, { sha256: link.settings.source.sha256, fileName: p.font.fileName, url: `own:${link.settings.source.sha256}`, oflTemplate: "" }), bytes: opened.file.bytes };
}

export function engine({ fonts: listed, read, instancer, own = [] }: Around) {
  const fonts = own.length ? [...listed, ...own.map((o) => o.font)] : listed;
  let blank: Promise<{ readonly font: CatalogFont; readonly bytes: Uint8Array }> | null = null;
  const blankOf = () => blank ??= (async () => {
    const opened = await readFontFile(blankFont() as Uint8Array<ArrayBuffer>, async (b) => b);
    if (!opened.ok) throw new Error("the empty alphabet did not open");
    return { font: openedFont(opened.file, { sha256: BLANK_SHA256, fileName: `${BLANK_FAMILY}.ttf`, url: "blank:", oflTemplate: "" }), bytes: opened.file.bytes };
  })();
  const fileOf = async (file: FontFile) => { const theirs = own.find((o) => o.font.files.upright.path === file.path); if (theirs) return theirs.bytes; const b = await blankOf(); return file.path === b.font.files.upright.path ? b.bytes : seedVariable(await read(file)); };

  /** The state the page would have with this font open. */
  async function stateOf(source: Source): Promise<EditorState> {
    const font = source.font === undefined ? (await blankOf()).font : fonts.find((f) => f.id === source.font);
    if (!font) throw new Error(`font: there is no "${source.font}"; fontbend fonts lists them`);
    let state = startEditing(font);
    if (source.alphabet) state = setKit(state, source.alphabet);
    for (const [tag, value] of Object.entries(source.axes ?? {})) {
      const axis = font.axes.find((a) => a.tag === tag);
      if (!axis) throw new Error(`axes: ${font.family} has no ${tag}; it has ${font.axes.map((a) => `${a.tag} ${a.min}-${a.max}`).join(", ")}`);
      // As far as the page's sliders go, so what a person set there is made here too.
      const { min, max } = reach(axis);
      if (value < min || value > max) throw new Error(`axes: ${tag} is ${value}; in ${font.family} it goes from ${axis.min} to ${axis.max}${min < axis.min || max > axis.max ? `, stretched from ${min} to ${max}` : ""}`);
      state = setAxis(state, tag, value);
    }
    state = setDrawings(state, Object.fromEntries(each(Object.keys(source.letters), (c) => {
      const drawn = drawnLetter(source, c)!, made = drawnOutline(drawn);
      if (!made) throw new Error(`${c}: its shapes leave no ink`);
      return [c, { ...made, shapes: drawn.shapes }];
    })));
    // An alphabet made from numbers gets its Weight slider with a letter drawn in it, or with a Weight asked for.
    if (source.axes?.wght !== undefined) state = withWeight(state);
    for (const [tag, value] of Object.entries(source.axes ?? {})) state = setAxis(state, tag, value);
    state = setKerns(state, source.pairs ?? {});
    state = setPairing(state, { even: source.evenPairs ?? evenByDefault(source) });
    if (source.settings) {
      const text = new URLSearchParams(linkText(state));
      const given = new Set<string>();
      for (const [k, v] of new URLSearchParams(source.settings)) {
        if (given.has(k)) throw new Error(`settings: "${k}" is there twice`);
        given.add(k);
        if (Object.keys(source.axes ?? {}).some((tag) => axisField(tag) === k)) throw new Error(`settings: "${k}" is in "axes" too; leave it in one`);
        // Pairs kept from their accented letters, which the file has no line for.
        if (k === "kg" && v === "n") { text.set("kg", state.settings.pairing.even ? "ne" : "n"); continue; }
        if (PLACED.includes(k)) throw new Error(`settings: "${k}" has a place of its own in the file`);
        if (k !== "dw") { text.set(k, v); continue; }
        const homes = homesIn(state, v);
        if (homes) text.set(k, homes); else text.delete(k);
      }
      const { state: whole, opened } = openLink([...fonts, (await blankOf()).font], text.toString());
      if (opened.kind !== "shared") throw new Error(`settings: ${opened.kind === "damaged" ? opened.reason : opened.kind === "older" ? `${opened.skipped.join(", ")} can't be read` : "they can't be read"}`);
      state = withShapes(whole, shapesText(state.settings.drawings));
    }
    if (source.space !== undefined) {
      const own = await spaceOf(state), asked = Math.round(sizeOf(source.space, sizesIn(source.sizes))), share = shareOf(state), most = own + Math.floor(WORD_SPACING.max * share), least = Math.max(0, own + Math.ceil(WORD_SPACING.min * share));
      if (asked !== own && inColumns(readTables(await assembled(state)))) throw new Error(`space: every letter of this font is ${own} wide, and so is its space; write ${own}, or take "space" away`);
      if (asked < least || asked > most) throw new Error(`space: it is ${asked}; in this font it goes from ${least} to ${most}`);
      state = setWordSpacing(state, share && Math.round((asked - own) / share));
    }
    return { ...withAbout(withMarks(state, marksOfSource(source)), source.about), name: source.name };
  }

  /** How wide the made font's space is with no word spacing, in thousandths of an em. */
  const spaceOf = async (state: EditorState): Promise<number> => Math.round(lettersOf((await make(setWordSpacing(state, 0))).bytes)(" ", {})?.advance ?? 0);
  /** How much of the word spacing holds (core/spacing). */
  const shareOf = (state: EditorState) => wordShare(numbersOf(state)[ONE_WIDTH] ?? 0);
  /** How much the state's word spacing adds to its space. */
  const addedTo = (state: EditorState) => Math.round(state.settings.wordSpacing * shareOf(state));

  /** The font, letters of its own and all, before its axes are set. */
  const assembled = async (state: EditorState): Promise<Uint8Array<ArrayBuffer>> =>
    state.font.mixed ? assemble(state.font, inPlace(fileOf, fonts)) : (await fileOf(state.font.files.upright)).slice();

  /** The font file as the page's Download window makes it, and the name it goes by. `weights`: with its Weight kept as a slider. */
  async function make({ font: set, ...state }: EditorState, about?: About, weights = false): Promise<{ readonly bytes: Uint8Array; readonly stem: string; /** What Word and Windows list it as. */ readonly menu: string }> {
    const font = weights ? slidingFont(set) : set, s = state.settings, axes = weights ? keptVariable(font.axes, s.axes, new Set(["wght"])) : s.axes;
    if (weights && s.effect) throw new Error("--weights: a font with an effect has one weight");
    const look = lookOf(s), names = madeNames(font, state.name ?? "", font.axes, axes, look, about && infoOf(about));
    const drawn = Object.keys(font.mixed?.drawings ?? {}).join("") + codingChars(font.mixed?.coding ?? null) + scriptChars(font.mixed?.scripts ?? {});
    const { bytes } = fontMaker(await instancer(), { original: await assembled({ ...state, font }), axes: font.axes, category: font.category })(axes, names, s.subset, look, s.subsetText, drawn);
    return { bytes: withDrawings(bytes), stem: fileStem(names), menu: menuName(names) };
  }

  /** The project a person opens on the page; without `file`, for a page that has the font file open. */
  const projectOf = async (state: EditorState, file = true): Promise<string> =>
    writeProject(state, linkText(state), file && state.font.local ? { fileName: `${BLANK_FAMILY}.ttf`, bytes: (await blankOf()).bytes } : null, [], !file).replace("{", `{${MADE}`);

  /** The state a project holds. */
  async function openProject(text: string): Promise<EditorState> {
    const p = readProject(text);
    if (!p) throw new Error("this is not a project saved in Fontbend");
    const { state, opened } = openLink([...fonts, (await blankOf()).font], p.link);
    if (opened.kind !== "shared") throw new Error(opened.kind === "noFile" ? "the project is of a font opened from a file; only those started from an alphabet or an open font can be taken back" : "the project can't be read; it may come from a newer Fontbend");
    return { ...withAbout(withMarks(withShapes(state, p.shapes), p.marks ?? NO_MARKS), p.about ?? undefined), name: p.name };
  }

  /** A letter as it stands in the font, to draw on from. */
  async function letter(source: Source, c: string): Promise<LetterText | null> {
    if (source.letters[c]) return source.letters[c]!;
    // An accented letter stands on the plain one of the file, where that has one.
    const drawn = source.alphabet && Object.hasOwn(source.letters, [...c.normalize("NFD")][0]!) ? (await stateOf(source)).settings.drawings : {};
    const own = source.alphabet && kitLetters(source.alphabet, drawn, [c]).get(c);
    if (own) return letterText(own, true);
    const state = await stateOf(source), found = lettersOf(await assembled(state))(c, numbersOf(state));
    return found && found.ink.length ? letterText(shapesFrom(found), true) : null;
  }

  /** The font file with what a person changed in its project. */
  const take = async (source: Source, project: string): Promise<Taken> => into(source, await openProject(project));
  /** The font file with letters written by hand, as the sheet's reader outlines them (core/handwriting). */
  const write = async (source: Source, letters: Readonly<Record<string, Outline>>): Promise<Taken> => into(source, setHandwriting(await stateOf(source), letters));
  /** How tall the font's capitals are, in thousandths of an em. */
  async function capOf(source: Source): Promise<number> {
    if (source.font === undefined) return BLANK_HEIGHTS.capHeight!;
    const state = await stateOf(source), heights = heightsOf(await assembled(state))?.(numbersOf(state));
    return heights?.capHeight ? (heights.capHeight * 1000) / heights.em : BLANK_HEIGHTS.capHeight!;
  }

  async function into(source: Source, theirs: EditorState): Promise<Taken> {
    const mine = await stateOf(source), { wordSpacing: is } = theirs.settings;
    const spaces = source.space === undefined && !is ? null : [(await spaceOf(mine)) + addedTo(mine), (await spaceOf(theirs)) + addedTo(theirs)] as const;
    const { source: made, changes: said } = taken(source, mine, theirs, spaces), before = homesOf(mine), homes = homesOf(theirs), changes = [...said];
    for (const [c, now] of Object.entries(homes)) if (c in before && before[c] !== now) changes.push(`${c}: ${now === null ? "stays as it is at every weight" : `follows the weight from ${now}`}`);
    return { changes, source: await homed(made, homes) };
  }

  /** The font file with the letters in `homes` drawn at those weights; the others belong to the weight it gives. */
  async function homed(source: Source, homes: Homes): Promise<Source> {
    const text = new URLSearchParams(source.settings);
    text.delete("dw");
    const { settings: _s, ...rest } = source, bare: Source = { ...rest, ...(text.size > 0 && { settings: text.toString() }) }, given = homesOf(await stateOf(bare));
    const others = Object.entries(given).flatMap(([c, home]) => (c in homes && homes[c] !== home ? [`${keyText(c)}.${homes[c] ?? 0}`] : []));
    if (!others.length) return bare;
    text.set("dw", others.join(","));
    return { ...rest, settings: text.toString() };
  }

  /** The font file of a project someone began on the page. */
  async function sourceOf(project: string): Promise<Source> {
    const theirs = await openProject(project), from = theirs.settings.source, { kit } = theirs.settings;
    const start = from.kind === "catalog" ? { font: from.id } : from.sha256 !== BLANK_SHA256 ? { font: baseFont(theirs.font).id } : kit ? { alphabet: kit } : {};
    return (await take({ name: theirs.name ?? defaultFamily(theirs.font), ...start, letters: {} }, project)).source;
  }

  /** `next` with the letters locked in `was` that no one drew still looking as they did, though made from another letter that changed. */
  async function lockedStill(was: Source, next: Source): Promise<{ readonly source: Source; readonly kept: readonly string[] }> {
    const bare = (was.locked ?? []).filter((c) => !was.letters[c] && !next.letters[c]);
    if (!bare.length) return { source: next, kept: [] };
    const a = await stateOf(was), b = await stateOf(next), from = (s: EditorState, c: string) => `${s.settings.mix[c] ?? baseFont(s.font).id} ${!!s.settings.kit}`;
    const moved = bare.filter((c) => from(a, c) !== from(b, c));
    if (moved.length) throw new Error(`${moved.join(" ")}: locked, so it stays the letter of the font it is from. Only the person unlocks it, on the page`);
    if (next.font !== undefined) return accentsStill(next, a, b, bare);
    const generated = ({ settings: { kit, drawings } }: EditorState) => {
      if (kit) return kitLetters(kit, drawings, bare);
      const all = withAccented(drawings);
      return new Map(bare.flatMap((c) => {
        const letter = all[c] && drawnOf(all[c]);
        return letter ? [[c, letter] as const] : [];
      }));
    };
    const old = generated(a), now = generated(b), kept = bare.filter((c) => old.has(c) && JSON.stringify(old.get(c)) !== JSON.stringify(now.get(c)));
    return { source: kept.length ? { ...next, letters: { ...next.letters, ...Object.fromEntries(kept.map((c) => [c, letterText(old.get(c)!, !!a.settings.kit)])) } } : next, kept };
  }

  /** The same in an open font, whose accented letters are put together from the drawn ones as it is made: `a` before the change, `b` after it. */
  async function accentsStill(next: Source, a: EditorState, b: EditorState, bare: readonly string[]): Promise<{ readonly source: Source; readonly kept: readonly string[] }> {
    const was = a.settings.drawings, is = b.settings.drawings, same = (c: string) => was[c]?.d === is[c]?.d && was[c]?.advance === is[c]?.advance;
    const redrawn = [...new Set([...Object.keys(was), ...Object.keys(is)])].filter((c) => !same(c));
    if (!redrawn.length) return { source: next, kept: [] };
    // Only what the drawings change: a slider or a setting reaches a locked letter as it does the others.
    const after = setDrawings(a, Object.fromEntries(redrawn.map((c) => [c, is[c] ?? null]))), at = numbersOf(a);
    const [old, now] = (await Promise.all([a, after].map(assembled))).map((font) => lettersOf(font)), homes: Record<string, number | null> = { ...homesOf(b) }, letters = { ...next.letters }, kept: string[] = [];
    for (const c of bare) {
      const letter = old!(c, at);
      if (!letter?.ink.length || JSON.stringify(letter) === JSON.stringify(now!(c, at))) continue;
      kept.push(c);
      letters[c] = letterText(shapesFrom(letter), true);
      // It goes on through the weights as the letter it stood on did.
      homes[c] = followsWeight(a, [...c.normalize("NFD")][0]!) === false ? null : ownWeight(a);
    }
    return { source: kept.length ? await homed({ ...next, letters }, homes) : next, kept };
  }

  return { lockedStill, stateOf, make, projectOf, openProject, sourceOf, homed, letter, take, write, capOf };
}

/** An alphabet of one's own has no pairs but Fontbend's; an open font brings its own. */
const evenByDefault = (source: Source): boolean => source.font === undefined;

/** Each axis at one value: its own, or where a range is kept, the font's. */
const numbersOf = (state: EditorState): Record<string, number> => Object.fromEntries(Object.entries(state.settings.axes).filter((e): e is [string, number] => typeof e[1] === "number"));

export type Taken = { readonly source: Source; readonly changes: readonly string[] };

const sameShape = (a: Shape, b: Shape) => writeShape(a) === writeShape(b);
const shifted = (s: Shape, by: number): Shape => (by ? { ...s, nodes: s.nodes.map((p) => ({ ...p, x: p.x + by, ...(p.in && { in: { x: p.in.x + by, y: p.in.y } }), ...(p.out && { out: { x: p.out.x + by, y: p.out.y } }) })) } : s);

/**
 * `made` with each letter written with another one (@o) still as it stands on their page: a page's letter is a drawing of
 * its own, so their change to o is not one to q. Such a line is written out where the letter it names is another now.
 */
function apart(source: Source, made: Source, mine: EditorState, theirs: EditorState, changes: string[]): Source {
  const letters: Record<string, LetterText> = { ...made.letters };
  for (const [c, text] of Object.entries(letters)) {
    const is = theirs.settings.drawings[c], own = is && drawnOf(is), was = mine.settings.drawings[c], before = was && drawnOf(was);
    if (!own?.shapes.length || !text.shapes.some((line) => /^(cut +)?@/.test(line.trimStart()))) continue;
    const read = (from: Source, lines: readonly string[]) => { try { return shapesIn(from, c, lines, [c]); } catch { return null; } };
    // Compare raw parts before side bearings bring the finished letter into range.
    const by = text.sides && before ? before.shapes[0]!.nodes[0]!.x - read(source, source.letters[c]!.shapes)![0]!.nodes[0]!.x : 0;
    let from = 0;
    const lines = text.shapes.flatMap((line) => {
      const now = read(made, [line]), page = own.shapes.slice(from, from += (read(source, [line]) ?? now ?? []).length).map((s) => shifted(s, -by));
      return now?.length === page.length && now.every((s, i) => sameShape(s, page[i]!)) ? [line] : page.map((s) => writeShape(s));
    });
    if (lines.join() === text.shapes.join()) continue;
    letters[c] = { ...text, shapes: lines };
    changes.push(`${c}: written out as it stands, for a letter it was made of has changed`);
  }
  return { ...made, letters };
}

/** Match each occurrence just once, including repeated notes at the same point. */
function unmatched(notes: readonly string[], other: readonly string[]): string[] {
  const left = [...other];
  return notes.filter((note) => {
    const i = left.indexOf(note);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}

/** A project that began from another font than the file, or is of another font by now. */
export class AnotherFont extends Error {}

/** The font file with what a person changed on the page, `theirs`, in it, and what that was. What they left alone stays as it is written. `spaces`: how wide the space was and is, where either says so. */
function taken(source: Source, mine: EditorState, theirs: EditorState, spaces: readonly [number, number] | null): Taken {
  const changes: string[] = [], a = mine.settings, b = theirs.settings;
  if (JSON.stringify(a.source) !== JSON.stringify(b.source)) throw new AnotherFont("the project started from another font than this file");
  // Every alphabet starts from the same empty font, so another font of theirs is known by its name and its letters.
  const own = Object.keys(a.drawings), alike = own.filter((c) => { const was = drawnOf(a.drawings[c]!), is = b.drawings[c] && drawnOf(b.drawings[c]!); return was && is && !changed(was, is).length; });
  if ((theirs.name ?? source.name) !== source.name && !own.length && a.kit && b.kit && KIT_PARTS.some((p) => a.kit![p] !== b.kit![p]))
    throw new AnotherFont(`the project is "${theirs.name}", with another alphabet than "${source.name}"; if it is this font, set "name" to "${theirs.name}" here first`);
  if ((theirs.name ?? source.name) !== source.name && !own.length && Object.keys(b.drawings).length && !!a.kit !== !!b.kit)
    throw new AnotherFont(`the project is "${theirs.name}", another font than "${source.name}"; if it is this font, set "name" to "${theirs.name}" here first`);
  if ((theirs.name ?? source.name) !== source.name && own.length && alike.length * 2 < own.length)
    throw new AnotherFont(`the project is "${theirs.name}" and shares ${alike.length} of the ${own.length} letters of "${source.name}"; if it is this font, set "name" to "${theirs.name}" here first`);
  const said = (what: string, was: unknown, is: unknown) => { changes.push(`${what}: ${was ?? "none"} -> ${is ?? "none"}`); };

  const name = theirs.name ?? source.name;
  if (name !== source.name) said("name", source.name, name);
  const alphabet = b.kit ?? undefined;
  for (const p of KIT_PARTS) if (a.kit?.[p] !== alphabet?.[p]) said(`alphabet ${p}`, a.kit?.[p], alphabet?.[p]);

  const letters: Record<string, LetterText> = { ...source.letters };
  for (const c of new Set([...Object.keys(a.drawings), ...Object.keys(b.drawings)])) {
    const was = a.drawings[c], is = b.drawings[c], before = was && drawnOf(was), after = is && drawnOf(is);
    if (!after) { changes.push(`${c}: their drawing is gone`); delete letters[c]; continue; }
    const news = before && before.shapes.length ? changed(before, after) : ["drawn by them"];
    if (!news.length) continue;
    const own = before && again(source, c, before, after);
    letters[c] = own?.text ?? letterText(after);
    changes.push(`${c}: ${news.join(", ")}${own?.parted.length ? `; ${own.parted.join(", ")} is its own drawing here now, other letters keep the shared one` : ""}${own?.plain ? `; ${own.plain} line${own.plain > 1 ? "s" : ""} with strokes or sizes by name ${own.plain > 1 ? "are outlines" : "is an outline"} in plain numbers now` : ""}`);
  }

  const pairs: Record<string, number> = { ...source.pairs };
  for (const p of new Set([...Object.keys(a.kerns), ...Object.keys(b.kerns)])) if (a.kerns[p] !== b.kerns[p]) {
    said(`pair ${p}`, a.kerns[p], b.kerns[p]);
    if (b.kerns[p] === undefined) delete pairs[p]; else pairs[p] = b.kerns[p]!;
  }
  if (a.pairing.even !== b.pairing.even) said("evenPairs", a.pairing.even, b.pairing.even);

  if (spaces && spaces[0] !== spaces[1]) said("space", ...spaces);
  const space = !spaces ? undefined : spaces[0] === spaces[1] ? source.space : spaces[1];

  // The rest is told as the link writes it, sliders by their axis.
  const p = new URLSearchParams(linkText(mine)), q = new URLSearchParams(linkText(theirs)), axes: Record<string, number> = { ...source.axes }, settings = new URLSearchParams(source.settings);
  for (const k of new Set([...p.keys(), ...q.keys()])) {
    if (PLACED.includes(k) || k === "dw" || p.get(k) === q.get(k)) continue;
    // Put back to its default, a Weight may leave their alphabet without the slider.
    const slider = [...theirs.font.axes, ...mine.font.axes].find((x) => axisField(x.tag) === k)?.tag, value = slider && b.axes[slider];
    said(slider ? `slider ${k}` : `setting ${k}`, p.get(k), q.get(k));
    const follow = k === "wght" ? Object.keys(theirs.settings.homes) : [];
    if (follow.length) changes.push(`${follow.join(" ")} follow${follow.length > 1 ? "" : "s"} the Weight by ${follow.length > 1 ? "themselves" : "itself"}: no need to draw again`);
    if (slider) delete axes[slider];
    settings.delete(k);
    if (slider && typeof value === "number") axes[slider] = value; else if (q.get(k) !== null) settings.set(k, q.get(k)!);
  }
  if (a.pairing.accents !== b.pairing.accents) {
    said("pairs hold for accented letters", a.pairing.accents, b.pairing.accents);
    if (b.pairing.accents) settings.delete("kg"); else settings.set("kg", "n");
  }
  // Notes and locks are theirs, but for a note that is done.
  const marks = marksText(marksOf(theirs)), noted = (s: Pick<Source, "notes">) => Object.entries(s.notes ?? {}).flatMap(([c, all]) => all.map((n) => `${c} at ${n}`)), old = noted(source), now = noted(marks), fresh = unmatched(now, old);
  changes.push(...fresh.map((n) => `note on ${n}`), ...unmatched(old, now).map((n) => `note taken back: ${n}`));
  const locks = JSON.stringify(source.locked ?? []) !== JSON.stringify(marks.locked ?? []);
  if (locks && !marks.locked) changes.push("locked: none now");
  const told = marksSaid({ ...(fresh.length > 0 && { notes: marks.notes! }), ...(locks && marks.locked && { locked: marks.locked }) });
  if (told) changes.push(told);
  // A project that says nothing of its maker leaves what the file says; an open font keeps its own license.
  const { license: given, ...details } = aboutGiven(b.about ?? source.about ?? {}), made: About = { ...details, ...(given && !startsOpen(source.font) && { license: given }) }, was = aboutGiven(source.about ?? {});
  const facts = (["designer", "url", "version", "license"] as const).filter((k) => was[k] !== made[k]);
  for (const k of facts) said(k, was[k], made[k]);
  const { alphabet: _a, axes: _x, notes: _t, locked: _k, pairs: _p, evenPairs: _e, settings: _s, letters: _l, space: _w, name: _n, about: _b, ...kept } = source, about = facts.length ? made : source.about;
  return { changes, source: apart(source, {
    ...kept, name,
    ...(alphabet && { alphabet }),
    ...((source.axes || Object.keys(axes).length > 0) && { axes }),
    letters,
    ...(space !== undefined && { space }),
    ...((source.pairs || Object.keys(pairs).length > 0) && { pairs }),
    ...((source.evenPairs !== undefined || b.pairing.even !== evenByDefault(source)) && { evenPairs: b.pairing.even }),
    ...(settings.size > 0 && { settings: settings.toString() }),
    ...marks,
    ...(about && Object.keys(about).length > 0 && { about }),
  }, mine, theirs, changes) };
}

/** What differs between a letter and the same letter later, in a few words. */
function changed(before: Drawn, after: Drawn): string[] {
  const news: string[] = [], counts = [before, after].map((d) => d.shapes.reduce((n, s) => n + s.nodes.length, 0)) as [number, number];
  if (before.shapes.length !== after.shapes.length) news.push(`${before.shapes.length} -> ${after.shapes.length} shapes`);
  else if (before.shapes.some((s, i) => s.nodes.length !== after.shapes[i]!.nodes.length || s.ink !== after.shapes[i]!.ink)) news.push(`${counts[0]} -> ${counts[1]} points`);
  else {
    let points = 0, handles = 0;
    const at = (p: { x: number; y: number } | undefined) => (p ? `${p.x},${p.y}` : "");
    before.shapes.forEach((s, i) => s.nodes.forEach((p, k) => { const q = after.shapes[i]!.nodes[k]!; if (at(p) !== at(q)) points++; else if (at(p.in) !== at(q.in) || at(p.out) !== at(q.out)) handles++; }));
    if (points) news.push(`${points} point${points > 1 ? "s" : ""} moved`);
    if (handles) news.push(`${handles} curve${handles > 1 ? "s" : ""} bent`);
  }
  if (before.advance !== after.advance) news.push(`advance ${before.advance} -> ${after.advance}`);
  return news;
}

/**
 * A changed letter as the file writes it. A line whose shapes they left alone keeps its words, so a part that letters
 * share stays shared; one they changed becomes the letter's own drawing, and `parted` names the parts that did. `plain`:
 * how many lines lost their strokes or the sizes they named, which a point moved by hand can't keep.
 */
function again(source: Source, c: string, before: Drawn, after: Drawn): { readonly text: LetterText; readonly parted: readonly string[]; readonly plain: number } {
  const text = source.letters[c]!, plain = (shapes: readonly string[]) => shapesIn(source, c, shapes, [c]);
  // Lines of a letter with room at its sides stand where they were written, so its ink moves back there.
  const box = text.sides && inkBoxOf(after.shapes), by = box ? before.shapes[0]!.nodes[0]!.x - plain(text.shapes)[0]!.nodes[0]!.x : 0;
  const back = (s: Shape): string => writeShape(shifted(s, -by));
  const parted: string[] = [], sizes = sizesIn(source.sizes), named = (line: string) => /^(cut +)?(stroke|ring) /.test(line) || sized(line, sizes) !== line.trim().replace(/ +/g, " ");
  let from = 0, loose = 0;
  const shapes = text.shapes.flatMap((line) => {
    const was = before.shapes.slice(from, from += plain([line]).length), is = after.shapes.slice(from - was.length, from);
    if (was.length === is.length && was.every((s, i) => sameShape(s, is[i]!))) return [line];
    if (line.startsWith("@")) parted.push(line.split(" ")[0]!); else if (named(line)) loose++;
    return is.map(back);
  });
  shapes.push(...after.shapes.slice(from).map(back));
  // A room they left as it was keeps its words too.
  const kept = <T extends number | string>(was: T | undefined, now: number) => (was !== undefined && Math.round(sizeOf(was, sizes)) === Math.round(now) ? was : now);
  return { text: box ? { sides: [kept(text.sides?.[0], box.l), kept(text.sides?.[1], after.advance - box.r)], shapes } : { advance: kept(text.advance, after.advance), shapes }, parted, plain: loose };
}

/** The characters a font has, and the outline of one, for whoever checks it. */
export const charsOf = (font: Uint8Array): ReadonlyMap<number, number> => glyphMap(readTables(font).get("cmap")!);
export const pathIn = (font: Uint8Array, c: string): string => { const t = readTables(font), g = charsOf(font).get(c.codePointAt(0)!); return g === undefined ? "" : glyphPath(t, g); };

/**
 * The commands of `fontbend`: a font file started, looked at, checked, made and handed to a person. Nothing here knows
 * of a disk or a screen; the program that runs it gives those (main.mjs, a test, a server for AI tools).
 */
import { stopShort } from "../core/kitWeights";
import catalogData from "../catalog.json";
import ownFonts from "../own.json";
import { parseCatalog, type CatalogFont, type FontFile } from "../core/catalog";
import { isOfl, ownTerms, saleOf } from "../core/download";
import { charName } from "../core/draw";
import { MAX_SIDE, readPage, shrink, type Gray } from "../core/handwriting";
import type { Instancer } from "../core/harfbuzz";
import { KITS, KIT_IDS, type KitId } from "../core/kit";
import { lettersOf } from "../core/letters";
import { parseLibrary, withOwnFonts } from "../core/library";
import { creditsOf } from "../core/mixing";
import { photoOf } from "../core/photo";
import type { Shaper } from "../core/shaper";
import { shapesFrom, type Shape } from "../core/shapes";
import type { Outline } from "../core/svg";
import { variantOf } from "../core/variants";
import { infoOf } from "../core/about";
import { hasOfl, licenseText, openLicense } from "./about";
import { check, measures } from "./check";
import { charsOf, engine, savedByHand, type Engine, type Own, homesOf } from "./engine";
import { look } from "./look";
import type { Less } from "./shapeText";
import { changed, drawnLetter, keepLocked, readSource, writeSource, type LetterText, type Source } from "./source";

/** What the commands need of the program around them. */
export type Around = {
  readonly read: (path: string) => Promise<Uint8Array>;
  readonly write: (path: string, data: Uint8Array | string) => Promise<void>;
  readonly archive: (from: string, to: string) => Promise<void>;
  readonly exists: (path: string) => Promise<boolean>;
  /** A font file of the catalog or the library. */
  readonly font: (file: FontFile) => Promise<Uint8Array>;
  readonly deflate: (bytes: Uint8Array) => Uint8Array;
  readonly inflate: (bytes: Uint8Array) => Uint8Array;
  readonly instancer: () => Promise<Instancer>;
  readonly shaper: () => Promise<Shaper>;
  /** The font files someone opened on the page that is connected (cli/live). */
  readonly own?: () => readonly Own[];
  /** Hands the page that is connected all versions of a letter to pick from; the file gets the first. */
  readonly offer?: (letter: string, versions: readonly LetterText[]) => void;
};
/** What a command answers: a few lines, and the same for a program (`--json`). */
export type Answer = { readonly say: string; readonly data: unknown };

const USAGE = `fontbend <command>

  help drawing | settings  drawing guide | effects
  new <file> [--like ${KIT_IDS.join("|")}] [--font <id>]   start
  show <file>              JSON
  letter <file> <letters>  letters as drawn
  change <file> '{"letters": ...}' or - for stdin
  look <file> [--letters RQa] [--text "..."] [--only] [--before <earlier file>] [-o out.png]
                           points, the alphabet, your lines
  check <file>             what is off
  make <file> [--weights]  .ttf, .fontbend with optional Weight slider
  take <file> <theirs>     import edits
  hand <file> <photo> ...  from sheet photos
  connect <file> <code>    their open font, live
  wait <file>              ends once they ask on the page
  fonts [word]             to start from
  mcp [folder]             as AI tools
  licenses                 of its parts
  --json                   as data`;

/** How a font's file is written. */
export const FORMAT = `The file:
{ "name": "Harbor", "alphabet": { "stem": 90 },
  "sizes": { "S": 90, "B": 78, "x": 500, "top": "x+10" },
  "parts": { "stem": "0,0 0,x S,x S,0" },
  "letters": {
    "o": { "sides": [42, 42], "shapes": ["ring S,B 0,-10/215,255 0,top/255,215 430,top/215,255 430,-10/255,215"] },
    "n": { "sides": [62, 54], "shapes": ["@stem", "arch S,B 0,0 380,top"] },
    "v": { "advance": 460, "shapes": ["stroke S,B 59,x 229,0", "stroke S,B 399,x 229,0"] } },
  "space": 240, "pairs": { "AV": -30 } }

alphabet  what you don't draw: stem 20-260 upright strokes, bar 20-220 level ones, width 40-180 %, round 0-100 corners,
          small 380-640 height of x, second 20-100 % thin strokes, notch 0-100 cuts at joins, room 40-200 % spacing.
          Or an open font: "font": "inter", "axes": { "wght": 700 }
sizes     names for numbers; sums: x-B, S*.5+10
letters   in thousandths of an em, y up: baseline 0, capitals 700, b d h k l 740. "advance", or "sides": room [left, right].
          á “ : ½ © are made from yours.
shapes    closed outlines, added or "cut"; a cut cuts all before it.
          Corners: x,y, x,y/radius or x,y/90,200: 90 back on the edge before, 200 on the next; ~70 after it: squarer; ~58,70: each side.
          Between two corners a curve: x,y (x,y x,y) x,y. SVG paths too.
          @name: a part or letter; x,y moves it, then mirror, flip, 90%, 30deg: 9 is "@6 mirror flip".
strokes   S thick where upright, B where level; then level, upright, across or round: ends at its points.
          ring S,B ...            a closed one's outside: O
          stroke S,B outside ...  its outer edge, turning one way: C J U
          arch S,B 0,0 380,top    from a stem's foot to the far corner: n h m r. u: 380,x 0,-10
          bowl S,B 0,-10 430,top  the same all round: b p. d q g: 430,-10 0,top. The far corner takes a radius
          stroke S,B ...          its middle: S s, diagonals; or left, right: its ink's side
          stroke S,B to 40,34 ... thinner to its end
pairs     spaced already; numbers add; "evenPairs": false: only them
code      every letter as wide: "settings": "mono=1"
about     "designer", "url", "version", "license": "OFL"`;
/** What a font of the file takes besides, in the words of a share link. */
export const SETTINGS = `What the file has no place of its own for goes into "settings", written as in a link of fontbend.com:
{ "settings": "trk=20&fx=inline.24&fill=1" }

trk     room between all letters, -100 to 300 thousandths of an em
lh      line height in percent, 80 to 300
opt     OpenType features the font has: ss01, cv05, zero, onum, tnum, with commas
mix     letters from open fonts: fraunces.ag,playfair.R
fx      an effect in every letter: outline.40, inline.24, stencil.45, shadow.70.12, glitch.60.3; colors after it: shadow.70.0.text.e4572e
live    letters that change as they repeat: hand.40, or every 4th from another font: font.fraunces.4
code    for a font for code: 7ffffffff.slash.term
add     an alphabet the font lacks: cyrillic.literata,greek.inter
fill=1  letters the font lacks, built from its own
tf=1    figures of one width; mono=1: every letter
lvl=1   lines as tall on every system
sub     what stays: all, western-turkish, western, basic, or text with subt=ABC
dw      the Weight each drawn letter was drawn at; from there it follows the font's Weight by itself, so it needs no drawing again

Sliders go into "axes", the rest has its own key in the file. "alphabet": "none" leaves only the letters you draw.`;
/** What a type designer would tell somebody who draws a first font. The numbers are the middle of 94 open sans and slab fonts in bold, in brackets where eight of ten lie. */
export const DRAWING = `Drawing letters. The numbers are what is usual in 94 good sturdy fonts, in brackets where most lie.

start     Say your idea in one sentence and keep its shape in "parts". Draw n o H O first and look at them as words:
          look <file> --text "noon HOHO onion". Then b d p q h m u r from n and o, C G Q D from O, E F L T P R B from H; a e g s S and figures last.
idea      Put it where strokes cross or end: bars, ends, tails, dots. It belongs in eight letters or more, and you leave it out where it hurts one.
          Bowls stay good plain curves. Flat tops or cut corners on every o e a s S 8 make them boxy and easily mixed up.
strokes   Level strokes are thinner than upright ones: 85 % (78-94). The bar of 4 and the foot of 2 are level strokes too.
          The sides of O and o are 102 % of a straight stem, capitals' stems 102 % of small letters'. Where slanted strokes meet, as in V W M, thin
          them towards the point or cut a notch, or it turns into a dark spot.
heights   Round letters go 10-12 past the line. x stands at 75 % of the capitals (70-79).
widths    Of the ink. Beside H: O 112 %, B 96, S 93, E 83. D is 90 % of O. Beside n: o 107 %, a 98, s 91, t 75. e is 96 % of o. 0 is 84 % of O.
room      "sides" of a straight stem: about half its thickness. A round side takes two thirds of that, V and A a quarter or none.
          n's two sides together are two thirds of the room inside n.
          "space" is 37 % of n with its sides (31-51), nearer 40 in narrow fonts.
alike     6 9 8 0, D O, u v must differ at a glance. The bowl of 6 reaches 63 % of its height (61-66) and its arm ends open;
          the upper opening of 8 is 86 % as wide as the lower; D has square corners at its stem; v is pointed, u is round
          and keeps its right stem down to the line.
joins     An arch leaves its stem half a level stroke below the top, and the space under it is highest at 48-64 % of its width. A square corner
          at the stem makes n lean. The shapes "arch" and "bowl" branch well by themselves.
inside    An opening under 45 fills in when small, a e s first: thin the level strokes there before you widen the letter.
          Soft curves outside want soft ones inside. The waist of 8 B 3 & is one smooth joint without a nick. S is one curve, not two halves.
curves    A point stands at the left, right, top and foot of a curve and nowhere else. A curve reaches a straight line without a bend in it.
signs     Draw ¨ ¸ ´ ˆ ˜ ˘ ˇ ˙ once, where they stand on a small letter: every letter that wears one takes it. ß € @ & and the accents you did
          not draw come from the alphabet you started from. Look at them beside yours.
accents   They are lighter than the letter and stand about 50 clear of it (35-70). The tail of ç and ş hangs from the middle.
look      Look at each letter large, then at words at 18 pixels: a letter that is darker, lighter or wider than its neighbours shows there.
          check names slips. It does not see beauty.`;
export const HELP = `${USAGE}\n\n${FORMAT}`;

/** The most fonts listed. */
const LISTED = 40;

/** The fonts to start from; the library is read only once it is asked for. */
let every: Promise<readonly CatalogFont[]> | null = null;
const fonts = () => every ??= import("../library.json").then(({ default: library }) => { const own = withOwnFonts(parseCatalog(catalogData), ownFonts).fonts; return [...own, ...parseLibrary(library, own.map((f) => f.id))]; });

/** `alone`: the font takes nothing from another, so the library stays unread. */
export const engineOf = async (around: Around, alone = false): Promise<Engine> => engine({ fonts: alone ? [] : await fonts(), read: around.font, instancer: around.instancer, own: around.own?.() });

export async function run(args: readonly string[], around: Around): Promise<Answer> {
  const asked = parted(args), [command, path] = asked.words;
  try { return await answer(asked, around); } catch (e) {
    // A picture of an earlier try must not pass for this one.
    const out = command === "look" && path ? pictureOf(path, asked.options) : "";
    if (!(e instanceof Error) || !/[.]png$/i.test(out) || !(await around.exists(out))) throw e;
    throw new Error(`${e.message}; ${out} still shows the font as it was`);
  }
}

/** The file before a change, for its locks. Of one that can't be read as it stands, `whole` false, the locked letters alone. */
/** A change that gives a letter as a list of drawings, as one change for each; null for any other. */
function versionsIn(text: string): { readonly letter: string; readonly sets: readonly string[] } | null {
  let set: { letters?: unknown } | null = null;
  try { set = JSON.parse(text) as { letters?: unknown } | null; } catch { return null; }
  const letters = set?.letters;
  if (typeof letters !== "object" || letters === null) return null;
  const lists = Object.entries(letters).filter((e): e is [string, unknown[]] => Array.isArray(e[1])), [first] = lists;
  if (!first) return null;
  const [letter, drawings] = first;
  if (lists.length > 1) throw new Error(`${lists.map(([c]) => c).join(" ")}: give versions of one letter at a time`);
  if (drawings.length < 2 || drawings.length > 4 || !drawings.every((d) => typeof d === "object" && d !== null)) throw new Error(`${letter}: give two to four versions, each { "advance": 600, "shapes": ["…"] }`);
  return { letter, sets: drawings.map((d) => JSON.stringify({ ...set, letters: { ...letters, [letter]: d } })) };
}

const locksIn = (text: string): { readonly was: Source; readonly whole: boolean } => {
  try { return { was: readSource(text), whole: true }; } catch {
    let raw: Partial<Source> = {};
    try { raw = JSON.parse(text) as Partial<Source>; } catch { /* nothing can be read of it */ }
    if (!Array.isArray(raw.locked) || !raw.locked.length) return { was: { name: "", letters: {} }, whole: false };
    const { sizes, parts } = raw, locked = raw.locked, letters = Object.fromEntries(Object.entries(raw.letters ?? {}).filter(([c]) => locked.includes(c)));
    try { return { was: readSource(JSON.stringify({ name: "-", alphabet: "none", sizes, parts, letters, locked })), whole: false }; }
    catch (e) { throw new Error(`${locked.join(" ")}: locked, but the file can't be read, so they can't be kept: ${(e as Error).message}`); }
  }
};
const stays = (letters: readonly string[]) => `${letters.join(" ")}: locked, so drawn as before`;

/** A change of license must not leave two different sets of terms beside the same font. */
async function checkTerms(around: Around, path: string, own: boolean, replacement?: string): Promise<boolean> {
  if (!(await around.exists(path))) return false;
  const old = new TextDecoder().decode(await around.read(path));
  if (old === replacement) return false;
  if (!(own ? old.endsWith(ownTerms("")) : hasOfl(old))) throw new Error(`${path} may belong to another project. Move it before exporting.`);
  return true;
}

async function archiveTerms(around: Around, path: string): Promise<string> {
  let backup = `${path}.bak`;
  for (let i = 2; await around.exists(backup); i++) backup = `${path}.${i}.bak`;
  await around.archive(path, backup);
  return backup;
}

const pictureOf = (path: string, options: Options) => options.o ?? `${stemOf(path)}.png`;

async function answer({ words, options }: ReturnType<typeof parted>, around: Around): Promise<Answer> {
  const [command = "help", path, ...rest] = words;
  if (command === "help") { const say = path === "drawing" ? DRAWING : path === "settings" ? SETTINGS : linesOf(path) || HELP; return { say, data: { help: say } }; }
  if (command === "wait") throw new Error("wait needs connect running on this file");
  const open = async (file: string) => readSource(new TextDecoder().decode(await around.read(file)));
  if (options.o !== undefined && command !== "look") throw new Error(`-o names look's picture; what ${command} writes stands beside the file, under its name`);
  if (command === "fonts") return listed(words.slice(1).join(" ").toLowerCase());
  if (!COMMANDS.includes(command)) throw new Error(`there is no "${command}"; it knows ${COMMANDS.join(", ")}, fonts and help`);
  if (!path) throw new Error(`${command} needs the font's file: fontbend ${command} harbor.json`);
  // What the commands write stands beside the file, under its name.
  if (/[.](ttf|otf|fontbend|png)$/i.test(path)) throw new Error(`${path}: the font's file is text and ends in .json; the font, the project and the pictures are made from it`);

  if (["show", "new", "look", "check", "make"].includes(command) && rest.length) throw new Error(`${command} takes one file; what is ${rest.join(" ")} for? fontbend help ${command}`);
  if (command === "look" && options.before !== undefined && !options.letters) throw new Error("--before shows an earlier letter behind the new one: say which with --letters");

  if (command === "change" && rest.length > 1) throw new Error("change takes one JSON; put everything that changes into it");
  if (command === "take" && rest.length > 1) throw new Error("take brings in one project at a time");

  if (command === "show") {
    const say = new TextDecoder().decode(await around.read(path)).trimEnd();
    return { say, data: JSON.parse(say) };
  }
  if (command === "new") {
    if (await around.exists(path)) throw new Error(`${path} is there already`);
    const like = (options.like ?? "plain") as KitId, name = titled(stemOf(path));
    if (options.font !== undefined && options.like !== undefined) throw new Error("start from an alphabet (--like) or from an open font (--font), not from both");
    if (options.font === undefined && !KIT_IDS.includes(like)) throw new Error(`--like takes ${KIT_IDS.join(", ")}`);
    const source: Source = options.font === undefined ? { name, alphabet: KITS[like], letters: {} } : { name, font: options.font, letters: {} };
    if (source.font !== undefined && !(await fonts()).some((f) => f.id === source.font)) throw new Error(`there is no "${source.font}"; fontbend fonts lists them`);
    await around.write(path, writeSource(source));
    return { say: `${path} written. Next: look ${path}`, data: { file: path } };
  }

  if (command === "change") {
    if (!rest[0]) throw new Error(`what changes? fontbend change ${path} '{"alphabet": {"stem": 120}}'`);
    const text = new TextDecoder().decode(await around.read(path)), offered = versionsIn(rest[0]), { source: asked, touched } = changed(text, offered?.sets[0] ?? rest[0]), { was, whole } = locksIn(text);
    if (offered && !around.offer) throw new Error(`${offered.letter}: several drawings are for them to pick from, while their page is connected; give one`);
    if (JSON.stringify(asked.locked ?? []) !== JSON.stringify(was.locked ?? [])) throw new Error("locked: only the person locks and unlocks letters, on the page");
    const { source: held, kept: drawn } = keepLocked(was, asked), drew = Object.keys((JSON.parse(rest[0]) as Partial<Source>).letters ?? {}), barred = drawn.filter((c) => drew.includes(c));
    if (offered && was.locked?.includes(offered.letter)) barred.splice(0, barred.length, offered.letter);
    if (barred.length) throw new Error(`${barred.join(" ")}: locked. The person wants the drawing left as it is, and only they unlock it, on the page`);
    const open = Object.keys(held.notes ?? {}).filter((c) => drew.includes(c)), app = await engineOf(around, [was, held].every((s) => s.font === undefined && s.settings === undefined));
    const { source: next, kept: still } = whole ? await app.lockedStill(was, held) : { source: held, kept: [] };
    const kept = [...drawn, ...still];
    // What can't be made is not kept: the file stays as good as it was.
    await app.stateOf(next);
    if (offered) {
      const { letter, sets } = offered, versions = sets.map((set) => changed(text, set).source.letters[letter]!);
      for (const v of versions.slice(1)) await app.stateOf({ ...next, letters: { ...next.letters, [letter]: v } });
      around.offer!(letter, versions);
    }
    await around.write(path, writeSource(next));
    return { say: [`${touched.join(", ")} changed in ${path}`, ...(offered ? [`${offered.letter}: they pick one of ${offered.sets.length} on their page, the first until then; see which with letter before you go on with it`] : []), ...(kept.length ? [stays(kept)] : []), ...(open.length ? [`${open.join(" ")}: a note of theirs is still there; take it away once it is done`] : [])].join("\n"), data: { file: path, touched } };
  }

  if (command === "hand") {
    if (!rest.length) throw new Error(`which photos? fontbend hand ${path} page-1.jpg page-2.jpg`);
    // A new file holds the written letters alone.
    const source = (await around.exists(path)) ? await open(path) : readSource(JSON.stringify({ name: titled(stemOf(path)), alphabet: "none", letters: {} }));
    const app = await engineOf(around, source.font === undefined && source.settings === undefined), cap = await app.capOf(source), written: Record<string, Outline> = {}, notes: string[] = [];
    let pages = 0;
    for (const file of rest) {
      const bytes = await around.read(file);
      let photo: Gray;
      try { photo = photoOf(bytes, around.inflate); } catch (e) { notes.push(`${file}: ${(e as Error).message}`); continue; }
      const read = readPage(shrink(photo, Math.max(1, Math.max(photo.width, photo.height) / MAX_SIDE)), cap);
      if (!read.ok) { notes.push(`${file}: ${UNREAD[read.problem]}`); continue; }
      pages++;
      Object.assign(written, read.outlines);
      // A second or third sample may stay empty: the sheet was printed without it, or one was enough.
      const empty = read.empty.filter((k) => !variantOf(k));
      if (empty.length) notes.push(`${file}: empty: ${empty.map(charName).join(" ")}`);
      if (read.touching.length) notes.push(`${file}: may be cut off at the box: ${read.touching.map(charName).join(" ")}`);
    }
    const barred = Object.keys(written).filter((c) => source.locked?.includes(c));
    for (const c of barred) delete written[c];
    if (barred.length) notes.push(stays(barred));
    const letters = Object.keys(written);
    if (!letters.length) throw new Error(notes.join("\n"));
    const { source: held, kept: drawn } = keepLocked(source, (await app.write(source, written)).source), { source: next, kept: still } = await app.lockedStill(source, held), kept = [...drawn, ...still];
    if (kept.length) notes.push(stays(kept));
    await around.write(path, writeSource(next));
    return { say: [`${letters.length} letter${letters.length > 1 ? "s" : ""} from ${pages} page${pages > 1 ? "s" : ""} ${letters.length > 1 ? "are" : "is"} in ${path}`, ...notes].join("\n"), data: { file: path, letters, notes } };
  }

  const source = await open(path), app = await engineOf(around, command !== "take" && source.font === undefined && source.settings === undefined);
  if (command === "letter") {
    if (!rest.join("")) throw new Error(`which letter? fontbend letter ${path} R`);
    const asked = [...rest.join("")], found = await Promise.all(asked.map((c) => app.letter(source, c))), lost = asked.filter((_, i) => !found[i]);
    if (lost.length === asked.length) throw new Error(`the font has no ${lost.join(" ")}`);
    const letters = Object.fromEntries(asked.flatMap((c, i) => (found[i] ? [[c, found[i]]] : [])));
    // Whoever draws a few letters of an open font has to match the others.
    const like = source.font === undefined ? "" : measures((await app.make(await app.stateOf(source))).bytes);
    return { say: lettersIn(writeSource({ name: "", letters })) + (lost.length ? `\nthe font has no ${lost.join(" ")}` : "") + (like && `\n\nThe font's own: ${like}`), data: letters };
  }
  if (command === "take") {
    if (!rest[0]) throw new Error(`which project of theirs? fontbend take ${path} theirs.fontbend`);
    const { source: next, changes } = await app.take(source, new TextDecoder().decode(await around.read(rest[0])));
    if (changes.length) await around.write(path, writeSource(next));
    return { say: changes.length ? `${changes.join("\n")}\n${path} has it all now` : "nothing changed", data: { changes } };
  }

  const state = await app.stateOf(source), { bytes, menu } = await app.make(state, source.about, command === "make" && options.weights), stem = stemOf(path);
  if (command === "look") {
    if (/^[A-Z]:[/].*[/]/i.test(options.letters ?? "")) throw new Error("Git Bash made a path of --letters: put MSYS_NO_PATHCONV=1 before the command");
    const letters = [...(options.letters ?? "")], has = charsOf(bytes), lost = letters.filter((c) => !has.has(c.codePointAt(0)!)), out = pictureOf(path, options);
    lost.push(...new Set([...(options.text ?? []).join("")].filter((c) => c.trim() && !has.has(c.codePointAt(0)!))));
    if (lost.length) throw new Error(`the font has no ${lost.join(" ")}`);
    if (!/[.]png$/i.test(out)) throw new Error(`-o ${out}: the picture's name ends in .png`);
    // A letter drawn at another Weight than the font has now stands in the font as it follows, and so in the picture.
    const weight = state.settings.axes.wght ?? state.font.axes.find((a) => a.tag === "wght")?.default, homes = homesOf(state), moved = Object.keys(homes).filter((c) => homes[c] !== null && homes[c] !== weight);
    const earlier = options.before === undefined ? undefined : await open(options.before);
    const { pixels } = look(await around.shaper(), bytes, {
      letters, shapes: (c) => (moved.includes(c) ? made(bytes, c) : drawnLetter(source, c)?.shapes ?? worn(source, bytes, c)), only: options.only === true, text: options.text ?? [source.name],
      ...(earlier && { before: (await app.make(await app.stateOf(earlier))).bytes }),
    });
    await around.write(out, pixels.png(around.deflate));
    return { say: `${out}, ${pixels.width} x ${pixels.height}${moved.length ? `\n${moved.join(" ")}: drawn at another Weight, shown as made at ${weight}; the font does this, so leave the drawing as it is` : ""}`, data: { file: out, width: pixels.width, height: pixels.height } };
  }
  if (command === "check") {
    const tight: Record<string, Parameters<Less>[0][]> = {}, shapes = Object.fromEntries(Object.keys(source.letters).map((c) => [c, drawnLetter(source, c, (corner) => { if (corner.got < corner.asked * 0.9) (tight[c] ??= []).push(corner); })!.shapes]));
    const has = charsOf(bytes), found = check(bytes, await around.shaper(), shapes, tight, [...`ßẞæÆœŒþÞðŋŊ${source.alphabet ? "" : "łŁđĐøØħĦŧŦ"}@#%&€£$¥+*?!/`].filter((c) => has.has(c.codePointAt(0)!)));
    // Characters a setting leaves out are not lacking in the font.
    const sub = new URLSearchParams(source.settings).get("sub"), left = sub && sub !== "all" ? `; "sub=${sub}" in its settings leaves some out, "sub=all" keeps every one` : "";
    return { say: found.length ? found.map((f) => `${f.kind} ${f.of}: ${f.say}${f.kind === "missing" ? left : ""}`).join("\n") : "nothing stands out", data: found };
  }
  const files = [`${stem}.ttf`, `${stem}.fontbend`] as const;
  // A project someone saved over ours holds their work until it is taken back: it is kept under another name.
  let kept: string | null = null;
  if (await around.exists(files[1])) {
    const old = new TextDecoder().decode(await around.read(files[1]));
    if (savedByHand(old)) {
      for (let i = 1; !kept || await around.exists(kept); i++) kept = `${stem}-theirs${i > 1 ? `-${i}` : ""}.fontbend`;
      await around.write(kept, old);
    }
  }
  // The text of its rights goes wherever the font goes: the license its maker chose, the one an open font came with, or that they are its maker's.
  const text = source.about?.license ? licenseText(source.about, creditsOf(state.font)) : isOfl(state.font) ? openLicense([state.font.copyright, ...creditsOf(state.font)]) : null;
  const own = !text && saleOf(state.font).may ? ownTerms(state.name ?? stem, infoOf(source.about ?? {})) : null, terms = text ? `${stem}-OFL.txt` : own && `${stem}-License.txt`;
  const project = await app.projectOf(state);
  const other = text ? `${stem}-License.txt` : `${stem}-OFL.txt`;
  const superseded: string[] = [];
  if (terms && await checkTerms(around, terms, !text, (text ?? own)!)) superseded.push(terms);
  if (terms && await checkTerms(around, other, !!text)) superseded.push(other);
  const previous: string[] = [];
  try {
    for (const path of superseded) previous.push(await archiveTerms(around, path));
    await around.write(files[0], bytes);
  } catch (error) {
    for (const [i, backup] of previous.entries()) await around.archive(backup, superseded[i]!);
    throw error;
  }
  if (terms) await around.write(terms, (text ?? own)!);
  await around.write(files[1], project);
  // The plain letters and signs say it for the rest.
  const plain = Object.fromEntries(Object.entries(state.settings.drawings).filter(([c]) => /^[A-Za-z0-9.,:;!?&@#$%-]$/.test(c)));
  const short = options.weights && source.alphabet ? stopShort(source.alphabet, plain) : { light: [], heavy: [] };
  const stops = [...(short.light.length ? [`${short.light.join(" ")}: stopped before Thin`] : []), ...(short.heavy.length ? [`${short.heavy.join(" ")}: stopped before Black`] : [])].map((l) => `${l}, where strokes would part or run together; wider gaps and thicker joins let them go on`);
  const say = [`${files[0]}, ${Math.round(bytes.length / 1024)} KB${menu === state.name ? "" : `, listed in programs as "${menu}"`}`, `${files[1]}, which a person opens on fontbend.com to change it`, ...(terms ? [text ? `${terms}, the license; it goes wherever the font goes` : `${terms}, which says that the font's rights are its maker's`] : []), ...stops, ...previous.map((path) => `Previous license saved as ${path}`), ...(kept ? [`${kept}, the project that was there: someone had saved it on fontbend.com; fontbend take ${path} ${kept} brings in what they changed`] : [])];
  return { say: say.join("\n"), data: { files: [...files, ...(terms ? [terms] : [])], bytes: bytes.length, name: menu, ...(kept && { kept }), ...(previous.length && { previous }) } };
}

/** What the help says of one command; the letters' own lines come with the two that take them. */
function linesOf(command = ""): string {
  const lines = USAGE.split("\n"), from = lines.findIndex((l) => l.startsWith(`  ${command} `));
  if (!command || from < 0) return "";
  let to = from + 1;
  while (/^ {5}/.test(lines[to] ?? "")) to++;
  const own = lines.slice(from, to).map((l) => l.slice(2)).join("\n");
  return command === "change" || command === "letter" ? `${own}\n\n${FORMAT}` : own;
}

const COMMANDS = ["new", "show", "letter", "change", "look", "check", "make", "take", "hand"];
const UNREAD = { notFound: "no sheet found; all four corner squares must show", unknownPage: "not a page of the sheet", tooDark: "too dark to read" } as const;

type Options = { readonly like?: string; readonly font?: string; readonly letters?: string; readonly text?: readonly string[]; readonly before?: string; readonly o?: string; readonly only?: boolean; readonly weights?: boolean };
const ONE = ["like", "font", "letters", "before", "o"];

/** The words of a command and its options, whichever come first. */
export function parted(args: readonly string[]): { readonly words: string[]; readonly options: Options } {
  const words: string[] = [], text: string[] = [], one: Record<string, string> = {};
  let only = false, weights = false;
  // Every sign is a letter to ask for, - too.
  if (args[0] === "letter") return { words: args.filter((a) => a !== "--json"), options: {} };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!, [, name, given] = /^--?([a-z]+)(?:=(.*))?$/s.exec(a) ?? [];
    if (!name) { words.push(a); continue; }
    if (name === "json") continue;
    if (name === "only") { only = given !== "false"; continue; }
    if (name === "weights") { weights = given !== "false"; continue; }
    if (name === "help" || name === "h") return { words: ["help"], options: {} };
    if (name !== "text" && !ONE.includes(name)) throw new Error(`there is no ${a}; fontbend help shows what there is`);
    const value = given ?? args[++i];
    if (value === undefined) throw new Error(`${a} needs something after it`);
    if (name === "text") text.push(value); else one[name] = value;
  }
  return { words, options: { ...one, ...(text.length && { text }), ...(only && { only }), ...(weights && { weights }) } };
}

/** The shapes of a letter as the made font has it. */
const made = (font: Uint8Array, c: string): readonly Shape[] | null => { const letter = lettersOf(font)(c, {}); return letter && shapesFrom(letter).shapes; };

/** The shapes of a letter with an accent that was made from a drawn one. */
function worn(source: Source, font: Uint8Array, c: string): readonly Shape[] | null {
  const plain = [...c.normalize("NFD")][0]!;
  return plain !== c && drawnLetter(source, plain) ? made(font, c) : null;
}

/** The path without its extension, and the name a file gives the font it starts. */
const stemOf = (path: string) => path.replace(/[.][a-z]+$/i, "");
const titled = (stem: string) => stem.split(/[/\\]/).pop()!.split(/[-_ ]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ") || "My font";
/** The lines between `"letters": {` and its end, as they stand in the file. */
const lettersIn = (text: string) => text.slice(text.indexOf('"letters": {\n') + 13, text.lastIndexOf("\n  }"));

/** Fonts by how they look, under the words someone may ask with. */
export const LOOKS: Readonly<Record<string, string>> = {
  "rounded soft friendly bubbly chunky": "nunito softloaf plump-cushion baloo-2 dynapuff gluten sour-gummy grandstander",
  "narrow condensed tall": "hatpin-tall big-shoulders oswald antonio league-gothic archivo-narrow sofia-sans-extra-condensed teko smooch-sans",
  "wide extended": "wide-berth flatbed-wide unbounded syne",
  "pixel": "pixelify-sans tiny5 handjet bitcount doto",
  "script cursive": "caveat ballet playwrite-us-trad briem-hand",
  "code typewriter": "jetbrains-mono evenly-mono fira-code martian-mono sono",
};

async function listed(word: string): Promise<Answer> {
  const tests = word.replace(/sans[ -]serif/g, "sans").split(/\s+/).map((part) => {
    const like = new Set(part.length > 2 ? Object.keys(LOOKS).filter((words) => words.split(" ").some((w) => w.startsWith(part))).flatMap((k) => LOOKS[k]!.split(" ")) : []);
    return (f: CatalogFont) => like.has(f.id) || `${f.id} ${f.family} ${f.category ?? ""}`.toLowerCase().includes(part);
  });
  const found = (await fonts()).filter((f) => tests.every((fits) => fits(f)));
  const row = (f: CatalogFont) => ({ id: f.id, family: f.family, category: f.category, axes: Object.fromEntries(f.axes.filter((a) => !a.synthetic).map((a) => [a.tag, [a.min, a.max]])) });
  const say = found.slice(0, LISTED).map((f) => { const r = row(f); return `${r.id}  ${r.category}  ${Object.entries(r.axes).map(([t, [a, b]]) => `${t} ${a}-${b}`).join(", ")}`; });
  if (found.length > LISTED) say.push(`and ${found.length - LISTED} more; add a word to narrow it down, such as serif`);
  return { say: say.join("\n") || `no font has "${word}" in its name or kind; other words it knows: ${Object.keys(LOOKS).map((k) => k.split(" ")[0]).join(", ")}`, data: found.map(row) };
}

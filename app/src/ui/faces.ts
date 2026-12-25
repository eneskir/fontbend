import type { CatalogFont, FontFile } from "../core/catalog";
import { codePoints } from "../core/cmap";
import { BLANK_SHA256 } from "../core/blank";
import { mixLetters } from "../core/mix";
import { tweakLetters } from "../core/tweak";
import { drawnFont, withSpaces, withXHeight } from "../core/draw";
import { followWeight } from "../core/drawnWeight";
import { wholeAlphabet } from "../core/kitExtras";
import { canEven, followedIn, kitPairs, withKitPairs } from "../core/evenPairs";
import { hasPairs, kernLetters } from "../core/kern";
import { codingFont } from "../core/coding";
import { otherPairs, withWeights } from "../core/kitWeights";
import type { WidthReply, WidthRequest } from "./width.worker";
import { fillFont } from "../core/fill";
import { followAccents, takenChars } from "../core/accents";
import { creditsOf, mixedAt } from "../core/mixing";
import { italicFont } from "../core/italic";
import { scriptsText, type Script, type Scripts } from "../core/scripts";
import type { ScriptReply, ScriptRequest } from "./scripts.worker";
import { addCopyright } from "../core/names";
import { readTables, view } from "../core/sfnt";
import { readAll } from "../core/stream";
import type { EvenReply, EvenRequest } from "./even.worker";
import type { LivingReply, LivingRequest } from "./living.worker";
import { jobWorker, once } from "./jobs";

const url = (path: string) => new URL(path, document.baseURI).href;

/** A small file the app serves, as bytes; a font's own file comes through fontBytes. */
export const fetchBytes = (path: string) =>
  fetch(url(path)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status} ${path}`)))).then((b) => new Uint8Array(b));

type Heard = (got: number, size: number) => void;

/** Font files on their way, by path, with who wants to hear how many of their bytes have come. */
const arriving = new Map<string, Set<Heard>>();

/**
 * A font file as bytes, read as it arrives so the preview can say how much has come. `size`: the file's own size,
 * which the catalog has for a font's file; without it the server's length, unless the server compressed the file.
 */
const readFile = async (path: string, size: number | null) => {
  const heard = new Set<Heard>();
  arriving.set(path, heard);
  try {
    const r = await fetch(url(path));
    if (!r.ok) throw new Error(`${r.status} ${path}`);
    const whole = size ?? (r.headers.has("Content-Encoding") ? null : Number(r.headers.get("Content-Length")) || null);
    return r.body ? await readAll(r.body, whole, (share) => {
      if (whole) heard.forEach((h) => h(share * whole, whole));
    }) : new Uint8Array(await r.arrayBuffer());
  } finally {
    arriving.delete(path);
  }
};

const fontFiles = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

/**
 * A font's file, asked for once however many parts of the app want it. Each caller gets bytes of
 * its own, as bytes handed to a worker are taken from everyone else.
 */
export const fontBytes = (file: FontFile): Promise<Uint8Array<ArrayBuffer>> => once(fontFiles, file.path, () => (file.path.startsWith("mix:") ? mixedBytes(file.path) : readFile(file.path, file.bytes))).then((b) => b.slice());

let catalogFonts: () => readonly CatalogFont[] = () => [];
/** The catalog and library fonts letters may come from (core/mixing). */
export const setDonors = (fonts: () => readonly CatalogFont[]) => { catalogFonts = fonts; };

const evenJob = jobWorker<EvenReply, Uint8Array>(
  () => new Worker(new URL("./even.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("font" in r ? r.font : new Error(r.error)),
  () => new Error("the pair spacing worker stopped"),
);
let lastEven: { readonly of: readonly unknown[]; readonly font: Promise<Uint8Array> } | null = null;
/** `drawn` with its pairs evened out; the last one is kept, so the user's own pairs move without the wait. */
function evened({ base, mix, tweaks, drawings, homes }: NonNullable<CatalogFont["mixed"]>, drawn: Uint8Array, own: readonly string[] | null): Promise<Uint8Array> {
  const of = [base, mix, tweaks, drawings, homes];
  if (!lastEven || lastEven.of.some((o, i) => o !== of[i])) {
    const made = { of, font: evenJob({ font: drawn, own } satisfies Omit<EvenRequest, "id">) };
    made.font.catch(() => { if (lastEven === made) lastEven = null; });
    lastEven = made;
  }
  return lastEven.font;
}

const livingJob = jobWorker<LivingReply, Uint8Array>(
  () => new Worker(new URL("./living.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("font" in r ? r.font : new Error(r.error)),
  () => new Error("the changing letters worker stopped"),
);
/** The file of a catalog font letters come from. */
const donorBytes = (id: string): Promise<Uint8Array> => {
  const donor = catalogFonts().find((f) => f.id === id);
  return donor ? fontBytes(donor.files.upright) : Promise.reject(new Error(`no font ${id} to take letters from`));
};

let lastFilled: { readonly path: string; readonly font: Promise<Uint8Array> } | null = null;
/** A font's file with the letters it lacks built in (core/fill); the last one is kept. */
function filled({ files: { upright } }: CatalogFont): Promise<Uint8Array> {
  if (lastFilled?.path !== upright.path) {
    const made = { path: upright.path, font: fontBytes(upright).then(fillFont) };
    made.font.catch(() => { if (lastFilled === made) lastFilled = null; });
    lastFilled = made;
  }
  return lastFilled.font;
}

const scriptJob = jobWorker<ScriptReply, Uint8Array>(
  () => new Worker(new URL("./scripts.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("font" in r ? r.font : new Error(r.error)),
  () => new Error("the alphabet worker stopped"),
);
let lastScripted: { readonly key: string; readonly font: Promise<Uint8Array> } | null = null;
/** A font's file with the alphabets it lacks added (core/scripts), an italic's from italics; the last one is kept. */
function scripted(base: CatalogFont, fill: boolean, scripts: Scripts): Promise<Uint8Array> {
  const from = (id: string) => { const donor = catalogFonts().find((f) => f.id === id); return donor && base.italicOf ? fontBytes((italicFont(donor) ?? donor).files.upright) : donorBytes(id); };
  const key = `${base.files.upright.path} ${fill} ${scriptsText(scripts)}`;
  if (lastScripted?.key !== key) {
    const adds = Promise.all((Object.entries(scripts) as [Script, string][]).map(async ([script, id]) => ({ script, donor: await from(id) })));
    const made = { key, font: Promise.all([fill ? filled(base) : fontBytes(base.files.upright), adds]).then(([font, all]) => scriptJob({ font, adds: all } satisfies Omit<ScriptRequest, "id">)) };
    made.font.catch(() => { if (lastScripted === made) lastScripted = null; });
    lastScripted = made;
  }
  return lastScripted.font;
}

const widthJob = jobWorker<WidthReply, Uint8Array>(
  () => new Worker(new URL("./width.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("font" in r ? r.font : new Error(r.error)),
  () => new Error("the one-width worker stopped"),
);
let lastWidth: { readonly from: Uint8Array; readonly what: WidthRequest["what"]; readonly font: Promise<Uint8Array> } | null = null;
/** A font's file with every letter in a cell of one width (core/oneWidth), or its figures (core/figures); the last one is kept, as pair spacing and the signs of code are set over it. */
function widthOf(font: Uint8Array, what: WidthRequest["what"]): Promise<Uint8Array> {
  if (lastWidth?.what !== what || !sameBytes(lastWidth.from, font)) {
    const made = { from: font, what, font: widthJob({ font, what } satisfies Omit<WidthRequest, "id">) };
    made.font.catch(() => { if (lastWidth === made) lastWidth = null; });
    lastWidth = made;
  }
  return lastWidth.font;
}
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** A mixed font's file: its base with the letters of each donor drawn in (core/mix). */
async function mixedBytes(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const font = mixedAt(path);
  if (!font?.mixed) throw new Error(`no mixed font at ${path}`);
  const { base, mix, kit, tweaks, drawings: own, homes, kerns, pairing, living, coding, fill, figures, oneWidth, scripts, weights: every } = font.mixed, drawings = kit ? wholeAlphabet(kit, own) : own;
  const by = new Map<string, string>();
  for (const [c, from] of Object.entries(mix)) by.set(from, (by.get(from) ?? "") + c);
  const donors = await Promise.all([...by].map(async ([from, chars]) => ({ bytes: await donorBytes(from), chars })));
  // Accented letters the font draws whole follow their changed letter (core/accents).
  const changed = new Set([...Object.keys(mix), ...Object.keys(own), ...Object.keys(tweaks)]);
  const plain = addCopyright(scripts && scriptsText(scripts) ? await scripted(base, !!fill, scripts) : fill ? await filled(base) : await fontBytes(base.files.upright), creditsOf(font));
  const mixed = mixLetters(kit ? withXHeight(plain, kit.small) : plain, donors), { font: placed, gids } = drawnFont(mixed, drawings);
  const letters = homes && !kit ? followWeight(placed, plain, homes, gids) : placed;
  const drawn = followAccents(tweakLetters(kit && every ? await withWeights(letters, kit, own, gids) : letters, tweaks), changed);
  // An alphabet made from numbers brings its own pair spacing; the user's is added to it, as to any font's.
  const even = kit ? withKitPairs(withSpaces(drawn), kitPairs(kit, own, drawings), every ? await otherPairs(kit, own) : undefined) : pairing.even ? await evened(font.mixed, drawn, base.local?.sha256 === BLANK_SHA256 ? [...changed] : null) : drawn, spaced = oneWidth ? await widthOf(even, "letters") : figures ? await widthOf(even, "figures") : even;
  const paired = kernLetters(spaced, pairing.accents ? followedIn(spaced, kerns) : kerns), kerned = coding ? codingFont(paired, coding) : paired;
  if (!living) return kerned.slice();
  const donor = living.kind === "font" ? await donorBytes(living.from) : null;
  return (await livingJob({ font: kerned, living, since: view(readTables(plain).get("maxp")!).getUint16(4), donor } satisfies Omit<LivingRequest, "id">)).slice();
}

/** Tells `heard` how many bytes of the font file at `path` have come, of how many, while it is on its way; returns a way to stop. */
export const onArrival = (path: string, heard: Heard) => {
  const listeners = arriving.get(path);
  listeners?.add(heard);
  return () => void listeners?.delete(heard);
};

/** The font arrived but could not be stretched; unlike a failed download, trying again won't help. */
export class StretchError extends Error {}

const faces = new Map<string, Promise<void>>();

/**
 * Loads a font once under a family name of its own; a failed load can be tried again. `made`: Fontbend made the
 * bytes, and the browser would turn them down again, so the failure is a StretchError.
 */
const load = (family: string, source: () => Promise<string | BufferSource>, made: boolean, descriptors?: FontFaceDescriptors) =>
  once(faces, family, () => source().then((s) => new FontFace(family, s, descriptors).load().catch((e: unknown) => {
    throw made ? new StretchError(String(e)) : e;
  })).then((f) => { if (faces.has(family)) document.fonts.add(f); }));

/** The load of a family already under way or done, to wait on without starting one; null when none was asked for. */
export const startedLoad = (family: string): Promise<void> | null => faces.get(family) ?? null;

/**
 * The weights a variable font covers, so font-weight moves its wght axis instead of the browser
 * thickening the letters.
 */
const weights = (font: CatalogFont): FontFaceDescriptors => {
  const w = font.axes.find((a) => a.tag === "wght");
  return w ? { weight: `${Math.max(1, w.min)} ${Math.min(1000, w.max)}` } : {};
};

type StretchReply = { id: number; bytes: Uint8Array; dotted: Uint8Array | null } | { id: number; error: string };
type Stretched = { font: ArrayBuffer; dotted: Uint8Array | null };
const stretchWorker = () => jobWorker<StretchReply, Stretched>(
  () => new Worker(new URL("./stretch.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("bytes" in r ? { font: r.bytes.buffer as ArrayBuffer, dotted: r.dotted } : new StretchError(r.error)),
  () => new StretchError("the stretching worker stopped"),
);
// Two workers, so drawing Serifs and Softness for one font never holds up stretching the next.
const stretchJob = stretchWorker(), drawJob = stretchWorker();
const job = (font: CatalogFont, draw: boolean) => fontBytes(font.files.upright)
  .then((b) => (draw ? drawJob : stretchJob)({ bytes: b, axes: font.axes, category: font.category, draw }, [b.buffer]));

/** The font's first look, every axis and the letters of the Latin samples (scripts/build-catalog.py), while the font itself comes. */
export const firstLookFamily = (font: CatalogFont) => `fb-fl-${font.id}`;
export const loadFirstLook = (font: CatalogFont & { firstLook: { path: string } }) =>
  load(firstLookFamily(font), () => readFile(font.firstLook.path, null), false, weights(font));

/** The whole variable font as it ships, for the preview while the stretched one is made. */
export const previewFamily = (font: CatalogFont) => `fb-${font.id}`;
export const loadPreview = (font: CatalogFont) => load(previewFamily(font), () => fontBytes(font.files.upright), false, weights(font));

const stretchedBytes = new Map<string, Promise<Stretched>>(), drawnBytes = new Map<string, Promise<Stretched>>();

/** The stretched font's bytes, made once per font, for the preview. */
export const stretchedFont = (font: CatalogFont) => once(stretchedBytes, font.id, () => job(font, false)).then((s) => s.font);

/** Whether the font has dots of its own that the dot sliders move (core/dots), from the stretched font the preview makes. */
export const hasLetterDots = (font: CatalogFont) => once(stretchedBytes, font.id, () => job(font, false)).then((s) => s.dotted !== null, () => false);

/**
 * The stretched font with the letter-dot axes that the preview made or is making, with Serifs and
 * Softness drawn or not, for the download to pin instead of making it again (core/build); empty
 * when the preview never asked for it.
 */
export const dottedFonts = async (font: CatalogFont, drawn: boolean): Promise<{ plain?: Uint8Array | null; drawn?: Uint8Array | null }> => {
  const dotted = await (drawn ? drawnBytes : stretchedBytes).get(font.id)?.then((s) => s.dotted, () => undefined);
  return dotted === undefined ? {} : { [drawn ? "drawn" : "plain"]: dotted };
};

/** The same font rewritten so its axes reach past their own ends, with Width and Slant added where it lacks them (core/previewFont). */
export const stretchedFamily = (font: CatalogFont) => `fb-x-${font.id}`;
export const loadStretched = (font: CatalogFont) => load(stretchedFamily(font), () => stretchedFont(font), true, weights(font));

/** The stretched font with Serifs and Softness drawn too, made once one of them moves. */
export const drawnFamily = (font: CatalogFont) => `fb-xd-${font.id}`;
export const loadDrawn = (font: CatalogFont) => load(drawnFamily(font), () => once(drawnBytes, font.id, () => job(font, true)).then((s) => s.font), true, weights(font));

/**
 * The families a small sample of the font asks for, best first; the browser draws with the first
 * that has arrived, so Serifs and Softness show once the preview has drawn them.
 */
export const sampleFamilies = (font: CatalogFont) => `"${drawnFamily(font)}", "${stretchedFamily(font)}", "${previewFamily(font)}", sans-serif`;

/** The stretched font's bytes, with Serifs and Softness drawn when they have `moved`, for the Draw view to read letters from. */
export const fontForLetters = async (font: CatalogFont, moved: boolean): Promise<Uint8Array> =>
  new Uint8Array(moved ? (await once(drawnBytes, font.id, () => job(font, true))).font : await stretchedFont(font));

const charSets = new Map<string, Promise<Set<number>>>(), uneven = new Map<string, Promise<boolean>>();

/** Frees the bytes of a font made on the way to a later one; a font already on show keeps its face. */
export const forgetFont = (font: CatalogFont) => {
  fontFiles.delete(font.files.upright.path);
  for (const kept of [stretchedBytes, drawnBytes, charSets, uneven]) kept.delete(font.id);
};

/** Lets a font made on the way to a later one go, its faces too; one asked for again is made again. */
export const releaseFont = (font: CatalogFont) => {
  forgetFont(font);
  for (const family of [previewFamily(font), stretchedFamily(font), drawnFamily(font)]) {
    faces.delete(family);
    for (const face of [...document.fonts]) if (face.family.replace(/["']/g, "") === family) document.fonts.delete(face);
  }
};

/** The characters the font draws, from its cmap. */
export const fontChars = (font: CatalogFont) =>
  once(charSets, font.id, () => fontBytes(font.files.upright).then((b) => {
    const tables = readTables(b), cmap = tables.get("cmap");
    if (!cmap) throw new Error(`no cmap in ${font.id}`);
    glyphCounts.set(font.id, view(tables.get("maxp")!).getUint16(4));
    return codePoints(cmap);
  }));

/** How many glyphs the font has, those Fontbend added too once fontChars has read it; until then its own file's. */
const glyphCounts = new Map<string, number>();
export const glyphCount = (font: CatalogFont): number => glyphCounts.get(font.id) ?? font.glyphs;

/** Whether the font has pair spacing. */
export const fontPaired = (font: CatalogFont) => fontBytes(font.files.upright).then(hasPairs);

/** Whether the font's pairs can be evened out (core/evenPairs). */
export const fontUneven = (font: CatalogFont) => once(uneven, font.id, () => fontBytes(font.files.upright).then(canEven));

/** Which characters of the font come from another one, by the donor's id (core/accents). */
export const fontTaken = (font: CatalogFont): Promise<ReadonlyMap<number, string>> =>
  font.mixed && Object.keys(font.mixed.mix).length
    ? fontBytes(font.files.upright).then((b) => takenChars(b, font.mixed!.mix, new Set(Object.keys(font.mixed!.drawings))))
    : Promise.resolve(new Map());

/** A few kilobytes that draw only the letters of its cell in the font list; for a font that has such a file. */
export const nameFamily = (font: CatalogFont) => `fb-name-${font.id}`;
export const loadName = (font: CatalogFont & { nameFile: string }) => load(nameFamily(font), async () => `url("${url(font.nameFile)}")`, false);

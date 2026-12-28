import type { CatalogFont, FontFile } from "../core/catalog";
import { assemble, donorFile, type OneWidth, type Steps } from "../core/assemble";
import { codePoints } from "../core/cmap";
import { canEven } from "../core/evenPairs";
import { hasPairs } from "../core/kern";
import type { WidthReply, WidthRequest } from "./width.worker";
import { fillFont } from "../core/fill";
import { takenChars } from "../core/accents";
import { drawnNow, type EditorState } from "../core/editor";
import { mixedAt } from "../core/mixing";
import { scriptsText, type Script, type Scripts } from "../core/scripts";
import type { ScriptReply, ScriptRequest } from "./scripts.worker";
import { seedVariable } from "../core/seed";
import { readTables, view } from "../core/sfnt";
import { inColumns } from "../core/spacing";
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
/** The first looks asked for, by the path of the font they stand for. */
const looks = new Map<string, Promise<void>>();

/** `after`: waits for the font's first look, which comes alone so it does not share a slow line with the font. */
const readFile = async (path: string, size: number | null, after = false) => {
  const heard = new Set<Heard>();
  arriving.set(path, heard);
  try {
    if (after) {
      // Parts of the page ask for the font before the preview, in the same turn, asks for its first look.
      await new Promise((r) => setTimeout(r));
      await looks.get(path)?.catch(() => { /* the font itself still comes */ });
    }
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
 * its own, as bytes handed to a worker are taken from everyone else. A font of one drawing gets its empty
 * variation tables here, as an opened one does (core/open).
 */
export const fontBytes = (file: FontFile): Promise<Uint8Array<ArrayBuffer>> => once(fontFiles, file.path, () => (file.path.startsWith("mix:") ? mixedBytes(file.path) : readFile(file.path, file.bytes, true).then(seedVariable))).then((b) => b.slice());

let catalogFonts: () => readonly CatalogFont[] = () => [];
/** The catalog and library fonts letters may come from (core/mixing). */
export const setDonors = (fonts: () => readonly CatalogFont[]) => { catalogFonts = fonts; };

const evenJob = jobWorker<EvenReply, Uint8Array>(
  () => new Worker(new URL("./even.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("font" in r ? r.font : new Error(r.error)),
  () => new Error("the pair spacing worker stopped"),
);
let lastEven: { readonly drawn: Uint8Array; readonly own: string; readonly font: Promise<Uint8Array> } | null = null;
/** `drawn` with its pairs evened out; the last one is kept, so the user's own pairs move without the wait. */
function evened(drawn: Uint8Array, own: readonly string[] | null): Promise<Uint8Array> {
  const mine = own?.join() ?? "";
  if (lastEven?.own !== mine || !sameBytes(lastEven.drawn, drawn)) {
    const made = { drawn, own: mine, font: evenJob({ font: drawn, own } satisfies Omit<EvenRequest, "id">) };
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
const donorBytes = async (id: string, italic = false): Promise<Uint8Array> => fontBytes(donorFile(catalogFonts(), id, italic));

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
  const key = `${base.files.upright.path} ${fill} ${scriptsText(scripts)}`;
  if (lastScripted?.key !== key) {
    const adds = Promise.all((Object.entries(scripts) as [Script, string][]).map(async ([script, id]) => ({ script, donor: await donorBytes(id, !!base.italicOf) })));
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
let lastWidth: { readonly from: Uint8Array; readonly what: OneWidth; readonly font: Promise<Uint8Array> } | null = null;
/** A font's file with every letter in a cell of one width (core/oneWidth), or its figures (core/figures); the last one is kept, as pair spacing and the signs of code are set over it. */
function widthOf(font: Uint8Array, what: OneWidth): Promise<Uint8Array> {
  if (lastWidth?.what !== what || !sameBytes(lastWidth.from, font)) {
    const made = { from: font, what, font: widthJob({ font, what } satisfies Omit<WidthRequest, "id">) };
    made.font.catch(() => { if (lastWidth === made) lastWidth = null; });
    lastWidth = made;
  }
  return lastWidth.font;
}
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The long steps of a font with letters of the user's own (core/assemble), done in workers. */
const inWorkers: Steps = {
  base: (font, fill, scripts) => (scriptsText(scripts) ? scripted(font, fill, scripts) : fill ? filled(font) : fontBytes(font.files.upright)),
  donor: (id) => donorBytes(id),
  evened,
  widthOf,
  living: (font, living, since, donor) => livingJob({ font, living, since, donor } satisfies Omit<LivingRequest, "id">),
};
async function mixedBytes(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const font = mixedAt(path);
  if (!font) throw new Error(`no mixed font at ${path}`);
  return assemble(font, inWorkers);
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
const load = (family: string, source: () => Promise<string | BufferSource>, made: boolean, descriptors?: FontFaceDescriptors) => {
  const mine: Promise<void> = once(faces, family, () => source().then((s) => new FontFace(family, s, descriptors).load().catch((e: unknown) => {
    throw made ? new StretchError(String(e)) : e;
  })).then((f) => { if (faces.get(family) === mine) document.fonts.add(f); }));
  return mine;
};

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
// Two workers, so drawing axes for one font never holds up stretching the next.
const stretchJob = stretchWorker(), drawJob = stretchWorker();
const job = (font: CatalogFont, drawn: readonly string[]) => fontBytes(font.files.upright)
  .then((b) => (drawn.length ? drawJob : stretchJob)({ bytes: b, axes: font.axes, category: font.category, drawn }, [b.buffer]));

/** The font's first look, every axis and the letters of the Latin samples (scripts/build-catalog.py), while the font itself comes. */
export const firstLookFamily = (font: CatalogFont) => `fb-fl-${font.id}`;
export const loadFirstLook = (font: CatalogFont & { firstLook: { path: string } }): Promise<void> => {
  const loaded = load(firstLookFamily(font), () => readFile(font.firstLook.path, null), false, weights(font));
  looks.set(font.files.upright.path, loaded);
  return loaded;
};

/** A library font's letters alone, out of the file that holds every font's (core/library), for its cell in the font list. */
export const lettersFamily = (font: CatalogFont) => `fb-l-${font.id}`;
const packs = new Map<string, Promise<ArrayBuffer>>();
export const loadLetters = (font: CatalogFont, path: string, from: number, to: number): Promise<void> => load(lettersFamily(font), async () => {
  if (packs.has(path)) return (await packs.get(path)!).slice(from, to);
  const r = await fetch(url(path), { headers: { Range: `bytes=${from}-${to - 1}` } });
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  if (r.status === 206) return r.arrayBuffer();
  // Kept whole on the computer, or from a server that gives no parts, it comes whole: read once for every font.
  return (await once(packs, path, () => r.arrayBuffer())).slice(from, to);
}, false, weights(font));

/** The whole variable font as it ships, for the preview while the stretched one is made. */
export const previewFamily = (font: CatalogFont) => `fb-${font.id}`;
export const loadPreview = (font: CatalogFont) => load(previewFamily(font), () => fontBytes(font.files.upright), false, weights(font));

const stretchedBytes = new Map<string, Promise<Stretched>>();
/** The fonts with axes of Fontbend's drawn, by the font's id and the axes drawn on it. */
const drawnBytes = new Map<string, Map<string, Promise<Stretched>>>();
/** The axes to ask a drawn font for: those of one made already that has them all, else `drawn` alone. */
const madeWith = (font: CatalogFont, drawn: readonly string[]): string => {
  const own = drawnBytes.get(font.id), key = drawn.join();
  return own?.has(key) ? key : [...own?.keys() ?? []].find((k) => { const has = k.split(","); return drawn.every((t) => has.includes(t)); }) ?? key;
};
const drawnFont = (font: CatalogFont, drawn: readonly string[]) => {
  const own = drawnBytes.get(font.id) ?? new Map<string, Promise<Stretched>>(), key = madeWith(font, drawn);
  drawnBytes.set(font.id, own);
  return once(own, key, () => job(font, key.split(",")));
};

/** The stretched font's bytes, made once per font, for the preview. */
export const stretchedFont = (font: CatalogFont) => once(stretchedBytes, font.id, () => job(font, [])).then((s) => s.font);

/** Whether the font has dots of its own that the dot sliders move (core/dots), from the stretched font the preview makes. */
export const hasLetterDots = (font: CatalogFont) => once(stretchedBytes, font.id, () => job(font, [])).then((s) => s.dotted !== null, () => false);

/**
 * The stretched font with the letter-dot axes that the preview made or is making, by the axes
 * `drawn` on it, for the download to pin instead of making it again (core/build); empty when the
 * preview never asked for it.
 */
export const dottedFonts = async (font: CatalogFont, drawn: readonly string[]): Promise<Record<string, Uint8Array | null>> => {
  const key = drawn.join(), dotted = await (key ? drawnBytes.get(font.id)?.get(key) : stretchedBytes.get(font.id))?.then((s) => s.dotted, () => undefined);
  return dotted === undefined ? {} : { [key]: dotted };
};

/** The same font rewritten so its axes reach past their own ends, with Width and Slant added where it lacks them (core/previewFont). */
export const stretchedFamily = (font: CatalogFont) => `fb-x-${font.id}`;
export const loadStretched = (font: CatalogFont) => load(stretchedFamily(font), () => stretchedFont(font), true, weights(font));

/** The stretched font with the axes `drawn` on it too, made once one of them moves (axis.ts drawnTags). */
const drawnName = (font: CatalogFont, key: string) => `fb-xd-${font.id}-${key.replaceAll(",", "-")}`;
export const drawnFamily = (font: CatalogFont, drawn: readonly string[]) => drawnName(font, madeWith(font, drawn));
export const loadDrawn = (font: CatalogFont, drawn: readonly string[]) => load(drawnFamily(font, drawn), () => drawnFont(font, drawn).then((s) => s.font), true, weights(font));

/**
 * The families a small sample of the state asks for, best first; the browser draws with the first
 * that has arrived, so an axis Fontbend draws shows once the preview has drawn it.
 */
export const sampleFamilies = (state: EditorState) => {
  const { font } = state, drawn = drawnNow(state);
  const made = drawn.length ? [...new Set([drawnFamily(font, drawn), ...[...drawnBytes.get(font.id)?.keys() ?? []].map((k) => drawnName(font, k))])] : [];
  return `${[...made, stretchedFamily(font), previewFamily(font)].map((f) => `"${f}"`).join(", ")}, sans-serif`;
};

/** The stretched font's bytes, with the axes `drawn` on it, for the Draw view to read letters from. */
export const fontForLetters = async (font: CatalogFont, drawn: readonly string[]): Promise<Uint8Array> =>
  new Uint8Array(drawn.length ? (await drawnFont(font, drawn)).font : await stretchedFont(font));

const charSets = new Map<string, Promise<Set<number>>>(), uneven = new Map<string, Promise<boolean>>();

/** Frees the bytes of a font made on the way to a later one; a font already on show keeps its face. */
export const forgetFont = (font: CatalogFont) => {
  fontFiles.delete(font.files.upright.path);
  for (const kept of [stretchedBytes, drawnBytes, charSets, uneven]) kept.delete(font.id);
};

/** What else holds something read from a font's bytes, by the font's id. */
const readers: { delete(id: string): unknown }[] = [];
export const letGoWithFont = <T>(kept: Map<string, T>): Map<string, T> => { readers.push(kept as { delete(id: string): unknown }); return kept; };

/** Lets a font made on the way to a later one go, its faces too; one asked for again is made again. */
export const releaseFont = (font: CatalogFont) => {
  const drawn = [...drawnBytes.get(font.id)?.keys() ?? []].map((k) => drawnName(font, k));
  forgetFont(font);
  for (const kept of readers) kept.delete(font.id);
  for (const family of [previewFamily(font), stretchedFamily(font), ...drawn]) {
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
    if (inColumns(tables)) columned.add(font.id);
    return codePoints(cmap);
  }));

/** How many glyphs the font has, those Fontbend added too once fontChars has read it; until then its own file's. */
const glyphCounts = new Map<string, number>();
export const glyphCount = (font: CatalogFont): number => glyphCounts.get(font.id) ?? font.glyphs;

/** The fonts whose letters and space are all as wide (core/spacing), told once fontChars has read them. */
const columned = new Set<string>();
export const standsInColumns = (font: CatalogFont): boolean => columned.has(font.id);

/** Whether the font has pair spacing. */
const paired = letGoWithFont(new Map<string, Promise<boolean>>());
export const fontPaired = (font: CatalogFont) => once(paired, font.id, () => fontBytes(font.files.upright).then(hasPairs));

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

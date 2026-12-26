import type { BuiltFont } from "../core/build";
import type { CatalogFont } from "../core/catalog";
import { codingChars } from "../core/coding";
import type { MadeNames } from "../core/download";
import type { Drawings } from "../core/draw";
import { scriptChars } from "../core/scripts";
import type { AxisSetting, Look } from "../core/settings";
import type { Subset } from "../core/subsets";
import type { BuildReply, BuildRequest } from "./build.worker";
import type { Woff2Reply, Woff2Request } from "./woff2.worker";
import type { Picture } from "../core/pictureSvg";
import type { SvgReply, SvgRequest } from "./svg.worker";
import type { ConvertReply, ConvertRequest, Converted } from "./convert.worker";
import type { LineFiles } from "../core/lines";
import type { CutPart, PartsReply, PartsRequest } from "./parts.worker";
import type { MadeSheet, SheetReply, SheetRequest } from "./sheet.worker";
import { dottedFonts, fontBytes } from "./faces";
import { jobWorker } from "./jobs";

export class MakeError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const builder = () => jobWorker<BuildReply, BuiltFont>(
  () => new Worker(new URL("./build.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("bytes" in r ? { bytes: r.bytes, turkishFix: r.turkishFix } : new MakeError(r.error, r.message)),
  () => new MakeError("WORKER_STOPPED", "the font builder stopped"),
);
// The preview's effects are made in a worker of their own, so a download never waits behind a drag.
const build = builder(), buildPreview = builder();

type Make = (font: CatalogFont, settings: Readonly<Record<string, AxisSetting>>, look: Look, names: MadeNames, subset: Subset, subsetText: string) => Promise<BuiltFont>;

/** Makes the font file in a worker, from the file as it ships. */
export const makeFont: Make = (...of) => make(build, ...of);
/** The same for the screen (ui/effectFace.ts). */
export const makePreview: Make = (...of) => make(buildPreview, ...of);

async function make(run: typeof build, font: CatalogFont, settings: Readonly<Record<string, AxisSetting>>, look: Look, names: MadeNames, subset: Subset, subsetText: string): Promise<BuiltFont> {
  const original = await fontBytes(font.files.upright).catch(() => {
    throw new MakeError("FONT_FAILED", `${font.family} didn't load`);
  });
  // Drawn as the download draws it: both once either moves (core/build).
  const drawn = font.axes.some((a) => a.synthetic === "drawn" && settings[a.tag] !== undefined && settings[a.tag] !== a.default);
  const dotted = await dottedFonts(font, drawn);
  return run({ original, axes: font.axes, category: font.category, dotted, settings: { ...settings }, look: { ...look, options: [...look.options] }, names, subset, subsetText, drawn: Object.keys(font.mixed?.drawings ?? {}).join("") + codingChars(font.mixed?.coding ?? null) + scriptChars(font.mixed?.scripts ?? {}) } satisfies Omit<BuildRequest, "id">);
}

const convert = jobWorker<ConvertReply, Converted>(
  () => new Worker(new URL("./convert.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("error" in r ? new MakeError("CONVERT_FAILED", r.error) : { ...(r.otf ? { otf: r.otf } : {}), ...(r.ufo ? { ufo: r.ufo } : {}), ...(r.line ? { line: r.line } : {}) }),
  () => new MakeError("WORKER_STOPPED", "the maker of the other formats stopped"),
);

/** A made TTF with no sliders as an OTF, a UFO's files, or both, each named after `stem`. */
export const convertFont = (ttf: Uint8Array, stem: string, otf: boolean, ufo: boolean, hand: Drawings = {}): Promise<Converted> =>
  convert({ ttf, stem, otf, ufo, hand } satisfies Omit<ConvertRequest, "id">);
/** A made TTF with no sliders as a font of single lines, and `word` drawn with it. */
export const lineFiles = async (ttf: Uint8Array, stem: string, word: string): Promise<LineFiles> =>
  (await convert({ ttf, stem, otf: false, ufo: false, line: word } satisfies Omit<ConvertRequest, "id">)).line!;

const parts = jobWorker<PartsReply, CutPart[]>(
  () => new Worker(new URL("./parts.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("error" in r ? new MakeError(r.error, r.message) : r.parts),
  () => new MakeError("WORKER_STOPPED", "the font cutter stopped"),
);

/** A made TTF cut into the parts a web page loads one by one. */
export const cutFont = (ttf: Uint8Array): Promise<CutPart[]> => parts({ ttf } satisfies Omit<PartsRequest, "id">);

const svg = jobWorker<SvgReply, string | null>(
  () => new Worker(new URL("./svg.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("error" in r ? new MakeError(r.error, r.message) : r.svg),
  () => new MakeError("WORKER_STOPPED", "the SVG maker stopped"),
);

/** The picture as an SVG file's text; null when the font lacks a letter of it. */
export const makeSvg = (picture: Picture): Promise<string | null> => svg({ picture } satisfies Omit<SvgRequest, "id">);

const sheets = jobWorker<SheetReply, MadeSheet>(
  () => new Worker(new URL("./sheet.worker.ts", import.meta.url), { type: "module" }),
  (r) => ("error" in r ? new MakeError(r.error, r.message) : r.sheet),
  () => new MakeError("WORKER_STOPPED", "the PDF maker stopped"),
);

/** The pages that show a font, as a PDF and for the screen (core/sheet). */
export const makeSheet = (request: Omit<SheetRequest, "id">): Promise<MadeSheet> => sheets(request);

let woff2: { worker: Worker; id: number; no: (e: MakeError) => void } | null = null;
let nextWoff2 = 0;

/** The WOFF2 file of a made TTF. A new call stops the one still running, whose result is stale. */
export function makeWoff2(ttf: Uint8Array): Promise<Uint8Array> {
  stopWoff2();
  const worker = new Worker(new URL("./woff2.worker.ts", import.meta.url), { type: "module" });
  const id = nextWoff2++;
  return new Promise<Uint8Array>((ok, no) => {
    woff2 = { worker, id, no };
    const done = () => { worker.terminate(); if (woff2?.id === id) woff2 = null; };
    worker.onmessage = (e: MessageEvent<Woff2Reply>) => {
      done();
      if ("bytes" in e.data) ok(e.data.bytes);
      else no(new MakeError("WOFF2_FAILED", e.data.error));
    };
    worker.onerror = (e) => { done(); no(new MakeError("WOFF2_FAILED", e.message || "the WOFF2 maker stopped")); };
    worker.postMessage({ id, bytes: ttf } satisfies Woff2Request);
  });
}

export function stopWoff2(): void {
  if (!woff2) return;
  woff2.worker.terminate();
  woff2.no(new MakeError("CANCELLED", "replaced by a newer file"));
  woff2 = null;
}

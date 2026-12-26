/**
 * Font files the user opened on this page (core/open). Their bytes stay in this tab, served to the
 * page's own font loader and workers by a blob: URL, and are kept in this browser for the fonts made from them (ui/keptFiles);
 * nothing is sent.
 */
import type { Catalog, CatalogFont } from "../core/catalog";
import { BLANK_SHA256 } from "../core/blank";
import { decodeSettings } from "../core/settings";
import { t } from "../i18n";
import { keepFile, keptFile } from "./keptFiles";
import { OPEN_MAX, openedFont, readFontFile, type OpenedFile, type OpenProblem } from "../core/open";
import { libraryFonts } from "./library";
import type { Woff2Reply, Woff2Request } from "./woff2.worker";

const fonts: CatalogFont[] = [];
const listeners: ((font: CatalogFont) => void)[] = [];

/** The catalog's fonts, the library's once they are here, then the files opened on this page. */
export const allFonts = (catalog: Catalog): readonly CatalogFont[] => [...catalog.fonts, ...libraryFonts(), ...fonts];
export const openedFonts = (): readonly CatalogFont[] => fonts;
/** Called with each newly opened font. */
export const onOpened = (listener: (font: CatalogFont) => void) => void listeners.push(listener);

export type ReadFile =
  | { readonly ok: true; readonly file: OpenedFile; readonly sha256: string; readonly fileName: string; /** The file as it came. */ readonly input: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly problem: OpenProblem; readonly fileName: string };

/** WOFF2 files unpacked to TTF in a worker of their own, which loads only for such files. */
export const unpackWoff2s = (files: readonly Uint8Array[]) => new Promise<Uint8Array[]>((ok, no) => {
  const out: Uint8Array[] = [];
  let left = files.length;
  const worker = new Worker(new URL("./unwoff2.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<Woff2Reply>) => {
    if ("bytes" in e.data) {
      out[e.data.id] = e.data.bytes;
      if (--left) return;
      ok(out);
    } else no(new Error(e.data.error));
    worker.terminate();
  };
  worker.onerror = (e) => { worker.terminate(); no(new Error(e.message || "the WOFF2 reader stopped")); };
  files.forEach((bytes, id) => worker.postMessage({ id, bytes } satisfies Woff2Request));
});
export const unpackWoff2 = async (bytes: Uint8Array): Promise<Uint8Array> => (await unpackWoff2s([bytes]))[0]!;

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

/** Reads and checks a file the user chose or dropped; a file over the limit is turned down unread. */
export async function readFile(file: File): Promise<ReadFile> {
  const fileName = file.name;
  if (file.size > OPEN_MAX) return { ok: false, problem: { kind: "too-big", bytes: file.size }, fileName };
  let input: Uint8Array<ArrayBuffer>;
  try { input = new Uint8Array(await file.arrayBuffer()); } catch { return { ok: false, problem: { kind: "broken", why: "the file couldn't be read" }, fileName }; }
  const opened = await readFontFile(input, unpackWoff2);
  if (!opened.ok) return { ok: false, problem: opened.problem, fileName };
  return { ok: true, file: opened.file, sha256: hex(await crypto.subtle.digest("SHA-256", input)), fileName, input };
}

/** Adds a read file as a font, once per file: opening the same file again gives the font already open. */
export function addFont(read: Extract<ReadFile, { ok: true }>, catalog: Catalog): CatalogFont {
  const known = fonts.find((f) => f.local?.sha256 === read.sha256);
  if (known) return known;
  const url = URL.createObjectURL(new Blob([read.file.bytes as BlobPart], { type: "font/ttf" }));
  const blank = read.sha256 === BLANK_SHA256, made = openedFont(read.file, { sha256: read.sha256, fileName: read.fileName, url, oflTemplate: catalog.fonts[0]!.licenseFile });
  const font = blank ? { ...made, family: t("mine.blank") } : made;
  if (!blank) void keepFile(read);
  fonts.push(font);
  for (const l of listeners) l(font);
  return font;
}

/** The SHA-256 of the user's own font file a link's font is made from; null for a font of the list and the blank alphabet. */
export function fileOf(link: string): string | null {
  const d = decodeSettings(link);
  return d.ok && d.settings.source.kind === "local" && d.settings.source.sha256 !== BLANK_SHA256 ? d.settings.source.sha256 : null;
}

/** Opens files kept from an earlier visit; one that is gone stays closed, and My fonts asks for it. */
export async function restoreFonts(files: readonly string[], catalog: Catalog): Promise<void> {
  for (const sha256 of new Set(files)) {
    if (fonts.some((f) => f.local?.sha256 === sha256)) continue;
    const file = await keptFile(sha256), read = file && await readFile(file);
    if (read?.ok && read.sha256 === sha256) addFont(read, catalog);
  }
}

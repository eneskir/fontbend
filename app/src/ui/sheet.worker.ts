/// <reference types="vite/client" />
import wasmUrl from "harfbuzzjs/dist/harfbuzz.wasm?url";
import { glyphPath } from "../core/glyphPath";
import { pdfOf, type Page } from "../core/pdf";
import { readTables, view } from "../core/sfnt";
import { loadShaper, type Shaper } from "../core/shaper";
import { PAPERS, sheetLetters, sheetPages, type SheetFonts, type SheetText } from "../core/sheet";
import { cutTo } from "../core/webparts";
import { LoadError, instancer } from "./instancer";

export type SheetRequest = { id: number; fonts: SheetFonts; text: SheetText };
/** The PDF, its pages for the screen, and each font's letters as paths in font units, by glyph. */
export type MadeSheet = { readonly pdf: Uint8Array; readonly pages: readonly Page[]; readonly letters: readonly { readonly em: number; readonly paths: Readonly<Record<number, string>> }[] };
export type SheetReply = { id: number } & ({ sheet: MadeSheet } | { error: string; message: string });

let shaper: Promise<Shaper> | null = null;
const loaded = () => {
  shaper ??= loadShaper(async (imports) => {
    const r = await fetch(wasmUrl);
    if (!r.ok) throw new LoadError(`HTTP_${r.status}`);
    return (await WebAssembly.instantiate(await r.arrayBuffer(), imports)).instance;
  });
  shaper.catch(() => { shaper = null; });
  return shaper;
};

const codesOf = (text: string) => [...new Set([...text].map((c) => c.codePointAt(0)!))];

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async (e: MessageEvent<SheetRequest>) => {
  const { id, fonts, text } = e.data;
  try {
    const [hb, shape] = await Promise.all([instancer(), loaded()]), need = sheetLetters(text, fonts.members.map((m) => m.name));
    // The members are made with their letters alone; the other two hold everything the font has until here.
    const cut: SheetFonts = { main: cutTo(hb, fonts.main, codesOf(need.main)), label: cutTo(hb, fonts.label, codesOf(need.label)), members: fonts.members };
    const { pages, fonts: used } = sheetPages(shape, cut, text);
    const pdf = await pdfOf({ ...PAPERS[text.paper], title: text.family, lang: text.passage.lang, fonts: used, pages });
    const letters = used.map((font, i) => {
      const tables = readTables(font), gids = new Set(pages.flatMap((p) => p.runs.filter((r) => r.font === i).flatMap((r) => r.glyphs.map((g) => g.gid))));
      return { em: view(tables.get("head")!).getUint16(18), paths: Object.fromEntries([...gids].map((g) => [g, glyphPath(tables, g)])) };
    });
    scope.postMessage({ id, sheet: { pdf, pages, letters } } satisfies SheetReply, [pdf.buffer]);
  } catch (err) {
    scope.postMessage({ id, error: err instanceof LoadError ? err.code : "SHEET_FAILED", message: err instanceof Error ? err.message : String(err) } satisfies SheetReply);
  }
};

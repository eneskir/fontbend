import { withDrawings } from "../core/colour";
import { toLines, type LineFiles } from "../core/lines";
import { toOtf } from "../core/otf";
import { toUfo } from "../core/ufo";
import type { FixedFile } from "../core/download";
import type { Drawings } from "../core/draw";

export type ConvertRequest = { id: number; ttf: Uint8Array; stem: string; otf: boolean; ufo: boolean; /** The letters drawn by hand, whose own curves a UFO keeps. */ hand?: Drawings; /** A word to draw with a font of single lines, which is then made. */ line?: string };
export type Converted = FixedFile & { readonly line?: LineFiles };
export type ConvertReply = { id: number } & (Converted | { error: string });

// A large font's UFO is about 3000 files (0.5 s on Playfair, measured 22.12), so it is written off the page's thread.
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<ConvertRequest>) => {
  const { id, ttf, stem, otf, ufo, hand, line } = e.data;
  try {
    scope.postMessage({
      id,
      ...(otf ? { otf: { name: `${stem}.otf`, bytes: toOtf(withDrawings(ttf)) } } : {}),
      ...(ufo ? { ufo: toUfo(ttf, `${stem}.ufo`, hand) } : {}),
      ...(line === undefined ? {} : { line: toLines(ttf, stem, line) }),
    } satisfies ConvertReply);
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) } satisfies ConvertReply);
  }
};

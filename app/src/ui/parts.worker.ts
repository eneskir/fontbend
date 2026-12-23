import { glyphMap } from "../core/cmap";
import { readTables } from "../core/sfnt";
import { cutTo, webParts } from "../core/webparts";
import { LoadError, instancer } from "./instancer";

/** A made TTF to cut into the parts a web page loads (core/webparts). */
export type PartsRequest = { id: number; ttf: Uint8Array };
export type CutPart = { readonly id: string; readonly range: string; readonly ttf: Uint8Array };
export type PartsReply = { id: number; parts: CutPart[] } | { id: number; error: string; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async (e: MessageEvent<PartsRequest>) => {
  const { id, ttf } = e.data;
  try {
    const hb = await instancer();
    const parts = webParts(glyphMap(readTables(ttf).get("cmap")!).keys()).map((p): CutPart => ({ id: p.id, range: p.range, ttf: cutTo(hb, ttf, p.codes) }));
    scope.postMessage({ id, parts } satisfies PartsReply, parts.map((p) => p.ttf.buffer as ArrayBuffer));
  } catch (err) {
    scope.postMessage({ id, error: err instanceof LoadError ? err.code : "PARTS_FAILED", message: err instanceof Error ? err.message : String(err) } satisfies PartsReply);
  }
};

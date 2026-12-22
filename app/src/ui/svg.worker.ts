/// <reference types="vite/client" />
import wasmUrl from "harfbuzzjs/dist/harfbuzz.wasm?url";
import { pictureSvg, type Picture } from "../core/pictureSvg";
import { loadShaper, type Shaper } from "../core/shaper";

export type SvgRequest = { id: number; picture: Picture };
/** `svg` is null when the font lacks a letter of the text. */
export type SvgReply = { id: number } & ({ svg: string | null } | { error: string; message: string });

// The shaping build (0.4 MB) loads with the first SVG, so only people who download one fetch it.
let shaper: Promise<Shaper> | null = null;
const loaded = () => {
  shaper ??= loadShaper(async (imports) => {
    const r = await fetch(wasmUrl);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await WebAssembly.instantiate(await r.arrayBuffer(), imports)).instance;
  });
  shaper.catch(() => { shaper = null; });
  return shaper;
};

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async (e: MessageEvent<SvgRequest>) => {
  const { id, picture } = e.data, said = (err: unknown) => (err instanceof Error ? err.message : String(err));
  let shape: Shaper;
  try { shape = await loaded(); } catch (err) { scope.postMessage({ id, error: "LOAD_FAILED", message: said(err) } satisfies SvgReply); return; }
  try { scope.postMessage({ id, svg: pictureSvg(shape, picture) } satisfies SvgReply); } catch (err) { scope.postMessage({ id, error: "SVG_FAILED", message: said(err) } satisfies SvgReply); }
};
